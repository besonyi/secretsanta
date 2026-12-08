import { randomBytes, randomInt } from "node:crypto";
import { test as base, devices, expect, type Browser, type BrowserContext, type BrowserContextOptions, type Page } from "@playwright/test";
import type {
  AccountDto,
  ApiResponse,
  IssuedInvite,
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
 * as the client IP), so the suite never trips the per-IP sign-up limit.
 */
function uniqueIp(): string {
  return `198.18.${randomInt(0, 256)}.${randomInt(1, 255)}`;
}

/** Phone profile used where a scenario explicitly happens "on the phone". */
export const PHONE: BrowserContextOptions = {
  ...devices["Pixel 7"],
  viewport: { width: 360, height: 800 },
};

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
    issueInvite: (circleId: string, label: string) => ok<IssuedInvite>("POST", `/api/circles/${circleId}/invites`, { label }),
    accept: (token: string, displayName: string, wishlist: string) =>
      ok<{ circleId: string }>("POST", "/api/invites/accept", { token, displayName, wishlist }),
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

export type CircleInput = { name: string; giftBudget?: string; displayName: string; wishlist: string };

/** Fills "New circle" and returns the circle id from the manage URL it lands on. */
export async function createCircleViaUi(page: Page, locale: Locale, c: CircleInput): Promise<string> {
  const d = t(locale);
  await page.goto(`/${locale}/circles/new`);
  await page.getByLabel(d.createCircle.name, { exact: true }).fill(c.name);
  if (c.giftBudget) await page.getByLabel(new RegExp(`^${escapeRe(d.createCircle.budget)}`)).fill(c.giftBudget);
  await page.getByLabel(d.createCircle.displayName, { exact: true }).fill(c.displayName);
  await page.getByLabel(d.createCircle.wishlist, { exact: true }).fill(c.wishlist);
  await page.getByRole("button", { name: d.createCircle.submit, exact: true }).click();
  await page.waitForURL(new RegExp(`/${locale}/circles/[^/]+/manage$`));
  await expect(page.getByText(d.manage.title, { exact: true })).toBeVisible();
  return circleIdFromUrl(page.url());
}

export function circleIdFromUrl(url: string): string {
  const m = /\/circles\/([^/?#]+)/.exec(url);
  if (!m) throw new Error(`no circle id in ${url}`);
  return decodeURIComponent(m[1]);
}

/**
 * Issues an invite on the manage screen, copies the link with the "Copy" button and returns the
 * clipboard contents (checked against the visible field), then dismisses the panel.
 */
export async function issueInviteViaUi(page: Page, locale: Locale, label: string): Promise<string> {
  const d = t(locale);
  await page.getByLabel(d.manage.label, { exact: true }).fill(label);
  await page.getByRole("button", { name: d.manage.issue, exact: true }).click();
  const panel = page.getByRole("region", { name: fmt(d.manage.linkTitle, { label }) });
  await expect(panel).toBeVisible();
  const link = await copyIssuedLink(page, locale);
  await panel.getByRole("button", { name: d.common.done, exact: true }).click();
  await expect(panel).toBeHidden();
  return link;
}

/** Clicks "Copy" in the issued-link panel and returns what landed on the clipboard. */
export async function copyIssuedLink(page: Page, locale: Locale): Promise<string> {
  const d = t(locale);
  const field = page.getByLabel(d.manage.linkField, { exact: true });
  const shown = await field.inputValue();
  await page.getByRole("button", { name: d.manage.copy, exact: true }).click();
  await expect(page.getByRole("button", { name: d.manage.copied, exact: true })).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toBe(shown);
  expect(copied).toMatch(new RegExp(`^${escapeRe(ORIGIN)}/${locale}/invite#[A-Za-z0-9_-]{43}$`));
  return copied;
}

/** Opens an invite link and checks the token has left the address bar. */
export async function openInvite(page: Page, link: string) {
  await page.goto(link);
  await expect.poll(() => page.url()).not.toContain("#");
  expect(page.url()).toBe(link.split("#")[0]);
}

/** On an open invite page while signed out: sign up inline, then accept with name + wishlist. */
export async function signUpAndAcceptInline(page: Page, locale: Locale, nick: string, displayName: string, wishlist: string) {
  const d = t(locale);
  // "I'm new here" is the default tab.
  await expect(page.getByRole("button", { name: d.invite.tabSignUp, exact: true })).toHaveAttribute("aria-pressed", "true");
  await fillAuthForm(page, locale, nick, "signUp");
  await expect(page.getByRole("heading", { level: 2, name: d.invite.formTitle })).toBeVisible();
  await acceptInline(page, locale, displayName, wishlist);
}

export async function acceptInline(page: Page, locale: Locale, displayName: string, wishlist: string, kind: "JOIN" | "REISSUE" = "JOIN") {
  const d = t(locale);
  await page.getByLabel(d.invite.displayName, { exact: true }).fill(displayName);
  await page.getByLabel(d.invite.wishlist, { exact: true }).fill(wishlist);
  await page.getByRole("button", { name: kind === "JOIN" ? d.invite.submit : d.invite.submitReissue, exact: true }).click();
  await page.waitForURL(new RegExp(`/${locale}/circles/[^/]+$`));
}

/** Adds an exclusion on the manage screen (mutual by default, as the UI defaults to). */
export async function addExclusionViaUi(page: Page, locale: Locale, giver: string, recipient: string) {
  const d = t(locale);
  await page.getByLabel(d.manage.giver, { exact: true }).selectOption({ label: giver });
  await page.getByLabel(d.manage.recipient, { exact: true }).selectOption({ label: recipient });
  await expect(page.getByLabel(d.manage.mutual, { exact: true })).toBeChecked();
  await page.getByRole("button", { name: d.manage.addExclusion, exact: true }).click();
  await expect(page.getByText(d.manage.exclusionAdded, { exact: true })).toBeVisible();
  const row = new RegExp(
    `(${escapeRe(fmt(d.manage.mutualPair, { a: giver, b: recipient }))}|${escapeRe(fmt(d.manage.mutualPair, { a: recipient, b: giver }))})`,
  );
  await expect(page.getByRole("listitem").filter({ hasText: row })).toBeVisible();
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

export function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Sets up a circle through the API: organizer + `others` joined participants. */
export async function setupCircleViaApi(
  newUser: Fixtures["newUser"],
  others: { label: string; displayName: string; wishlist: string }[],
  circle: Partial<CircleInput> = {},
) {
  const organizer = await newUser();
  const orgNick = nickname("org");
  await organizer.api.signUp(orgNick);
  const organizerName = circle.displayName ?? "Olga Organizer";
  const organizerWishlist = circle.wishlist ?? `Organizer wish ${randomBytes(3).toString("hex")}`;
  const circleId = await organizer.api.createCircle({
    name: circle.name ?? `E2E circle ${randomBytes(3).toString("hex")}`,
    giftBudget: circle.giftBudget ?? "≈ 300 MDL",
    displayName: organizerName,
    wishlist: organizerWishlist,
  });
  const people: (User & { nick: string; displayName: string; wishlist: string; participantId: string })[] = [];
  for (const o of others) {
    const invite = await organizer.api.issueInvite(circleId, o.label);
    const user = await newUser();
    const nick = nickname("p");
    await user.api.signUp(nick);
    await user.api.accept(invite.token, o.displayName, o.wishlist);
    people.push({ ...user, nick, displayName: o.displayName, wishlist: o.wishlist, participantId: invite.participantId });
  }
  return {
    circleId,
    organizer: { ...organizer, nick: orgNick, displayName: organizerName, wishlist: organizerWishlist },
    people,
  };
}
