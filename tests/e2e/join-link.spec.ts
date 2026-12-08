import { randomBytes } from "node:crypto";
import {
  ORIGIN,
  expect,
  joinCard,
  linkFor,
  nickname,
  openInvite,
  readJoinLink,
  setupCircleViaApi,
  signUpAndAcceptInline,
  signUpInline,
  submitAccept,
  t,
  test,
  tokenOf,
} from "./helpers";

const en = t("en");

test.describe("join link", () => {
  test("a link without a code, a damaged code and an unknown code show the invalid state", async ({ newUser }) => {
    const { page } = await newUser();

    await page.goto("/en/invite");
    await expect(page.locator("main").getByRole("alert")).toContainText(en.invite.missing);

    await page.goto("/en/invite#not-a-real-token");
    await expect(page.getByRole("heading", { level: 1, name: en.invite.invalidTitle })).toBeVisible();
    await expect(page.locator("main").getByRole("alert")).toContainText(en.errors.INVITE_INVALID);
    await expect(page.getByRole("link", { name: en.notFound.home })).toBeVisible();

    // Well-formed (43 base64url chars) but never issued: the server says it is invalid.
    await page.goto("about:blank");
    await openInvite(page, `${ORIGIN}/en/invite#${randomBytes(32).toString("base64url")}`);
    await expect(page.getByRole("heading", { level: 1, name: en.invite.invalidTitle })).toBeVisible();
    await expect(page.locator("main").getByRole("alert")).toContainText(en.errors.INVITE_INVALID);
    // No sign-up form is offered for a dead link.
    await expect(page.getByRole("button", { name: en.auth.signUpSubmit })).toHaveCount(0);
  });

  test("pause: the invite page says so before sign-in and joining is refused; resume reopens it", async ({ newUser }) => {
    const { circleId, organizer, name } = await setupCircleViaApi(newUser, []);
    const { page } = organizer;
    await page.goto(`/en/circles/${circleId}/manage`);
    const link = await readJoinLink(page, "en");
    const card = joinCard(page, "en");

    // Someone opens the link while it works and gets as far as the join form...
    const early = await newUser();
    await openInvite(early.page, link);
    await signUpInline(early.page, "en", nickname("early"));

    // ...then the organizer pauses joining.
    await card.getByRole("button", { name: en.manage.pause, exact: true }).click();
    await expect(card.getByText(en.manage.paused, { exact: true })).toBeVisible();
    await expect(card.getByText(en.manage.joinPausedNote)).toBeVisible();
    await expect(card.getByRole("button", { name: en.manage.resume, exact: true })).toBeVisible();
    expect((await organizer.api.organizerView(circleId)).joinLink.active).toBe(false);

    // A newcomer sees the paused notice before any sign-in form.
    const late = await newUser();
    await openInvite(late.page, link);
    const notice = late.page.locator("main").getByRole("alert");
    await expect(notice).toContainText(en.invite.pausedTitle);
    await expect(notice).toContainText(en.invite.pausedText);
    await expect(late.page.getByRole("button", { name: en.auth.signUpSubmit })).toHaveCount(0);
    await expect(late.page.getByRole("button", { name: en.invite.tabSignUp })).toHaveCount(0);

    // Joining is refused: through the form that was already open, and through the API.
    await submitAccept(early.page, "en", "Early Ed", "Ed: a mug");
    await expect(early.page.getByRole("heading", { level: 1, name: en.invite.pausedTitle })).toBeVisible();
    await late.api.signUp(nickname("late"));
    expect(await late.api.accept(tokenOf(link), "Late Lu", "Lu: tea")).toEqual({ ok: false, error: { code: "JOINING_PAUSED" } });
    expect((await organizer.api.organizerView(circleId)).participants).toHaveLength(1);

    // Resume: the same link works again; the waiting person retries and joins.
    await card.getByRole("button", { name: en.manage.resume, exact: true }).click();
    await expect(card.getByText(en.manage.resumed, { exact: true })).toBeVisible();
    await expect(card.getByText(en.manage.joinPausedNote)).toHaveCount(0);
    expect(await readJoinLink(page, "en")).toBe(link);
    await early.page.getByRole("button", { name: en.common.retry, exact: true }).click();
    await expect(early.page.getByRole("heading", { level: 1, name: new RegExp(name) })).toBeVisible();
    await submitAccept(early.page, "en", "Early Ed", "Ed: a mug");
    await early.page.waitForURL(new RegExp(`/en/circles/${circleId}$`));
    expect((await organizer.api.organizerView(circleId)).participants).toHaveLength(2);
  });

  test("new link: the old link becomes invalid and the new one works", async ({ newUser }) => {
    const { circleId, organizer, name } = await setupCircleViaApi(newUser, []);
    const { page } = organizer;
    await page.goto(`/en/circles/${circleId}/manage`);
    const card = joinCard(page, "en");
    const old = await readJoinLink(page, "en");

    await card.getByRole("button", { name: en.manage.replace, exact: true }).click();
    await expect(card.getByText(en.manage.replaceConfirm)).toBeVisible();
    await card.getByRole("button", { name: en.manage.replaceYes, exact: true }).click();
    await expect(card.getByText(en.manage.replaced, { exact: true })).toBeVisible();
    await expect(card.getByLabel(en.manage.linkField, { exact: true })).not.toHaveValue(old);
    const fresh = await readJoinLink(page, "en");
    expect(fresh).not.toBe(old);
    expect((await organizer.api.organizerView(circleId)).joinLink.token).toBe(tokenOf(fresh));

    const guest = await newUser();
    await openInvite(guest.page, old);
    await expect(guest.page.getByRole("heading", { level: 1, name: en.invite.invalidTitle })).toBeVisible();
    await expect(guest.page.locator("main").getByRole("alert")).toContainText(en.errors.INVITE_INVALID);
    await guest.page.goto("about:blank");
    await openInvite(guest.page, fresh);
    await expect(guest.page.getByRole("heading", { level: 1, name: new RegExp(name) })).toBeVisible();
    await signUpAndAcceptInline(guest.page, "en", nickname("fresh"), "Fresh Fay", "Fay: socks");
    expect(await guest.api.accept(tokenOf(old), "X", "Y")).toEqual({ ok: false, error: { code: "INVITE_INVALID" } });
  });

  test("a member opening the link again is told they're already in, with a way to the circle", async ({ newUser }) => {
    const { circleId, joinToken, people } = await setupCircleViaApi(newUser, [{ displayName: "Mila", wishlist: "Mila: gloves" }]);
    const mila = people[0];
    await openInvite(mila.page, linkFor(joinToken));
    await submitAccept(mila.page, "en", "Mila again", "twice");
    await expect(mila.page.getByRole("heading", { level: 1, name: en.invite.alreadyTitle })).toBeVisible();
    const alert = mila.page.locator("main").getByRole("alert");
    await expect(alert).toContainText(en.errors.ALREADY_IN_CIRCLE);
    await alert.getByRole("link", { name: en.invite.openCircle, exact: true }).click();
    await expect(mila.page).toHaveURL(new RegExp(`/en/circles/${circleId}$`));
    await expect(mila.page.getByRole("heading", { name: en.participant.waitingTitle })).toBeVisible();
    // Nothing changed: still one place, same name.
    const view = await mila.api.participantView(circleId);
    expect(view.ok && view.data.me.displayName).toBe("Mila");
  });

  test("after the draw the link shows the drawn state, before sign-in", async ({ newUser }) => {
    const { circleId, organizer, joinToken, people } = await setupCircleViaApi(newUser, [
      { displayName: "Ana", wishlist: "Ana: tea" },
      { displayName: "Boris", wishlist: "Boris: honey" },
    ]);
    expect((await organizer.api.draw(circleId)).ok).toBe(true);

    // The organizer's card no longer offers the link.
    await organizer.page.goto(`/en/circles/${circleId}/manage`);
    const card = joinCard(organizer.page, "en");
    await expect(card.getByText(en.manage.joinClosed)).toBeVisible();
    await expect(card.getByLabel(en.manage.linkField)).toHaveCount(0);
    await expect(card.getByRole("button")).toHaveCount(0);
    expect(await organizer.api.updateJoinLink(circleId, { replace: true })).toEqual({ ok: false, error: { code: "CIRCLE_DRAWN" } });

    // A stranger: drawn notice, no sign-in form.
    const guest = await newUser();
    await openInvite(guest.page, linkFor(joinToken));
    const notice = guest.page.locator("main").getByRole("alert");
    await expect(notice).toContainText(en.invite.drawnTitle);
    await expect(notice).toContainText(en.invite.drawnText);
    await expect(guest.page.getByRole("button", { name: en.auth.signUpSubmit })).toHaveCount(0);
    await guest.api.signUp(nickname("tooLate"));
    expect(await guest.api.accept(joinToken, "X", "Y")).toEqual({ ok: false, error: { code: "CIRCLE_DRAWN" } });

    // A member re-opening it gets a way to their circle.
    const ana = people[0];
    await openInvite(ana.page, linkFor(joinToken));
    const memberNotice = ana.page.locator("main").getByRole("alert");
    await expect(memberNotice).toContainText(en.invite.drawnTitle);
    await memberNotice.getByRole("link", { name: en.invite.openCircle, exact: true }).click();
    await expect(ana.page).toHaveURL(new RegExp(`/en/circles/${circleId}$`));
    await expect(ana.page.getByRole("region", { name: en.participant.revealTitle })).toBeVisible();
  });
});
