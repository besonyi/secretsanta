import { MIN_JOINED_TO_DRAW } from "@/contracts/santa";
import { expect, fmt, joinViaApi, setupCircleViaApi, t, test, type User } from "./helpers";

const en = t("en");

const duo = [
  { displayName: "Ana", wishlist: "Ana wants tea" },
  { displayName: "Boris", wishlist: "Boris wants honey" },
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
  const { circleId, organizer, people } = await setupCircleViaApi(newUser, duo);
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

test("draw blocker: fewer than three participants", async ({ newUser }) => {
  const { circleId, organizer, joinToken } = await setupCircleViaApi(newUser, []);
  const { page } = organizer;
  const manage = `/en/circles/${circleId}/manage`;
  const blocker = (n: number) => page.getByText(fmt(en.manage.blockerNotEnough, { min: MIN_JOINED_TO_DRAW, n }));

  // Just the organizer.
  await page.goto(manage);
  await expect(page.getByText(en.manage.participantsEmpty)).toBeVisible();
  await expect(page.getByText(en.manage.blockersTitle)).toBeVisible();
  await expect(blocker(1)).toBeVisible();
  await expect(page.getByRole("button", { name: en.manage.drawStart })).toHaveCount(0);
  expect(await organizer.api.draw(circleId)).toEqual({ ok: false, error: { code: "NOT_ENOUGH_PARTICIPANTS" } });

  // Two people: still blocked.
  await joinViaApi(newUser, joinToken, circleId, duo[0]);
  await page.reload();
  await expect(blocker(2)).toBeVisible();
  await expect(page.getByRole("button", { name: en.manage.drawStart })).toHaveCount(0);
  expect(await organizer.api.draw(circleId)).toEqual({ ok: false, error: { code: "NOT_ENOUGH_PARTICIPANTS" } });

  // The circle is still open and nobody has an assignment.
  const view = await organizer.api.organizerView(circleId);
  expect(view.circle.state).toBe("OPEN");
  expect(view.draw).toEqual({ canDraw: false, blockers: ["NOT_ENOUGH_PARTICIPANTS"] });
  const mine = await organizer.api.participantView(circleId);
  expect(mine.ok && mine.data.assignment).toBeNull();

  // A third person makes it ready; nothing pending ever blocks it.
  await joinViaApi(newUser, joinToken, circleId, duo[1]);
  await page.reload();
  await expect(page.getByText(en.manage.drawReady)).toBeVisible();
  await expect(page.getByText(en.manage.blockersTitle)).toHaveCount(0);
  await expect(page.getByRole("button", { name: en.manage.drawStart, exact: true })).toBeVisible();
});
