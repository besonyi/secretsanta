import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { endpoints } from "../../src/contracts/santa";

async function registerOrganizer(page: Page) {
  const credentials = { username: `santa-${randomUUID().slice(0, 12)}`, password: "test only winter password" };
  await page.goto("/en");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await page.getByLabel("Username").fill(credentials.username);
  await page.getByLabel("Password", { exact: true }).fill(credentials.password);
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await expect(page).toHaveURL(/\/en\/organizer$/);
  return credentials;
}

async function createCircle(page: Page, title: string) {
  await page.getByLabel("Circle name").fill(title);
  await page.getByRole("button", { name: "Create circle" }).click();
  await expect(page).toHaveURL(/\/en\/organizer\/[^/]+$/);
}

test("organizer draws privately and a participant sees their result at 360 px", async ({ page, browser }) => {
  await registerOrganizer(page);
  const origin = new URL(page.url()).origin;
  await createCircle(page, "Winter circle");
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
    let memberCredentials!: { username: string; password: string };
    const pages = [];
    for (const [index, participant] of participants.entries()) {
      await page.getByLabel("Participant name").fill(participant.name);
      await page.getByRole("button", { name: "Create invitation" }).click();

      const input = page.getByLabel("Invitation link");
      await expect(input).not.toHaveValue(previousLink);
      if (index < 2) await expect(page.getByRole("button", { name: "Run draw" })).toBeDisabled();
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
      if (index === 0) {
        const anonymousAcceptance = await context.request.post(endpoints.acceptInvitation.path(), {
          headers: { origin },
          data: { name: participant.name, token: link.hash.slice(1) },
        });
        expect(anonymousAcceptance.status()).toBe(401);
      }

      const participantPage = await context.newPage();
      pages.push(participantPage);
      await participantPage.goto(link.href);
      await expect(participantPage).toHaveURL(link.origin + link.pathname);
      await participantPage.getByLabel("Username").fill(`member-${randomUUID().slice(0, 12)}`);
      const memberUsername = await participantPage.getByLabel("Username").inputValue();
      const memberPassword = "test only participant password";
      await participantPage.getByLabel("Password", { exact: true }).fill(memberPassword);
      await participantPage.getByRole("button", { name: "Register", exact: true }).click();
      if (index === 0) memberCredentials = { username: memberUsername, password: memberPassword };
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

    await page.getByLabel("Participant name").fill("Later guest");
    await page.getByRole("button", { name: "Create invitation" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: "Later guest" })).toBeVisible();
    const pendingInput = page.getByLabel("Invitation link");
    await expect(pendingInput).not.toHaveValue(previousLink);
    const pendingLink = new URL(await pendingInput.inputValue());
    await page.getByRole("button", { name: "Run draw", exact: true }).click();
    await expect(page.getByText("Draw complete", { exact: true })).toHaveCount(0);
    const drawn = page.waitForResponse(
      (response) => response.request().method() === "POST" &&
        new URL(response.url()).pathname === endpoints.draw.path(circleId),
    );
    await page.getByRole("button", { name: "Close pending invitations and run draw" }).click();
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
        participants: expect.arrayContaining([
          ...participants.map(({ name }) => ({ id: expect.any(String), name, invitationStatus: "ACCEPTED" })),
          { id: expect.any(String), name: "Later guest", invitationStatus: "REVOKED" },
        ]),
      },
    });

    const lateAcceptance = await contexts[0].request.post(endpoints.acceptInvitation.path(), {
      headers: { origin },
      data: { name: "Later guest", token: pendingLink.hash.slice(1) },
    });
    expect(await lateAcceptance.json()).toEqual({ ok: false, error: { code: "INVALID_TOKEN" } });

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

    const member = pages[0];
    await expect(member.getByRole("link", { name: "Link my participation" })).toHaveCount(0);
    await member.goto("/en/participant");
    await expect(member.getByRole("link", { name: /Winter circle/ })).toBeVisible();
    await member.getByRole("button", { name: "Log out" }).click();
    await expect(member).toHaveURL(/\/en(?:\?role=participant)?$/);
    expect((await member.request.get(endpoints.participant.path(circleId))).status()).toBe(401);

    const newDevice = await browser.newContext({baseURL: origin});
    try {
      const signedIn = await newDevice.newPage();
      await signedIn.goto("/en?role=participant");
      await signedIn.getByLabel("Username").fill(memberCredentials.username);
      await signedIn.getByLabel("Password", { exact: true }).fill(memberCredentials.password);
      await signedIn.getByRole("button", { name: "Log in", exact: true }).click();
      await signedIn.getByRole("link", { name: /Winter circle/ }).click();
      await expect(signedIn.getByTestId("recipient-name")).toHaveText(participants[0].recipient);
      await expect(signedIn.getByTestId("recipient-wish")).toHaveText(participants[0].recipientWish);
      expect((await signedIn.request.get(endpoints.organizer.path(circleId))).status()).toBe(401);
    } finally {
      await newDevice.close();
    }
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

