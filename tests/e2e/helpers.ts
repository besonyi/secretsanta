import { randomBytes, randomInt } from "node:crypto";
import { test as base, devices, expect, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "@playwright/test";
import type {
  AccountDto,
  ApiResponse,
  IssuedRestoreLink,
  JoinLinkDto,
  Locale,
  OrganizerView,
  ParticipantView,
} from "@/contracts/santa";
import { fmt, getDictionary, type Dictionary } from "@/i18n";

/** Must match `APP_ORIGIN` of the server under test (see playwright.config.ts). */
export const ORIGIN = "http://localhost:3100";
export const PASSWORD = "e2e-Secret-pass-42";

export const t = (locale: Locale): Dictionary => getDictionary(locale);
export { fmt };

/** Synthetic, unique nickname (3–24 chars from the allowed set). */
export function nickname(prefix: string): string {
  return `${prefix.slice(0, 10)}_${randomBytes(5).toString("hex")}`;
}

/**
 * Rate limits are per IP and kept in memory by the single server process. Every simulated
 * person gets their own documentation-range address in `X-Forwarded-For` (which the app reads
 * as the client IP), so the suite never trips the per-IP limits.
 */
function uniqueIp(): string {
  return `198.18.${randomInt(0, 256)}.${randomInt(1, 255)}`;
}

/** Phone profile used where a scenario explicitly happens "on the phone". */
export const PHONE: BrowserContextOptions = {
  ...devices["Pixel 7"],
  viewport: { width: 360, height: 800 },
};

export function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Join and restore links: `${ORIGIN}/${locale}/invite#<43 base64url chars>`. */
export const inviteLinkRe = (locale: Locale) => new RegExp(`^${escapeRe(ORIGIN)}/${locale}/invite#[A-Za-z0-9_-]{43}$`);
export const tokenOf = (link: string) => link.split("#")[1] ?? "";
export const linkFor = (token: string, locale: Locale = "en") => `${ORIGIN}/${locale}/invite#${token}`;

export type Api = ReturnType<typeof apiFor>;

/** JSON API calls that share the context's cookies (and its X-Forwarded-For). */
export function apiFor(context: BrowserContext) {
  async function call<T>(method: string, path: string, data?: unknown): Promise<ApiResponse<T>> {
    const res = await context.request.fetch(path, {
      method,
      headers: { Origin: ORIGIN, Accept: "application/json" },
      ...(data === undefined ? {} : { data }),
    });
    return (await res.json()) as ApiResponse<T>;
  }
  async function ok<T>(method: string, path: string, data?: unknown): Promise<T> {
    const res = await call<T>(method, path, data);
    if (!res.ok) throw new Error(`${method} ${path} failed: ${res.error.code}`);
    return res.data;
  }
  return {
    call,
    ok,
    signUp: (nick: string, locale: Locale = "en") => ok<AccountDto>("POST", "/api/auth/signup", { nickname: nick, password: PASSWORD, locale }),
    createCircle: (body: { name: string; giftBudget?: string; displayName: string; wishlist: string }) =>
      ok<{ circleId: string }>("POST", "/api/circles", body).then((r) => r.circleId),
    updateJoinLink: (circleId: string, body: { active?: boolean; replace?: true }) =>
      call<JoinLinkDto>("PATCH", `/api/circles/${circleId}/join-link`, body),
    removeParticipant: (circleId: string, participantId: string) =>
      call<null>("DELETE", `/api/circles/${circleId}/participants/${participantId}`),
    restoreLink: (circleId: string, participantId: string) =>
      ok<IssuedRestoreLink>("POST", `/api/circles/${circleId}/participants/${participantId}/restore-link`),
    accept: (token: string, displayName: string, wishlist: string) =>
      call<{ circleId: string }>("POST", "/api/invites/accept", { token, displayName, wishlist }),
    addExclusion: (circleId: string, giverId: string, recipientId: string, mutual = true) =>
      ok<null>("POST", `/api/circles/${circleId}/exclusions`, { giverId, recipientId, mutual }),
    organizerView: (circleId: string) => ok<OrganizerView>("GET", `/api/circles/${circleId}/organizer`),
    participantView: (circleId: string) => call<ParticipantView>("GET", `/api/circles/${circleId}/participant`),
    draw: (circleId: string) => call<{ alreadyDrawn: boolean }>("POST", `/api/circles/${circleId}/draw`),
  };
}

export type User = { context: BrowserContext; page: Page; api: Api };

type Fixtures = {
  /** Opens a fresh, signed-out browser context (another person/device) with its own IP. */
  newUser: (options?: BrowserContextOptions) => Promise<User>;
};

export const test = base.extend<Fixtures>({
  newUser: async ({ browser }, provide, testInfo) => {
    const contexts: BrowserContext[] = [];
    const project = testInfo.project.use;
    await provide(async (options = {}) => {
      const context = await newContext(browser, {
        viewport: project.viewport,
        userAgent: project.userAgent,
        deviceScaleFactor: project.deviceScaleFactor,
        isMobile: project.isMobile,
        hasTouch: project.hasTouch,
        locale: "en-US",
        ...options,
      });
      contexts.push(context);
      const page = await context.newPage();
      return { context, page, api: apiFor(context) };
    });
    for (const c of contexts) await c.close();
  },
});
export { expect };

async function newContext(browser: Browser, options: BrowserContextOptions): Promise<BrowserContext> {
  const context = await browser.newContext({
    ...options,
    baseURL: ORIGIN,
    extraHTTPHeaders: { ...options.extraHTTPHeaders, "X-Forwarded-For": uniqueIp() },
  });
  // Lets "Copy" (and "Share", which falls back to copying in headless Chromium) succeed.
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: ORIGIN });
  return context;
}

