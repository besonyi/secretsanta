import { MIN_JOINED_TO_DRAW } from "@/contracts/santa";
import { expect, fmt, setupCircleViaApi, t, test, type User } from "./helpers";

const en = t("en");

const trio = [
  { label: "Ana", displayName: "Ana", wishlist: "Ana wants tea" },
  { label: "Boris", displayName: "Boris", wishlist: "Boris wants honey" },
];

async function assignmentsOf(circleId: string, users: User[]) {
  const out: string[] = [];
  for (const u of users) {
    const res = await u.api.participantView(circleId);
    if (!res.ok) throw new Error(res.error.code);
    out.push(JSON.stringify(res.data.assignment));
  }
  return out;
}

test("a repeat draw says it already happened and leaves the assignments unchanged", async ({ newUser }) => {
  const { circleId, organizer, people } = await setupCircleViaApi(newUser, trio);
  const everyone = [organizer, ...people];

  // Two manage tabs are open; the draw runs from the first one.
  const manage = `/en/circles/${circleId}/manage`;
  const stale = await organizer.context.newPage();
  await stale.goto(manage);
  await expect(stale.getByRole("button", { name: en.manage.drawStart, exact: true })).toBeVisible();

  await organizer.page.goto(manage);
  await organizer.page.getByRole("button", { name: en.manage.drawStart, exact: true }).click();
  await organizer.page.getByRole("button", { name: en.manage.drawYes, exact: true }).click();
  await expect(organizer.page.getByText(en.manage.drawDone)).toBeVisible();
  await expect(organizer.page.getByRole("button", { name: en.manage.drawStart })).toHaveCount(0);
  const before = await assignmentsOf(circleId, everyone);
  for (const a of before) expect(a).not.toBe("null");

  // Through the UI: the stale tab still offers the button; using it reports "already drawn".
  await stale.getByRole("button", { name: en.manage.drawStart, exact: true }).click();
  await stale.getByRole("button", { name: en.manage.drawYes, exact: true }).click();
  await expect(stale.getByText(en.manage.drawAlready)).toBeVisible();

  // Through the API.
  expect(await organizer.api.draw(circleId)).toEqual({ ok: true, data: { alreadyDrawn: true } });
  // A non-organizer cannot draw at all.
  expect(await people[0].api.draw(circleId)).toEqual({ ok: false, error: { code: "FORBIDDEN" } });

  expect(await assignmentsOf(circleId, everyone)).toEqual(before);
});

test("draw blockers: pending invites and fewer than three joined", async ({ newUser }) => {
  const { circleId, organizer } = await setupCircleViaApi(newUser, []);
  await organizer.api.issueInvite(circleId, "Pending Pat");
  const { page } = organizer;
  const manage = `/en/circles/${circleId}/manage`;

  // 1 joined + 1 invited: both blockers, no draw button.
  await page.goto(manage);
  await expect(page.getByText(en.manage.blockersTitle)).toBeVisible();
  await expect(page.getByText(fmt(en.manage.blockerNotEnough, { min: MIN_JOINED_TO_DRAW, n: 1 }))).toBeVisible();
  await expect(page.getByText(fmt(en.manage.blockerPending, { names: "Pending Pat" }))).toBeVisible();
  await expect(page.getByRole("button", { name: en.manage.drawStart })).toHaveCount(0);
  const res = await organizer.api.draw(circleId);
  expect(res.ok).toBe(false);
  if (!res.ok) expect(["NOT_ENOUGH_PARTICIPANTS", "PENDING_INVITES"]).toContain(res.error.code);

  // Revoke the pending invite through the UI: only "not enough" remains.
  const row = page.getByRole("group", { name: fmt(en.manage.actionsFor, { name: "Pending Pat" }) });
  await row.getByRole("button", { name: en.manage.revoke, exact: true }).click();
  await page.getByRole("button", { name: en.manage.revokeYes, exact: true }).click();
  await expect(page.getByText(en.manage.revoked)).toBeVisible();
  await expect(page.getByText(fmt(en.manage.blockerNotEnough, { min: MIN_JOINED_TO_DRAW, n: 1 }))).toBeVisible();
  await expect(page.getByText(/Still to reply/)).toHaveCount(0);
  expect(await organizer.api.draw(circleId)).toEqual({ ok: false, error: { code: "NOT_ENOUGH_PARTICIPANTS" } });

  // The circle is still open and nobody has an assignment.
  const view = await organizer.api.organizerView(circleId);
  expect(view.circle.state).toBe("OPEN");
  expect(view.draw).toEqual({ canDraw: false, blockers: ["NOT_ENOUGH_PARTICIPANTS"] });
  const mine = await organizer.api.participantView(circleId);
  expect(mine.ok && mine.data.assignment).toBeNull();
});

test("draw blocker: three joined but one invite still pending", async ({ newUser }) => {
  const { circleId, organizer } = await setupCircleViaApi(newUser, trio);
  await organizer.api.issueInvite(circleId, "Late Lena");
  await organizer.page.goto(`/en/circles/${circleId}/manage`);
  await expect(organizer.page.getByText(fmt(en.manage.blockerPending, { names: "Late Lena" }))).toBeVisible();
  await expect(organizer.page.getByText(/You need at least/)).toHaveCount(0);
  await expect(organizer.page.getByRole("button", { name: en.manage.drawStart })).toHaveCount(0);
  expect(await organizer.api.draw(circleId)).toEqual({ ok: false, error: { code: "PENDING_INVITES" } });
  expect((await organizer.api.organizerView(circleId)).circle.state).toBe("OPEN");
});
