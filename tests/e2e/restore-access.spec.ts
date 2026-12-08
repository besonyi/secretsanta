import {
  PHONE,
  acceptInline,
  expect,
  fillAuthForm,
  fmt,
  inviteLinkRe,
  nickname,
  openInvite,
  readRecipient,
  rowActions,
  setupCircleViaApi,
  t,
  test,
} from "./helpers";

const en = t("en");

test("organizer restores a participant's place after the draw; the link works once", async ({ newUser }) => {
  const { circleId, organizer, people, joinToken } = await setupCircleViaApi(newUser, [
    { displayName: "Ana Lost", wishlist: "Ana: a board game" },
    { displayName: "Boris", wishlist: "Boris: honey" },
  ]);
  expect(await organizer.api.draw(circleId)).toEqual({ ok: true, data: { alreadyDrawn: false } });
  const ana = people[0];
  const before = await ana.api.participantView(circleId);
  if (!before.ok) throw new Error(before.error.code);
  const recipientBefore = before.data.assignment!;

  // Organizer: "Restore access" on Ana's row, confirm, read the link from its panel.
  const { page } = organizer;
  await page.goto(`/en/circles/${circleId}/manage`);
  // The organizer has no actions on their own place; after the draw nobody can be removed.
  await expect(rowActions(page, "en", organizer.displayName)).toHaveCount(0);
  const row = rowActions(page, "en", "Ana Lost");
  await expect(row.getByRole("button", { name: en.manage.remove })).toHaveCount(0);
  await row.getByRole("button", { name: en.manage.restore, exact: true }).click();
  await expect(page.getByText(fmt(en.manage.restoreConfirm, { name: "Ana Lost" }))).toBeVisible();
  await page.getByRole("button", { name: en.manage.restoreYes, exact: true }).click();
  const panel = page.getByRole("region", { name: fmt(en.manage.restoreLinkTitle, { name: "Ana Lost" }) });
  await expect(panel).toBeVisible();
  await expect(panel.getByText(en.manage.restoreWarning)).toBeVisible();
  const field = panel.getByLabel(en.manage.restoreLinkField, { exact: true });
  await expect(field).toHaveValue(inviteLinkRe("en"));
  const link = await field.inputValue();
  expect(link.split("#")[1]).not.toBe(joinToken);
  await panel.getByRole("button", { name: en.share.copy, exact: true }).click();
  await expect(panel.getByText(en.share.copied, { exact: true })).toBeVisible();
  await panel.getByRole("button", { name: en.common.done, exact: true }).click();
  await expect(panel).toBeHidden();

  // A brand-new account (Ana forgot her password) takes the place on her phone.
  const newAna = await newUser(PHONE);
  await openInvite(newAna.page, link);
  await expect(newAna.page.getByRole("heading", { level: 1, name: /^Restore your access to/ })).toBeVisible();
  await expect(newAna.page.getByText(fmt(en.invite.restoreText, { name: "Ana Lost" }))).toBeVisible();
  await fillAuthForm(newAna.page, "en", nickname("ana2"), "signUp");
  // The form is prefilled with the place's current name and wishlist.
  await expect(newAna.page.getByLabel(en.invite.displayName, { exact: true })).toHaveValue("Ana Lost");
  await expect(newAna.page.getByLabel(en.invite.wishlist, { exact: true })).toHaveValue("Ana: a board game");
  await acceptInline(newAna.page, "en", "Ana Lost", "Ana: a board game", "RESTORE");

  const result = await readRecipient(newAna.page, "en", circleId);
  expect(result.recipient).toBe(recipientBefore.recipientDisplayName);
  expect(result.wishlist).toBe(recipientBefore.recipientWishlist);

  // The old account no longer sees the circle.
  expect(await ana.api.participantView(circleId)).toEqual({ ok: false, error: { code: "NOT_FOUND" } });
  await ana.page.goto(`/en/circles/${circleId}`);
  await expect(ana.page.locator("main").getByRole("alert")).toContainText(en.errors.NOT_FOUND);
  await ana.page.goto("/en");
  await expect(ana.page.getByText(en.circles.empty)).toBeVisible();

  // The restore link works only once.
  const stranger = await newUser();
  await openInvite(stranger.page, link);
  await expect(stranger.page.locator("main").getByRole("alert")).toContainText(en.errors.INVITE_USED);
  await expect(stranger.page.getByRole("button", { name: en.invite.submitRestore })).toHaveCount(0);
  await stranger.api.signUp(nickname("late"));
  expect(await stranger.api.accept(link.split("#")[1], "X", "Y")).toEqual({ ok: false, error: { code: "INVITE_USED" } });

  // The organizer screen shows no pending restore link for the place any more.
  const view = await organizer.api.organizerView(circleId);
  expect(view.participants.find((p) => p.id === ana.participantId)).toMatchObject({ displayName: "Ana Lost", pendingRestore: null });
});
