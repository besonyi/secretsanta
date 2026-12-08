import type { Page } from "@playwright/test";
import {
  ORIGIN,
  expect,
  issueInviteViaUi,
  setupCircleViaApi,
  t,
  test,
} from "./helpers";

const en = t("en");

/** Describes the focused element and whether it shows a visible focus indicator. */
function focusInfo(page: Page) {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return null;
    const s = getComputedStyle(el);
    const outline = s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0;
    const shadow = s.boxShadow !== "none" && s.boxShadow !== "";
    return {
      tag: el.tagName.toLowerCase(),
      type: el.getAttribute("type"),
      name: el.getAttribute("name"),
      text: (el.textContent ?? "").trim().slice(0, 40),
      focusVisible: el.matches(":focus-visible"),
      ring: outline || shadow,
    };
  });
}

test("keyboard: tabbing through the sign-in form shows a visible focus ring", async ({ newUser }) => {
  const { page } = await newUser();
  await page.goto("/en/signin");
  await expect(page.getByRole("heading", { level: 1, name: en.auth.signInTitle })).toBeVisible();

  const wanted = new Set(["nickname", "password", "checkbox", "submit"]);
  const reached = new Set<string>();
  for (let i = 0; i < 20 && reached.size < wanted.size; i++) {
    await page.keyboard.press("Tab");
    const info = await focusInfo(page);
    expect(info, `Tab #${i + 1} focuses something`).not.toBeNull();
    expect(info!.focusVisible, `${JSON.stringify(info)} matches :focus-visible`).toBe(true);
    expect(info!.ring, `${JSON.stringify(info)} has an outline or box-shadow`).toBe(true);
    const key = info!.name ?? info!.type ?? "";
    if (wanted.has(key)) reached.add(key);
  }
  expect([...reached].sort()).toEqual([...wanted].sort());

  // Order within the form: nickname → password → show-password → submit.
  await page.getByLabel(en.auth.nickname, { exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel(en.auth.password, { exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByLabel(en.auth.showPassword)).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: en.auth.signInSubmit, exact: true })).toBeFocused();
});

test("phone: no horizontal scroll at 360 px on the main screens", async ({ newUser }, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "360 px layout is checked in the phone project");
  test.setTimeout(120_000);

  const fits = async (page: Page, what: string) => {
    await page.waitForLoadState("networkidle");
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, `${what} at ${page.url()} is ${width}px wide`).toBeLessThanOrEqual(360);
  };

  // Long, unbroken names stress wrapping.
  const { circleId, organizer, people } = await setupCircleViaApi(
    newUser,
    [
      { label: "Ana", displayName: "Anastasia-Konstantinopolskaya", wishlist: "A".repeat(120) },
      { label: "Boris", displayName: "Boris", wishlist: "Honey" },
    ],
    { name: "Very-long-circle-name-without-any-spaces-at-all-2026", displayName: "Organizer-With-A-Long-Name" },
  );
  const { page } = organizer;
  await page.setViewportSize({ width: 360, height: 800 });

  for (const locale of ["ru", "ro", "en"] as const) {
    const signedOut = (await newUser()).page;
    await signedOut.goto(`/${locale}`);
    await fits(signedOut, `landing ${locale}`);
    await signedOut.goto(`/${locale}/signup`);
    await fits(signedOut, `sign-up ${locale}`);
    await signedOut.goto(`/${locale}/signin`);
    await fits(signedOut, `sign-in ${locale}`);
  }

  await page.goto("/en");
  await expect(page.getByRole("heading", { level: 1, name: en.circles.title })).toBeVisible();
  await fits(page, "my circles");
  await page.goto("/en/circles/new");
  await fits(page, "new circle");

  await page.goto(`/en/circles/${circleId}/manage`);
  await issueInviteViaUi(page, "en", "Someone-with-a-very-long-invite-label");
  await page.getByLabel(en.manage.label, { exact: true }).fill("Shown link");
  await page.getByRole("button", { name: en.manage.issue, exact: true }).click();
  await expect(page.getByLabel(en.manage.linkField, { exact: true })).toBeVisible();
  await fits(page, "manage (open, link panel shown)");

  const invite = await organizer.api.issueInvite(circleId, "Preview");
  const guest = (await newUser()).page;
  await guest.goto(`${ORIGIN}/ru/invite#${invite.token}`);
  await expect(guest.getByRole("heading", { level: 1 })).toBeVisible();
  await fits(guest, "invite preview (ru)");

  await page.goto(`/en/circles/${circleId}`);
  await fits(page, "participant (open)");

  // Clear the pending invites, draw, and check the drawn screens.
  for (const p of (await organizer.api.organizerView(circleId)).participants) {
    if (p.status === "INVITED") await organizer.api.call("DELETE", `/api/circles/${circleId}/participants/${p.id}`);
  }
  expect((await organizer.api.draw(circleId)).ok).toBe(true);
  await page.goto(`/en/circles/${circleId}/manage`);
  await fits(page, "manage (drawn)");
  const ana = people[0].page;
  await ana.setViewportSize({ width: 360, height: 800 });
  await ana.goto(`/en/circles/${circleId}`);
  await ana.getByRole("button", { name: en.participant.revealButton }).click();
  await fits(ana, "participant (revealed)");
});
