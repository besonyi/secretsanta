import { expect, test } from "@playwright/test";
import { endpoints } from "../../src/contracts/santa";

test("organizer draws privately and a participant sees their result at 360 px", async ({ page, browser }) => {
  await page.goto("/en");
  const origin = new URL(page.url()).origin;
  await page.getByLabel("Circle name").fill("Winter circle");
  await page.getByRole("button", { name: "Create circle" }).click();
  await expect(page).toHaveURL(/\/en\/organizer\/[^/]+$/);
  const circleId = new URL(page.url()).pathname.split("/").at(-1)!;

  const participants = [
    { name: "Ada", wish: "A puzzle", recipient: "Carmen", recipientWish: "A notebook" },
    { name: "Boris", wish: "Winter tea", recipient: "Ada", recipientWish: "A puzzle" },
    { name: "Carmen", wish: "A notebook", recipient: "Boris", recipientWish: "Winter tea" },
  ];
  const contexts = await Promise.all(participants.map((_, index) => browser.newContext({
    baseURL: origin,
    ...(index === 0 ? { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true } : {}),
  })));

  try {
    let previousLink = "";
    const pages = [];
    for (const [index, participant] of participants.entries()) {
      await page.getByLabel("Participant name").fill(participant.name);
      await page.getByRole("button", { name: "Create invitation" }).click();

      const input = page.getByLabel("Invitation link");
      await expect(input).not.toHaveValue(previousLink);
      await expect(page.getByRole("button", { name: "Run draw" })).toBeDisabled();
      const link = new URL(await input.inputValue());
      previousLink = link.href;
      expect(link.origin).toBe(origin);
      expect(link.pathname).toBe("/en/invite");
      expect(link.search).toBe("");
      expect(link.hash).toMatch(/^#[\w-]{43}$/);

      const context = contexts[index];
      const preview = await context.request.get(link.pathname);
      expect(preview.ok()).toBeTruthy();
      expect(preview.headers()["referrer-policy"]).toBe("no-referrer");

      const participantPage = await context.newPage();
      pages.push(participantPage);
      await participantPage.goto(link.href);
      await expect(participantPage).toHaveURL(link.origin + link.pathname);
      await participantPage.getByLabel("Your name").fill(participant.name);
      await participantPage.getByRole("button", { name: "Accept invitation" }).click();
      await expect(participantPage).toHaveURL(origin + "/en/participant/" + circleId);

      if (index === 0) {
        const repeated = await context.request.post(endpoints.acceptInvitation.path(), {
          headers: { origin },
          data: { name: participant.name, token: link.hash.slice(1) },
        });
        expect(await repeated.json()).toEqual({ ok: false, error: { code: "TOKEN_USED" } });
      }

      await participantPage.getByLabel("Your wish").fill(participant.wish);
      const wishSaved = participantPage.waitForResponse(
        (response) => response.request().method() === "PATCH" &&
          new URL(response.url()).pathname === endpoints.updateWish.path(circleId),
      );
      await participantPage.getByRole("button", { name: "Save wish" }).click();
      expect(await (await wishSaved).json()).toEqual({ ok: true, data: null });
    }

    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByLabel("Gift giver").selectOption({ label: "Ada" });
    await page.getByLabel("Recipient", { exact: true }).selectOption({ label: "Boris" });
    const exclusionSaved = page.waitForResponse(
      (response) => response.request().method() === "PUT" &&
        new URL(response.url()).pathname === endpoints.updateExclusions.path(circleId),
    );
    await page.getByRole("button", { name: "Add exclusion" }).click();
    expect(await (await exclusionSaved).json()).toEqual({ ok: true, data: null });

    const drawn = page.waitForResponse(
      (response) => response.request().method() === "POST" &&
        new URL(response.url()).pathname === endpoints.draw.path(circleId),
    );
    await page.getByRole("button", { name: "Run draw" }).click();
    expect(await (await drawn).json()).toEqual({ ok: true, data: null });

    await expect(page.getByText("Draw complete", { exact: true })).toBeVisible();

    const repeatedDraw = await page.request.post(endpoints.draw.path(circleId), {
      headers: { origin },
      data: {},
    });
    expect(await repeatedDraw.json()).toEqual({ ok: false, error: { code: "ALREADY_DRAWN" } });

    const organizerResponse = await page.request.get(endpoints.organizer.path(circleId));
    expect(organizerResponse.headers()["cache-control"]).toContain("no-store");
    expect(await organizerResponse.json()).toEqual({
      ok: true,
      data: {
        circle: { id: circleId, title: "Winter circle", status: "DRAWN" },
        exclusions: [{ giverId: expect.any(String), recipientId: expect.any(String) }],
        participants: expect.arrayContaining(participants.map(({ name }) => ({
          id: expect.any(String), name, invitationStatus: "ACCEPTED",
        }))),
      },
    });

    const roleDenied = await contexts[0].request.get(endpoints.organizer.path(circleId));
    expect(roleDenied.ok()).toBeFalsy();
    for (const [index, participant] of participants.entries()) {
      const participantPage = pages[index];
      await participantPage.reload();
      await expect(participantPage.getByTestId("recipient-name")).toHaveText(participant.recipient);
      await expect(participantPage.getByTestId("recipient-wish")).toHaveText(participant.recipientWish);
      const response = await contexts[index].request.get(endpoints.participant.path(circleId));
      expect(await response.json()).toEqual({
        ok: true,
        data: {
          circle: { id: circleId, title: "Winter circle", status: "DRAWN" },
          name: participant.name,
          wish: participant.wish,
          recipient: { name: participant.recipient, wish: participant.recipientWish },
        },
      });
    }

    expect(await pages[0].evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("language switch, visible keyboard focus, and invalid invitation", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect(page.getByLabel("Название круга")).toBeVisible();
  await page.getByRole("link", { name: "Română" }).click();
  await expect(page).toHaveURL(/\/ro\/?$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "ro");
  await expect(page.getByLabel("Numele cercului")).toBeVisible();
  await page.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en\/?$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  const input = page.getByLabel("Circle name");
  await input.fill("Keyboard test");
  await input.focus();
  await page.keyboard.press("Tab");
  const create = page.getByRole("button", { name: "Create circle" });
  await expect(create).toBeFocused();
  expect(await create.evaluate((element) => {
    const style = getComputedStyle(element);
    return element.matches(":focus-visible") &&
      ((style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== "none");
  })).toBe(true);

  await page.goto("/en/invite#" + "A".repeat(43));
  await expect(page).toHaveURL(/\/en\/invite$/);
  await page.getByLabel("Your name").fill("Invalid invitation");
  await page.getByRole("button", { name: "Accept invitation" }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText("This invitation link is invalid.");
});
