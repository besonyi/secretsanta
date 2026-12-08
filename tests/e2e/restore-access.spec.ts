import {
  PHONE,
  acceptInline,
  copyIssuedLink,
  expect,
  fillAuthForm,
  fmt,
  nickname,
  openInvite,
  readRecipient,
  setupCircleViaApi,
  t,
  test,
} from "./helpers";

const en = t("en");

test("organizer restores a joined participant's place after the draw", async ({ newUser }) => {
  const { circleId, organizer, people } = await setupCircleViaApi(newUser, [
    { label: "Ana", displayName: "Ana Lost", wishlist: "Ana: a board game" },
    { label: "Boris", displayName: "Boris", wishlist: "Boris: honey" },
  ]);
  expect(await organizer.api.draw(circleId)).toEqual({ ok: true, data: { alreadyDrawn: false } });
  const ana = people[0];
  const before = await ana.api.participantView(circleId);
  if (!before.ok) throw new Error(before.error.code);
  const recipientBefore = before.data.assignment!;

  // Organizer: "Restore access" on Ana's row, confirm, copy the link.
  await organizer.page.goto(`/en/circles/${circleId}/manage`);
  // The organizer cannot reissue their own place.
  await expect(
    organizer.page.getByRole("group", { name: fmt(en.manage.actionsFor, { name: organizer.displayName }) }).getByRole("button"),
  ).toHaveCount(0);
  const row = organizer.page.getByRole("group", { name: fmt(en.manage.actionsFor, { name: "Ana Lost" }) });
  await row.getByRole("button", { name: en.manage.restore, exact: true }).click();
  await expect(organizer.page.getByText(fmt(en.manage.restoreConfirm, { name: "Ana Lost" }))).toBeVisible();
  await organizer.page.getByRole("button", { name: en.manage.restoreYes, exact: true }).click();
  const link = await copyIssuedLink(organizer.page, "en");

  // A brand-new account (Ana forgot her password) takes the place on her phone.
  const newAna = await newUser(PHONE);
  await openInvite(newAna.page, link);
  await expect(newAna.page.getByRole("heading", { level: 1, name: /^Restore your access to/ })).toBeVisible();
  await expect(newAna.page.getByText(fmt(en.invite.reissueText, { name: "Ana Lost" }))).toBeVisible();
  await fillAuthForm(newAna.page, "en", nickname("ana2"), "signUp");
  // The form is prefilled with the place's current name and wishlist.
  await expect(newAna.page.getByLabel(en.invite.displayName, { exact: true })).toHaveValue("Ana Lost");
  await expect(newAna.page.getByLabel(en.invite.wishlist, { exact: true })).toHaveValue("Ana: a board game");
  await acceptInline(newAna.page, "en", "Ana Lost", "Ana: a board game", "REISSUE");

  const result = await readRecipient(newAna.page, "en", circleId);
  expect(result.recipient).toBe(recipientBefore.recipientDisplayName);
  expect(result.wishlist).toBe(recipientBefore.recipientWishlist);

  // The old account no longer sees the circle.
  expect(await ana.api.participantView(circleId)).toEqual({ ok: false, error: { code: "NOT_FOUND" } });
  await ana.page.goto(`/en/circles/${circleId}`);
  await expect(ana.page.locator("main").getByRole("alert")).toContainText(en.errors.NOT_FOUND);
  await ana.page.goto("/en");
  await expect(ana.page.getByText(en.circles.empty)).toBeVisible();

  // The restore link is single-use too.
  const stranger = await newUser();
  await openInvite(stranger.page, link);
  await expect(stranger.page.locator("main").getByRole("alert")).toContainText(en.errors.INVITE_USED);

  // The organizer screen shows the place as joined again with no pending link.
  const view = await organizer.api.organizerView(circleId);
  expect(view.participants.find((p) => p.id === ana.participantId)).toMatchObject({ status: "JOINED", pendingInvite: null });
});
