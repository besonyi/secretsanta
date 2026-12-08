import { expect, exclusionRow, fmt, rowActions, setupCircleViaApi, t, test } from "./helpers";

const en = t("en");

test("organizer removes a participant before the draw; they lose the circle and their exclusions", async ({ newUser }) => {
  const { circleId, organizer, joinToken, people, name } = await setupCircleViaApi(newUser, [
    { displayName: "Ana", wishlist: "Ana: tea" },
    { displayName: "Boris", wishlist: "Boris: honey" },
    { displayName: "Clara", wishlist: "Clara: a book" },
  ]);
  const [ana, boris, clara] = people;
  await organizer.api.addExclusion(circleId, boris.participantId, clara.participantId);
  await organizer.api.addExclusion(circleId, ana.participantId, organizer.participantId);

  const { page } = organizer;
  await page.goto(`/en/circles/${circleId}/manage`);
  await expect(exclusionRow(page, "en", "Boris", "Clara")).toBeVisible();
  await expect(exclusionRow(page, "en", "Ana", organizer.displayName)).toBeVisible();

  // The organizer's own row has no actions at all: they can't remove themselves.
  await expect(rowActions(page, "en", organizer.displayName)).toHaveCount(0);
  const ownRow = page.locator("#people li").filter({ hasText: en.manage.organizerBadge });
  await expect(ownRow.getByRole("button")).toHaveCount(0);
  expect(await organizer.api.removeParticipant(circleId, organizer.participantId)).toEqual({
    ok: false,
    error: { code: "CANNOT_TARGET_SELF" },
  });

  // Cancel first: nothing happens.
  await rowActions(page, "en", "Boris").getByRole("button", { name: en.manage.remove, exact: true }).click();
  await expect(page.getByText(fmt(en.manage.removeConfirm, { name: "Boris" }))).toBeVisible();
  await page.locator("#people").getByRole("button", { name: en.common.cancel, exact: true }).click();
  await expect(rowActions(page, "en", "Boris")).toBeVisible();

  // Then confirm.
  await rowActions(page, "en", "Boris").getByRole("button", { name: en.manage.remove, exact: true }).click();
  await page.getByRole("button", { name: en.manage.removeYes, exact: true }).click();
  await expect(page.locator("#people").getByText(en.manage.removed, { exact: true })).toBeVisible();
  await expect(rowActions(page, "en", "Boris")).toHaveCount(0);
  await expect(page.locator("#people li").filter({ hasText: /^Boris/ })).toHaveCount(0);
  // Boris's exclusion went with him; the unrelated one stays.
  await expect(exclusionRow(page, "en", "Boris", "Clara")).toHaveCount(0);
  await expect(exclusionRow(page, "en", "Ana", organizer.displayName)).toBeVisible();
  const view = await organizer.api.organizerView(circleId);
  expect(view.participants.map((p) => p.displayName).sort()).toEqual(["Ana", "Clara", organizer.displayName].sort());
  expect(view.exclusions.some((e) => e.giverId === boris.participantId || e.recipientId === boris.participantId)).toBe(false);
  expect(view.exclusions).toHaveLength(2); // Ana ⇄ organizer, both directions

  // Boris no longer sees the circle.
  expect(await boris.api.participantView(circleId)).toEqual({ ok: false, error: { code: "NOT_FOUND" } });
  await boris.page.goto(`/en/circles/${circleId}`);
  await expect(boris.page.locator("main").getByRole("alert")).toContainText(en.errors.NOT_FOUND);
  await boris.page.goto("/en");
  await expect(boris.page.getByText(en.circles.empty)).toBeVisible();
  await expect(boris.page.getByText(name)).toHaveCount(0);

  // While the link stays the same he could join again (the confirm text says so).
  const back = await boris.api.accept(joinToken, "Boris", "Boris: honey");
  expect(back).toEqual({ ok: true, data: { circleId } });
});
