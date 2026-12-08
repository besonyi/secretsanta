import { APP_ORIGIN } from "./env";
import type {
  AccountDto,
  ApiResponse,
  DrawOutcome,
  InvitePreview,
  IssuedInvite,
  MyCircleSummary,
  OrganizerView,
  ParticipantView,
} from "@/contracts/santa";
import * as signupRoute from "@/app/api/auth/signup/route";
import * as signinRoute from "@/app/api/auth/signin/route";
import * as signoutRoute from "@/app/api/auth/signout/route";
import * as meRoute from "@/app/api/me/route";
import * as circlesRoute from "@/app/api/circles/route";
import * as circleRoute from "@/app/api/circles/[circleId]/route";
import * as participantViewRoute from "@/app/api/circles/[circleId]/participant/route";
import * as myParticipantRoute from "@/app/api/circles/[circleId]/me/route";
import * as organizerViewRoute from "@/app/api/circles/[circleId]/organizer/route";
import * as invitesRoute from "@/app/api/circles/[circleId]/invites/route";
import * as participantRoute from "@/app/api/circles/[circleId]/participants/[participantId]/route";
import * as reissueRoute from "@/app/api/circles/[circleId]/participants/[participantId]/reissue/route";
import * as exclusionsRoute from "@/app/api/circles/[circleId]/exclusions/route";
import * as drawRoute from "@/app/api/circles/[circleId]/draw/route";
import * as previewRoute from "@/app/api/invites/preview/route";
import * as acceptRoute from "@/app/api/invites/accept/route";

type Handler = (req: Request, args: { params: Promise<Record<string, string>> }) => Promise<Response>;

export type Result<T> = { status: number; body: ApiResponse<T>; headers: Headers; raw: string };

let ipCounter = 0;

/** One browser: a cookie jar and a client IP. Calls exported route handlers directly. */
export class Client {
  readonly cookies = new Map<string, string>();
  readonly ip: string;

  constructor(ip?: string) {
    ipCounter += 1;
    this.ip = ip ?? `10.${(ipCounter >> 16) & 255}.${(ipCounter >> 8) & 255}.${ipCounter & 255}`;
  }

