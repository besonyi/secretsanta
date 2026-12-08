import type { Page } from "@playwright/test";
import { expect, joinCard, setupCircleViaApi, t, test } from "./helpers";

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
      text: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 40),
      focusVisible: el.matches(":focus-visible"),
      ring: outline || shadow,
    };
  });
}

test("keyboard: tabbing through the header and sign-in form shows a visible focus ring", async ({ newUser }) => {
  const { page } = await newUser();
  await page.goto("/en/signin");
  await expect(page.getByRole("heading", { level: 1, name: en.auth.signInTitle })).toBeVisible();

  const wanted = new Set(["language", "nickname", "password", "checkbox", "submit"]);
  const reached = new Set<string>();
  for (let i = 0; i < 20 && reached.size < wanted.size; i++) {
    await page.keyboard.press("Tab");
    const info = await focusInfo(page);
    expect(info, `Tab #${i + 1} focuses something`).not.toBeNull();
    expect(info!.focusVisible, `${JSON.stringify(info)} matches :focus-visible`).toBe(true);
    expect(info!.ring, `${JSON.stringify(info)} has an outline or box-shadow`).toBe(true);
    const key = info!.text.startsWith(en.header.language) ? "language" : (info!.name ?? info!.type ?? "");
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

test("keyboard: the join-link card's controls show a focus ring on the dark card", async ({ newUser }) => {
  const { circleId, organizer } = await setupCircleViaApi(newUser, []);
  const { page } = organizer;
  await page.goto(`/en/circles/${circleId}/manage`);
  const card = joinCard(page, "en");
  await card.getByLabel(en.manage.linkField, { exact: true }).focus();
  for (const name of [en.share.share, en.share.copy, en.manage.pause, en.manage.replace]) {
    await page.keyboard.press("Tab");
    await expect(card.getByRole("button", { name, exact: true })).toBeFocused();
    const info = await focusInfo(page);
    expect(info!.focusVisible && info!.ring, `${name} shows a focus ring`).toBe(true);
  }
});
