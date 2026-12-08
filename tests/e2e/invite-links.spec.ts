import { randomBytes } from "node:crypto";
import { ORIGIN, expect, fmt, nickname, openInvite, setupCircleViaApi, signUpAndAcceptInline, t, test } from "./helpers";

const en = t("en");

test.describe("invite link states", () => {
  test("a link without a code, a damaged code and an unknown code show the invalid-link state", async ({ newUser }) => {
    const { page } = await newUser();

    await page.goto("/en/invite");
    await expect(page.locator("main").getByRole("alert")).toContainText(en.invite.missing);

    await page.goto("/en/invite#not-a-real-token");
    await expect(page.locator("main").getByRole("alert")).toContainText(en.errors.INVITE_INVALID);
    await expect(page.getByRole("link", { name: en.notFound.home })).toBeVisible();

    // Well-formed (43 base64url chars) but never issued: the server says it is invalid.
    const unknown = randomBytes(32).toString("base64url");
    await page.goto("about:blank");
    await openInvite(page, `${ORIGIN}/en/invite#${unknown}`);
    await expect(page.locator("main").getByRole("alert")).toContainText(en.errors.INVITE_INVALID);
    // No sign-up form is offered for a dead link.
    await expect(page.getByRole("button", { name: en.auth.signUpSubmit })).toHaveCount(0);
  });

  test("a used link shows 'already used', to a stranger and to a second account", async ({ newUser }) => {
    const { circleId, organizer } = await setupCircleViaApi(newUser, []);
    const invite = await organizer.api.issueInvite(circleId, "Dana");
    const link = `${ORIGIN}/en/invite#${invite.token}`;

    // Dana accepts through the UI. The token never travels in a URL, and the page loads no
    // third-party resources and sends no Referer.
    const dana = await newUser();
    const urls: string[] = [];
    dana.context.on("request", (r) => urls.push(r.url()));
    await openInvite(dana.page, link);
    await expect(dana.page.locator('meta[name="referrer"]')).toHaveAttribute("content", "no-referrer");
    await signUpAndAcceptInline(dana.page, "en", nickname("dana"), "Dana", "Dana: a scarf");
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) {
      expect(u.startsWith(`${ORIGIN}/`), `${u} is first-party`).toBe(true);
      expect(u).not.toContain(invite.token);
    }

    // Somebody else opens the same link afterwards.
    const other = await newUser();
    await openInvite(other.page, link);
    await expect(other.page.locator("main").getByRole("alert")).toContainText(en.errors.INVITE_USED);
    await expect(other.page.getByRole("button", { name: en.invite.submit })).toHaveCount(0);

    // Accepting it through the API is refused the same way, and Dana keeps the place.
    await other.api.signUp(nickname("late"));
    const res = await other.api.call("POST", "/api/invites/accept", { token: invite.token, displayName: "X", wishlist: "Y" });
    expect(res).toEqual({ ok: false, error: { code: "INVITE_USED" } });
    const view = await organizer.api.organizerView(circleId);
    expect(view.participants.find((p) => p.id === invite.participantId)).toMatchObject({ status: "JOINED", displayName: "Dana" });
  });

  test("a superseded link (organizer created a new one) is invalid; the new one works", async ({ newUser }) => {
    const { circleId, organizer } = await setupCircleViaApi(newUser, []);
    const first = await organizer.api.issueInvite(circleId, "Eva");
    await organizer.page.goto(`/en/circles/${circleId}/manage`);
    const row = organizer.page.getByRole("group", { name: fmt(en.manage.actionsFor, { name: "Eva" }) });
    await row.getByRole("button", { name: en.manage.reissue, exact: true }).click();
    await organizer.page.getByRole("button", { name: en.manage.reissueYes, exact: true }).click();
    const fresh = await organizer.page.getByLabel(en.manage.linkField, { exact: true }).inputValue();

    const eva = await newUser();
    await openInvite(eva.page, `${ORIGIN}/en/invite#${first.token}`);
    await expect(eva.page.locator("main").getByRole("alert")).toContainText(en.errors.INVITE_INVALID);
    await eva.page.goto("about:blank");
    await openInvite(eva.page, fresh);
    await expect(eva.page.getByRole("heading", { level: 1, name: /“E2E circle/ })).toBeVisible();
  });
});