test("a new organizer session can reopen all circles and retained participants", async ({ page, browser }) => {
  const credentials = await registerOrganizer(page);
  const origin = new URL(page.url()).origin;
  await createCircle(page, "First circle");
  await page.getByLabel("Participant name").fill("Future participant");
  await page.getByRole("button", { name: "Create invitation" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Future participant" })).toBeVisible();
  await page.getByRole("link", { name: "Back to circles" }).click();
  await createCircle(page, "Second circle");
  await page.getByRole("link", { name: "Back to circles" }).click();
  await page.getByRole("button", { name: "Log out" }).click();
  await expect(page).toHaveURL(/\/en$/);
  expect((await page.request.get(endpoints.listCircles.path())).status()).toBe(401);

  const freshSession = await browser.newContext({ baseURL: origin });
  try {
    const signedIn = await freshSession.newPage();
    await signedIn.goto("/en");
    await signedIn.getByLabel("Username").fill(credentials.username);
    await signedIn.getByLabel("Password", { exact: true }).fill(credentials.password);
    await signedIn.getByRole("button", { name: "Log in", exact: true }).click();
    await expect(signedIn.getByRole("heading", { name: "Your circles" })).toBeVisible();
    await expect(signedIn.getByRole("link", { name: /Second circle/ })).toBeVisible();
    await signedIn.getByRole("link", { name: /First circle/ }).click();
    await expect(signedIn.getByRole("listitem").filter({ hasText: "Future participant" })).toBeVisible();
  } finally {
    await freshSession.close();
  }
});

test("language switch, visible keyboard focus, and invalid invitation", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "ru");
  await expect(page.getByLabel("Имя пользователя")).toBeVisible();
  await page.getByRole("link", { name: "Română" }).click();
  await expect(page).toHaveURL(/\/ro\/?$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "ro");
  await expect(page.getByLabel("Nume de utilizator")).toBeVisible();
  await page.getByRole("link", { name: "English" }).click();
  await expect(page).toHaveURL(/\/en\/?$/);
  await expect(page.locator("html")).toHaveAttribute("lang", "en");

  const input = page.getByLabel("Username");
  await input.focus();
  await page.keyboard.press("Tab");
  const password = page.getByLabel("Password", { exact: true });
  await expect(password).toBeFocused();
  expect(await password.evaluate((element) => {
    const style = getComputedStyle(element);
    return element.matches(":focus-visible") &&
      ((style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== "none");
  })).toBe(true);

  await page.goto("/en/invite#" + "A".repeat(43));
  await expect(page).toHaveURL(/\/en\/invite$/);
  await page.getByLabel("Username").fill(`member-${randomUUID().slice(0, 12)}`);
  await page.getByLabel("Password", { exact: true }).fill("test only participant password");
  await page.getByRole("button", { name: "Register", exact: true }).click();
  await page.getByLabel("Your name").fill("Invalid invitation");
  await page.getByRole("button", { name: "Accept invitation" }).click();
  await expect(page.locator("main").getByRole("alert")).toHaveText("This invitation link is invalid.");
});
