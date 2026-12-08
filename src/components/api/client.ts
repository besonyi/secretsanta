import {
  API,
  apiPath,
  ERROR_CODES,
  type AcceptInviteRequest,
  type AccountDto,
  type ApiResponse,
  type CreateCircleRequest,
  type DrawOutcome,
  type ErrorCode,
  type ExclusionRequest,
  type HealthDto,
  type InvitePreview,
  type InvitePreviewRequest,
  type IssuedInvite,
  type IssueInviteRequest,
  type MyCircleSummary,
  type OrganizerView,
  type ParticipantView,
  type SignInRequest,
  type SignUpRequest,
  type UpdateCircleRequest,
  type UpdateInviteLabelRequest,
  type UpdateMeRequest,
  type UpdateMyParticipantRequest,
} from "@/contracts/santa";

type Endpoint = keyof typeof API;
type NoBody = undefined;
type CircleParams = { circleId: string };
type ParticipantParams = { circleId: string; participantId: string };

/** Request body, path params and response type for every endpoint in the contract's `API` table. */
interface Spec {
  signUp: { body: SignUpRequest; params: NoBody; data: AccountDto };
  signIn: { body: SignInRequest; params: NoBody; data: AccountDto };
  signOut: { body: NoBody; params: NoBody; data: null };
  me: { body: NoBody; params: NoBody; data: AccountDto | null };
  updateMe: { body: UpdateMeRequest; params: NoBody; data: AccountDto };
  listCircles: { body: NoBody; params: NoBody; data: MyCircleSummary[] };
  createCircle: { body: CreateCircleRequest; params: NoBody; data: { circleId: string } };
  updateCircle: { body: UpdateCircleRequest; params: CircleParams; data: null };
  deleteCircle: { body: NoBody; params: CircleParams; data: null };
  participantView: { body: NoBody; params: CircleParams; data: ParticipantView };
  updateMyParticipant: { body: UpdateMyParticipantRequest; params: CircleParams; data: null };
  organizerView: { body: NoBody; params: CircleParams; data: OrganizerView };
  issueInvite: { body: IssueInviteRequest; params: CircleParams; data: IssuedInvite };
  updateInviteLabel: { body: UpdateInviteLabelRequest; params: ParticipantParams; data: null };
  revokeInvite: { body: NoBody; params: ParticipantParams; data: null };
  reissueInvite: { body: NoBody; params: ParticipantParams; data: IssuedInvite };
  addExclusion: { body: ExclusionRequest; params: CircleParams; data: null };
  removeExclusion: { body: ExclusionRequest; params: CircleParams; data: null };
  draw: { body: NoBody; params: CircleParams; data: DrawOutcome };
  invitePreview: { body: InvitePreviewRequest; params: NoBody; data: InvitePreview };
  acceptInvite: { body: AcceptInviteRequest; params: NoBody; data: { circleId: string } };
  health: { body: NoBody; params: NoBody; data: HealthDto };
}

// Compile-time guard: Spec covers exactly the contract's endpoints.
type _Exact = [Exclude<Endpoint, keyof Spec>, Exclude<keyof Spec, Endpoint>] extends [never, never] ? true : never;
const _exact: _Exact = true;
void _exact;

export type ApiData<E extends Endpoint> = Spec[E]["data"];

type Options<E extends Endpoint> = (Spec[E]["body"] extends NoBody ? { body?: never } : { body: Spec[E]["body"] }) &
  (Spec[E]["params"] extends NoBody ? { params?: never } : { params: Spec[E]["params"] }) & {
    signal?: AbortSignal;
  };

const isErrorCode = (v: unknown): v is ErrorCode => typeof v === "string" && (ERROR_CODES as readonly string[]).includes(v);

function normalize<T>(json: unknown): ApiResponse<T> | null {
  if (!json || typeof json !== "object") return null;
  const r = json as { ok?: unknown; data?: unknown; error?: { code?: unknown; fields?: unknown } };
  if (r.ok === true) return { ok: true, data: r.data as T };
  if (r.ok === false && r.error && isErrorCode(r.error.code)) {
    const fields = Array.isArray(r.error.fields) ? r.error.fields.filter((f): f is string => typeof f === "string") : undefined;
    return { ok: false, error: { code: r.error.code, ...(fields ? { fields } : {}) } };
  }
  return null;
}

/**
 * Calls one endpoint of the contract's HTTP API. Same-origin JSON with the session cookie;
 * never throws: transport failures and unexpected bodies come back as `INTERNAL`.
 */
export async function api<E extends Endpoint>(endpoint: E, options: Options<E> = {} as Options<E>): Promise<ApiResponse<ApiData<E>>> {
  const { method, path } = API[endpoint];
  const { body, params, signal } = options as { body?: unknown; params?: Record<string, string>; signal?: AbortSignal };
  let res: Response;
  try {
    res = await fetch(apiPath(path, params), {
      method,
      credentials: "same-origin",
      cache: "no-store",
      headers: body === undefined ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    return { ok: false, error: { code: "INTERNAL" } };
  }
  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    // Non-JSON body (proxy error page, missing route…).
  }
  return normalize<ApiData<E>>(json) ?? { ok: false, error: { code: "INTERNAL" } };
}
