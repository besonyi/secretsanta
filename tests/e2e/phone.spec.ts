import type { Locator, Page } from "@playwright/test";
import {
  expect,
  fillAuthForm,
  joinCard,
  linkFor,
  nickname,
  openInvite,
  readJoinLink,
  rowActions,
  setupCircleViaApi,
  t,
  test,
} from "./helpers";

const en = t("en");
const MIN_TAP = 44;

/**
 * Tap targets the UI deliberately leaves smaller than 44×44. Each entry is matched against the
 * element's description (see `audit`). Keep this list short and explained. Currently none.
 * Not measured at all: the "Skip to content" link, which is visually hidden until it gets
 * keyboard focus and so is never a touch target.
 */
const TAP_EXCEPTIONS: { pattern: RegExp; why: string }[] = [];

type Audit = {
  scrollWidth: number;
  targetCount: number;
  smallTargets: string[];
  smallFonts: string[];
};

/** Measures, in the page: horizontal overflow, tap-target sizes and input font sizes. */
function audit(page: Page): Promise<Audit> {
  return page.evaluate((min) => {
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 1 || r.height <= 1) return false; // e.g. the sr-only skip link
      if (el.closest("[hidden]")) return false;
      return el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
    };
    const describe = (el: Element) => {
      const r = el.getBoundingClientRect();
      const name = (el.getAttribute("aria-label") ?? (el as HTMLElement).innerText ?? "").trim().replace(/\s+/g, " ").slice(0, 40);
      return `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).trim().split(/\s+/).join(".")}` : ""} "${name}" ${Math.round(r.width)}×${Math.round(r.height)}`;
    };
    // Checkbox inputs count through their label (the whole row is the tap target).
    const targets = [...document.querySelectorAll("button, a[href], label:has(> input[type=checkbox])")].filter(visible);
    const smallTargets = targets
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width < min - 0.5 || r.height < min - 0.5;
      })
      .map(describe);
    const fields = [...document.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=hidden]), textarea, select")].filter(visible);
    const smallFonts = fields
      .filter((el) => parseFloat(getComputedStyle(el).fontSize) < 16)
      .map((el) => `${describe(el)} font-size ${getComputedStyle(el).fontSize}`);
    return { scrollWidth: document.documentElement.scrollWidth, targetCount: targets.length, smallTargets, smallFonts };
  }, MIN_TAP);
}

const exceptionsSeen = new Set<string>();

async function checkScreen(page: Page, what: string) {
  await page.waitForLoadState("networkidle");
  const a = await audit(page);
  expect(a.scrollWidth, `${what}: no horizontal scroll at 360 px`).toBeLessThanOrEqual(360);
  expect(a.targetCount, `${what}: has tap targets to check`).toBeGreaterThan(0);
  const unexpected = a.smallTargets.filter((d) => {
    const ex = TAP_EXCEPTIONS.find((e) => e.pattern.test(d));
    if (ex) exceptionsSeen.add(`${d} — ${ex.why}`);
    return !ex;
  });
  expect(unexpected, `${what}: tap targets under ${MIN_TAP}×${MIN_TAP}`).toEqual([]);
  expect(a.smallFonts, `${what}: inputs under 16px`).toEqual([]);
}

async function headerFitsOneRow(page: Page, what: string) {
  const header = page.locator("header.site-header");
  const box = (await header.boundingBox())!;
  expect(box.height, `${what}: signed-in header height`).toBeLessThan(72);
  await expect(page.getByRole("button", { name: en.header.account, exact: true })).toBeVisible();
}

/**
 * Focuses `last` the way a keyboard user moves to it (Tab from the previous field) and checks
 * the sticky bottom bar doesn't cover it.
 */
async function lastFieldClearOfBar(page: Page, previous: Locator, last: Locator, what: string) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await previous.focus();
  await page.keyboard.press("Tab");
  await expect(last).toBeFocused();
  const bar = page.locator(".action-bar");
  await expect(bar).toHaveCSS("position", "sticky");
  await expect
    .poll(
      async () => {
        const f = (await last.boundingBox())!;
        const b = (await bar.boundingBox())!;
        return { fieldTopOnScreen: f.y >= 0, coveredBy: Math.max(0, Math.round(f.y + f.height - b.y)) };
      },
      { message: `${what}: focused last field is clear of the sticky bar` },
    )
    .toEqual({ fieldTopOnScreen: true, coveredBy: 0 });
}

test("phone: layout, tap targets, input sizes, header and sticky bar on the main screens", async ({ newUser }, testInfo) => {
  test.skip(testInfo.project.name !== "phone", "360 px layout is checked in the phone project");
  test.setTimeout(180_000);

  // Long, unbroken names stress wrapping.
  const { circleId, organizer, people, joinToken } = await setupCircleViaApi(
    newUser,
    [
      { displayName: "Anastasia-Konstantinopolskaya", wishlist: "A".repeat(120) },
      { displayName: "Boris", wishlist: "Honey" },
    ],
    { name: "Very-long-circle-name-without-any-spaces-at-all-2026", displayName: "Organizer-With-A-Long-Name" },
  );
  // One-way, so a draw among three stays possible.
  await organizer.api.addExclusion(circleId, people[0].participantId, people[1].participantId, false);

  // --- Signed out: landing, sign-up, sign-in in every language ----------------------------
  for (const locale of ["ru", "ro", "en"] as const) {
    const { page } = await newUser();
    await page.goto(`/${locale}`);
    await checkScreen(page, `landing ${locale}`);
    await page.getByRole("button", { name: new RegExp(`^${t(locale).header.language}`) }).click();
    await checkScreen(page, `landing ${locale}, language menu open`);
    await page.goto(`/${locale}/signup`);
    await checkScreen(page, `sign-up ${locale}`);
    await page.goto(`/${locale}/signin`);
    await checkScreen(page, `sign-in ${locale}`);
  }

  // --- Invite, signed out (inline sign-up) and signed in (join form) -----------------------
  for (const locale of ["ru", "en"] as const) {
    const guest = await newUser();
    await openInvite(guest.page, linkFor(joinToken, locale));
    await expect(guest.page.getByRole("heading", { level: 1 })).toBeVisible();
    await expect(guest.page.getByRole("button", { name: t(locale).invite.tabSignUp })).toBeVisible();
    await checkScreen(guest.page, `invite ${locale}, signed out`);
    if (locale === "en") {
      await fillAuthForm(guest.page, "en", nickname("guest"), "signUp");
      await expect(guest.page.getByRole("heading", { level: 2, name: en.invite.formTitle })).toBeVisible();
      await checkScreen(guest.page, "invite, join form");
      await headerFitsOneRow(guest.page, "invite");
      await lastFieldClearOfBar(
        guest.page,
        guest.page.getByLabel(en.invite.displayName, { exact: true }),
        guest.page.getByLabel(en.invite.wishlist, { exact: true }),
        "invite join form",
      );
    }
  }

  // --- Signed in: my circles, create, manage, participant ----------------------------------
  const { page } = organizer;
  await page.goto("/en");
  await expect(page.getByRole("heading", { level: 1, name: en.circles.title })).toBeVisible();
  await checkScreen(page, "my circles");
  await headerFitsOneRow(page, "my circles");
  await page.getByRole("button", { name: en.header.account, exact: true }).click();
  await expect(page.getByRole("button", { name: en.header.signOut, exact: true })).toBeVisible();
  await checkScreen(page, "my circles, account menu open");
  await page.keyboard.press("Escape");

  await page.goto("/en/circles/new");
  await expect(page.getByLabel(en.createCircle.wishlist, { exact: true })).toBeVisible();
  await checkScreen(page, "new circle");
  await lastFieldClearOfBar(
    page,
    page.getByLabel(en.createCircle.displayName, { exact: true }),
    page.getByLabel(en.createCircle.wishlist, { exact: true }),
    "new circle",
  );

  await page.goto(`/en/circles/${circleId}/manage`);
  await readJoinLink(page, "en");
  await checkScreen(page, "manage (open)");
  await headerFitsOneRow(page, "manage");
  // The section nav stays at the top while scrolling.
  const nav = page.getByRole("navigation", { name: en.manage.sectionsNav });
  await expect(nav).toHaveCSS("position", "sticky");
  await page.locator("#settings").scrollIntoViewIfNeeded();
  await expect.poll(async () => Math.round((await nav.boundingBox())!.y)).toBe(0);
  // Confirm steps and the restore-link panel.
  await joinCard(page, "en").getByRole("button", { name: en.manage.replace, exact: true }).click();
  await rowActions(page, "en", "Boris").getByRole("button", { name: en.manage.remove, exact: true }).click();
  await checkScreen(page, "manage (confirm steps open)");
  await page.getByRole("button", { name: en.common.cancel, exact: true }).first().click();
  await page.getByRole("button", { name: en.common.cancel, exact: true }).first().click();
  await rowActions(page, "en", "Anastasia-Konstantinopolskaya").getByRole("button", { name: en.manage.restore, exact: true }).click();
  await page.getByRole("button", { name: en.manage.restoreYes, exact: true }).click();
  await expect(page.getByLabel(en.manage.restoreLinkField, { exact: true })).toBeVisible();
  await checkScreen(page, "manage (restore link shown)");

  await page.goto(`/en/circles/${circleId}`);
  await expect(page.getByRole("heading", { name: en.participant.waitingTitle })).toBeVisible();
  await checkScreen(page, "participant (open)");

  expect((await organizer.api.draw(circleId)).ok).toBe(true);
  await page.goto(`/en/circles/${circleId}/manage`);
  await expect(page.getByText(en.manage.drawDone)).toBeVisible();
  await checkScreen(page, "manage (drawn)");
  const ana = people[0];
  await ana.page.goto(`/en/circles/${circleId}`);
  await ana.page.getByRole("button", { name: en.participant.revealButton }).click();
  await expect(ana.page.getByRole("button", { name: en.participant.hideButton })).toBeVisible();
  await checkScreen(ana.page, "participant (revealed)");
  await headerFitsOneRow(ana.page, "participant");

  if (exceptionsSeen.size) testInfo.annotations.push({ type: "tap-target exceptions", description: [...exceptionsSeen].join("\n") });
});