// ---------------------------------------------------------------------------
// UI steps (selectors come from the dictionaries, so they follow the real markup)
// ---------------------------------------------------------------------------

export async function fillAuthForm(page: Page, locale: Locale, nick: string, submit: "signUp" | "signIn") {
  const d = t(locale);
  await page.getByLabel(d.auth.nickname, { exact: true }).fill(nick);
  await page.getByLabel(d.auth.password, { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: submit === "signUp" ? d.auth.signUpSubmit : d.auth.signInSubmit, exact: true }).click();
}

/** Signs up on `/{locale}/signup` and waits for "My circles". */
export async function signUpViaUi(page: Page, locale: Locale, nick: string) {
  await page.goto(`/${locale}/signup`);
  await fillAuthForm(page, locale, nick, "signUp");
  await expect(page.getByRole("heading", { level: 1, name: t(locale).circles.title })).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/${locale}$`));
}

export async function signInViaUi(page: Page, locale: Locale, nick: string) {
  await page.goto(`/${locale}/signin`);
  await fillAuthForm(page, locale, nick, "signIn");
  await expect(page.getByRole("heading", { level: 1, name: t(locale).circles.title })).toBeVisible();
}

/** Signs out through the account menu in the header. */
export async function signOutViaMenu(page: Page, locale: Locale) {
  const d = t(locale);
  await page.getByRole("button", { name: d.header.account, exact: true }).click();
  await page.getByRole("button", { name: d.header.signOut, exact: true }).click();
  await expect(page.getByRole("button", { name: d.header.account, exact: true })).toHaveCount(0);
}

/** Opens the header's language menu (labelled in `from`) and picks `to`. */
export async function switchLanguage(page: Page, from: Locale, to: Locale) {
  const d = t(from);
  await page.getByRole("button", { name: `${d.header.language}: ${d.languages[from]}`, exact: true }).click();
  await page
    .getByRole("group", { name: d.header.language })
    .getByRole("button", { name: new RegExp(`^${to.toUpperCase()} — `) })
    .click();
}

export type CircleInput = { name: string; giftBudget?: string; displayName: string; wishlist: string };

/**
 * Fills "New circle" and returns the circle id. The app lands on the manage screen at
 * `#join-link`, then clears the hash.
 */
export async function createCircleViaUi(page: Page, locale: Locale, c: CircleInput): Promise<string> {
  const d = t(locale);
  await page.goto(`/${locale}/circles/new`);
  await page.getByLabel(d.createCircle.name, { exact: true }).fill(c.name);
  if (c.giftBudget) await page.getByLabel(new RegExp(`^${escapeRe(d.createCircle.budget)}`)).fill(c.giftBudget);
  await page.getByLabel(d.createCircle.displayName, { exact: true }).fill(c.displayName);
  await page.getByLabel(d.createCircle.wishlist, { exact: true }).fill(c.wishlist);
  await page.getByRole("button", { name: d.createCircle.submit, exact: true }).click();
  await page.waitForURL(new RegExp(`/${locale}/circles/[^/]+/manage(#join-link)?$`));
  await expect(joinCard(page, locale)).toBeVisible();
  await expect.poll(() => page.url()).toMatch(new RegExp(`/${locale}/circles/[^/#]+/manage$`));
  return circleIdFromUrl(page.url());
}

export function circleIdFromUrl(url: string): string {
  const m = /\/circles\/([^/?#]+)/.exec(url);
  if (!m) throw new Error(`no circle id in ${url}`);
  return decodeURIComponent(m[1]);
}

/** The join-link card on the manage screen. */
export const joinCard = (page: Page, locale: Locale) => page.getByRole("region", { name: t(locale).manage.joinTitle });

/** Reads the join link from the card's read-only field (never from the clipboard). */
export async function readJoinLink(page: Page, locale: Locale): Promise<string> {
  const field = joinCard(page, locale).getByLabel(t(locale).manage.linkField, { exact: true });
  await expect(field).toHaveValue(inviteLinkRe(locale));
  return field.inputValue();
}

/** A participant row's action group ("Actions: {name}"). */
export const rowActions = (page: Page, locale: Locale, name: string) =>
  page.getByRole("group", { name: fmt(t(locale).manage.actionsFor, { name }), exact: true });

/** Opens an invite (join or restore) link and checks the token has left the address bar. */
export async function openInvite(page: Page, link: string) {
  await page.goto(link);
  await expect.poll(() => page.url()).not.toContain("#");
  expect(page.url()).toBe(link.split("#")[0]);
}

/** On an open invite page while signed out: sign up with the inline form ("I'm new here" is the default). */
export async function signUpInline(page: Page, locale: Locale, nick: string) {
  const d = t(locale);
  await expect(page.getByRole("button", { name: d.invite.tabSignUp, exact: true })).toHaveAttribute("aria-pressed", "true");
  await fillAuthForm(page, locale, nick, "signUp");
  await expect(page.getByRole("heading", { level: 2, name: d.invite.formTitle })).toBeVisible();
}

/** On an open invite page while signed out: sign up inline, then accept with name + wishlist. */
export async function signUpAndAcceptInline(page: Page, locale: Locale, nick: string, displayName: string, wishlist: string) {
  await signUpInline(page, locale, nick);
  await acceptInline(page, locale, displayName, wishlist);
}

/** Fills the accept form and submits it (no waiting). */
export async function submitAccept(page: Page, locale: Locale, displayName: string, wishlist: string, kind: "JOIN" | "RESTORE" = "JOIN") {
  const d = t(locale);
  await page.getByLabel(d.invite.displayName, { exact: true }).fill(displayName);
  await page.getByLabel(d.invite.wishlist, { exact: true }).fill(wishlist);
  await page.getByRole("button", { name: kind === "JOIN" ? d.invite.submit : d.invite.submitRestore, exact: true }).click();
}

/** Fills the accept form, submits it and waits for the participant page. */
export async function acceptInline(page: Page, locale: Locale, displayName: string, wishlist: string, kind: "JOIN" | "RESTORE" = "JOIN") {
  await submitAccept(page, locale, displayName, wishlist, kind);
  await page.waitForURL(new RegExp(`/${locale}/circles/[^/]+$`));
}

/** The list item describing a mutual exclusion between two names (either order). */
export function exclusionRow(page: Page, locale: Locale, a: string, b: string) {
  const d = t(locale);
  const text = new RegExp(`(${escapeRe(fmt(d.manage.mutualPair, { a, b }))}|${escapeRe(fmt(d.manage.mutualPair, { a: b, b: a }))})`);
  return page.locator("#exclusions").getByRole("listitem").filter({ hasText: text });
}

/** Adds an exclusion on the manage screen (mutual by default, as the UI defaults to). */
export async function addExclusionViaUi(page: Page, locale: Locale, giver: string, recipient: string) {
  const d = t(locale);
  await page.getByLabel(d.manage.giver, { exact: true }).selectOption({ label: giver });
  await page.getByLabel(d.manage.recipient, { exact: true }).selectOption({ label: recipient });
  await expect(page.getByLabel(d.manage.mutual, { exact: true })).toBeChecked();
  await page.getByRole("button", { name: d.manage.addExclusion, exact: true }).click();
  await expect(page.getByText(d.manage.exclusionAdded, { exact: true })).toBeVisible();
  await expect(exclusionRow(page, locale, giver, recipient)).toBeVisible();
}

/** Opens the participant screen, reveals the sealed card and returns recipient + wishlist. */
export async function readRecipient(page: Page, locale: Locale, circleId: string) {
  const d = t(locale);
  await page.goto(`/${locale}/circles/${circleId}`);
  const card = page.getByRole("region", { name: d.participant.revealTitle });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: d.participant.revealButton, exact: true }).click();
  await expect(card.getByRole("button", { name: d.participant.hideButton, exact: true })).toBeVisible();
  const names = card.locator("p.font-display");
  await expect(names).toHaveCount(1);
  const recipient = (await names.innerText()).trim();
  const wishlist = (await card.getByRole("heading", { name: d.participant.recipientWishlist }).locator("xpath=following-sibling::p[1]").innerText()).trim();
  return { recipient, wishlist, cardText: await card.innerText() };
}

export type Person = User & { nick: string; displayName: string; wishlist: string; participantId: string };

/** A new account that joins a circle through its join link (API only). */
export async function joinViaApi(
  newUser: Fixtures["newUser"],
  token: string,
  circleId: string,
  o: { displayName: string; wishlist: string },
): Promise<Person> {
  const user = await newUser();
  const nick = nickname("p");
  await user.api.signUp(nick);
  const res = await user.api.accept(token, o.displayName, o.wishlist);
  if (!res.ok) throw new Error(`accept failed: ${res.error.code}`);
  expect(res.data.circleId).toBe(circleId);
  const me = await user.api.participantView(circleId);
  if (!me.ok) throw new Error(me.error.code);
  return { ...user, nick, displayName: o.displayName, wishlist: o.wishlist, participantId: me.data.me.participantId };
}

/** Sets up a circle through the API: organizer + `others`, who join through the shared join link. */
export async function setupCircleViaApi(
  newUser: Fixtures["newUser"],
  others: { displayName: string; wishlist: string }[],
  circle: Partial<CircleInput> = {},
) {
  const organizer = await newUser();
  const orgNick = nickname("org");
  await organizer.api.signUp(orgNick);
  const organizerName = circle.displayName ?? "Olga Organizer";
  const organizerWishlist = circle.wishlist ?? `Organizer wish ${randomBytes(3).toString("hex")}`;
  const name = circle.name ?? `E2E circle ${randomBytes(3).toString("hex")}`;
  const circleId = await organizer.api.createCircle({
    name,
    giftBudget: circle.giftBudget ?? "≈ 300 MDL",
    displayName: organizerName,
    wishlist: organizerWishlist,
  });
  const { joinLink, participants } = await organizer.api.organizerView(circleId);
  const people: Person[] = [];
  for (const o of others) people.push(await joinViaApi(newUser, joinLink.token, circleId, o));
  return {
    circleId,
    name,
    joinToken: joinLink.token,
    organizer: {
      ...organizer,
      nick: orgNick,
      displayName: organizerName,
      wishlist: organizerWishlist,
      participantId: participants.find((p) => p.isOrganizer)!.id,
    },
    people,
  };
}
