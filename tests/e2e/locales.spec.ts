import type { Page } from "@playwright/test";
import { LOCALES, type Locale } from "@/contracts/santa";
import {
  createCircleViaUi,
  expect,
  fillAuthForm,
  fmt,
  nickname,
  openInvite,
  readJoinLink,
  switchLanguage,
  t,
  test,
} from "./helpers";

const htmlLang = (page: Page) => page.locator("html");

for (const locale of LOCALES) {
  test(`short flow in ${locale}: language menu, sign-up, new circle, join-link preview`, async ({ newUser }) => {
    const d = t(locale);
    const organizer = await newUser();
    const { page } = organizer;

    // Landing, reached through the header's language menu from another language.
    const from: Locale = locale === "en" ? "ru" : "en";
    await page.goto(`/${from}`);
    await expect(htmlLang(page)).toHaveAttribute("lang", from);
    await switchLanguage(page, from, locale);
    await expect(page).toHaveURL(new RegExp(`/${locale}$`));
    await expect(htmlLang(page)).toHaveAttribute("lang", locale);
    await expect(page.getByRole("heading", { level: 1, name: d.landing.title })).toBeVisible();
    await expect(page.getByRole("heading", { level: 2, name: d.landing.stepsTitle })).toBeVisible();
    await expect(page.getByText(d.landing.step2)).toBeVisible();

    // Sign-up through the landing link
    await page.getByRole("link", { name: d.landing.signUp, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/${locale}/signup$`));
    await expect(page.getByRole("heading", { level: 1, name: d.auth.signUpTitle })).toBeVisible();
    await expect(page.getByText(d.auth.noRecovery)).toBeVisible();
    await fillAuthForm(page, locale, nickname(`loc${locale}`), "signUp");
    await expect(page.getByRole("heading", { level: 1, name: d.circles.title })).toBeVisible();
    await expect(page.getByText(d.circles.empty)).toBeVisible();
    await expect(htmlLang(page)).toHaveAttribute("lang", locale);

    // New circle: lands on the join link
    await page.getByRole("link", { name: d.circles.create, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: d.createCircle.title })).toBeVisible();
    const circleName = `Circle ${locale} ${Date.now() % 100000}`;
    await createCircleViaUi(page, locale, {
      name: circleName,
      giftBudget: "100 lei",
      displayName: `Org ${locale}`,
      wishlist: `Wishlist ${locale}`,
    });
    await expect(page.getByRole("heading", { level: 2, name: d.manage.participantsTitle })).toBeVisible();
    await expect(page.getByText(d.manage.joinLead)).toBeVisible();
    await expect(page.getByText(d.manage.privacyNote)).toBeVisible();
    await expect(page.getByRole("navigation", { name: d.manage.sectionsNav })).toBeVisible();
    await expect(htmlLang(page)).toHaveAttribute("lang", locale);

    // Join-link preview, opened signed out in another context
    const link = await readJoinLink(page, locale);
    const guest = await newUser();
    await openInvite(guest.page, link);
    await expect(htmlLang(guest.page)).toHaveAttribute("lang", locale);
    await expect(guest.page.getByRole("heading", { level: 1, name: fmt(d.invite.joinTitle, { name: circleName }) })).toBeVisible();
    await expect(guest.page.getByText(d.invite.authPrompt).first()).toBeVisible();
    await expect(guest.page.getByText(d.invite.members, { exact: true })).toBeVisible();
    await expect(guest.page.getByText(d.states.OPEN, { exact: true })).toBeVisible();
    await expect(guest.page.getByRole("button", { name: d.invite.tabSignUp, exact: true })).toBeVisible();
  });
}

test("language menu keeps the path, signed out and signed in", async ({ newUser }) => {
  const { page } = await newUser();

  // Signed out, on the sign-up page.
  await page.goto("/ru/signup");
  await expect(page.getByRole("heading", { level: 1, name: t("ru").auth.signUpTitle })).toBeVisible();
  await switchLanguage(page, "ru", "ro");
  await expect(page).toHaveURL(/\/ro\/signup$/);
  await expect(page.getByRole("heading", { level: 1, name: t("ro").auth.signUpTitle })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "ro");
  await switchLanguage(page, "ro", "en");
  await expect(page).toHaveURL(/\/en\/signup$/);
  await expect(page.getByRole("heading", { level: 1, name: t("en").auth.signUpTitle })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  // Signed in (account locale ru), on a circle's manage page: the path is kept and the choice is saved.
  await page.goto("/ru/signup");
  await fillAuthForm(page, "ru", nickname("switch"), "signUp");
  await expect(page.getByRole("heading", { level: 1, name: t("ru").circles.title })).toBeVisible();
  const circleId = await createCircleViaUi(page, "ru", { name: "Круг", displayName: "Я", wishlist: "Книга" });
  await switchLanguage(page, "ru", "ro");
  await expect(page).toHaveURL(new RegExp(`/ro/circles/${circleId}/manage$`));
  await expect(page.getByText(t("ro").manage.title, { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: t("ro").manage.joinTitle })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("lang", "ro");
  const me = await (await page.request.get("/api/me")).json();
  expect(me.data.locale).toBe("ro");
});