  async call<T>(
    handler: unknown,
    method: string,
    opts: { params?: Record<string, string>; body?: unknown; origin?: string | null; rawBody?: string } = {},
  ): Promise<Result<T>> {
    const headers = new Headers({ "x-forwarded-for": `203.0.113.7, ${this.ip}` });
    const origin = opts.origin === undefined ? APP_ORIGIN : opts.origin;
    if (origin !== null) headers.set("origin", origin);
    if (this.cookies.size) headers.set("cookie", [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "));
    let body: string | undefined;
    if (opts.rawBody !== undefined) body = opts.rawBody;
    else if (opts.body !== undefined) body = JSON.stringify(opts.body);
    if (body !== undefined) headers.set("content-type", "application/json");
    const req = new Request(`${APP_ORIGIN}/api/test`, { method, headers, body });
    const res = await (handler as Handler)(req, { params: Promise.resolve(opts.params ?? {}) });
    for (const c of res.headers.getSetCookie()) {
      const [pair, ...attrs] = c.split(";").map((s) => s.trim());
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      if (attrs.some((a) => a.toLowerCase() === "max-age=0")) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    const raw = await res.text();
    return { status: res.status, body: JSON.parse(raw) as ApiResponse<T>, headers: res.headers, raw };
  }

  // --- auth -------------------------------------------------------------------------------
  signUp = (nickname: string, password = "correct horse battery", locale = "en") =>
    this.call<AccountDto>(signupRoute.POST, "POST", { body: { nickname, password, locale } });
  signIn = (nickname: string, password = "correct horse battery") =>
    this.call<AccountDto>(signinRoute.POST, "POST", { body: { nickname, password } });
  signOut = () => this.call<null>(signoutRoute.POST, "POST");
  me = () => this.call<AccountDto | null>(meRoute.GET, "GET");
  updateMe = (locale: string) => this.call<AccountDto>(meRoute.PATCH, "PATCH", { body: { locale } });

  // --- circles ----------------------------------------------------------------------------
  listCircles = () => this.call<MyCircleSummary[]>(circlesRoute.GET, "GET");
  createCircle = (body: { name: string; giftBudget?: string; displayName: string; wishlist: string }) =>
    this.call<{ circleId: string }>(circlesRoute.POST, "POST", { body });
  updateCircle = (circleId: string, body: { name?: string; giftBudget?: string }) =>
    this.call<null>(circleRoute.PATCH, "PATCH", { params: { circleId }, body });
  deleteCircle = (circleId: string) => this.call<null>(circleRoute.DELETE, "DELETE", { params: { circleId } });
  participantView = (circleId: string) =>
    this.call<ParticipantView>(participantViewRoute.GET, "GET", { params: { circleId } });
  updateMyParticipant = (circleId: string, body: { displayName?: string; wishlist?: string }) =>
    this.call<null>(myParticipantRoute.PATCH, "PATCH", { params: { circleId }, body });
  organizerView = (circleId: string) => this.call<OrganizerView>(organizerViewRoute.GET, "GET", { params: { circleId } });

  // --- invites ----------------------------------------------------------------------------
  issueInvite = (circleId: string, label: string) =>
    this.call<IssuedInvite>(invitesRoute.POST, "POST", { params: { circleId }, body: { label } });
  updateInviteLabel = (circleId: string, participantId: string, label: string) =>
    this.call<null>(participantRoute.PATCH, "PATCH", { params: { circleId, participantId }, body: { label } });
  revokeInvite = (circleId: string, participantId: string) =>
    this.call<null>(participantRoute.DELETE, "DELETE", { params: { circleId, participantId } });
  reissueInvite = (circleId: string, participantId: string) =>
    this.call<IssuedInvite>(reissueRoute.POST, "POST", { params: { circleId, participantId } });
  previewInvite = (token: string) => this.call<InvitePreview>(previewRoute.POST, "POST", { body: { token } });
  acceptInvite = (token: string, displayName: string, wishlist: string) =>
    this.call<{ circleId: string }>(acceptRoute.POST, "POST", { body: { token, displayName, wishlist } });

  // --- exclusions & draw ------------------------------------------------------------------
  addExclusion = (circleId: string, giverId: string, recipientId: string, mutual = true) =>
    this.call<null>(exclusionsRoute.POST, "POST", { params: { circleId }, body: { giverId, recipientId, mutual } });
  removeExclusion = (circleId: string, giverId: string, recipientId: string, mutual = true) =>
    this.call<null>(exclusionsRoute.DELETE, "DELETE", { params: { circleId }, body: { giverId, recipientId, mutual } });
  draw = (circleId: string) => this.call<DrawOutcome>(drawRoute.POST, "POST", { params: { circleId } });
}

/** Unwraps a successful response or fails the test with the error code. */
export function data<T>(r: Result<T>): T {
  if (!r.body.ok) throw new Error(`expected ok, got ${r.status} ${r.body.error.code}`);
  return r.body.data;
}

/** The error code of a failed response (throws if it succeeded). */
export function errorCode(r: Result<unknown>): string {
  if (r.body.ok) throw new Error(`expected an error, got ${r.status} ok`);
  return r.body.error.code;
}

let nickCounter = 0;
export const uniqueNick = (prefix = "user") => `${prefix}_${process.pid % 1000}_${++nickCounter}`;

export type Member = { client: Client; nickname: string; accountId: string; participantId: string; wishlist: string; displayName: string };

export async function signedUp(prefix = "user"): Promise<{ client: Client; nickname: string; accountId: string }> {
  const client = new Client();
  const nickname = uniqueNick(prefix);
  const account = data(await client.signUp(nickname));
  return { client, nickname, accountId: account.id };
}

/**
 * A circle with an organizer plus `joined` more joined members and `invited` pending invites.
 * Every wishlist is a unique marker string so tests can grep JSON for leaks.
 */
export async function setupCircle(joined: number, invited = 0) {
  const org = await signedUp("org");
  const orgWishlist = `WISH-ORG-${uniqueNick("w")}`;
  const { circleId } = data(
    await org.client.createCircle({ name: "Office party", giftBudget: "≈ 300 MDL", displayName: "Organizer", wishlist: orgWishlist }),
  );
  const orgView = data(await org.client.participantView(circleId));
  const organizer: Member = { ...org, participantId: orgView.me.participantId, wishlist: orgWishlist, displayName: "Organizer" };

  const members: Member[] = [];
  for (let i = 0; i < joined; i++) {
    const m = await signedUp("member");
    const invite = data(await org.client.issueInvite(circleId, `Label ${i}`));
    const wishlist = `WISH-${i}-${uniqueNick("w")}`;
    const displayName = `Member ${i}`;
    data(await m.client.acceptInvite(invite.token, displayName, wishlist));
    members.push({ ...m, participantId: invite.participantId, wishlist, displayName });
  }
  const pending: { participantId: string; token: string }[] = [];
  for (let i = 0; i < invited; i++) {
    const invite = data(await org.client.issueInvite(circleId, `Pending ${i}`));
    pending.push({ participantId: invite.participantId, token: invite.token });
  }
  return { circleId, organizer, members, pending, all: [organizer, ...members] };
}
