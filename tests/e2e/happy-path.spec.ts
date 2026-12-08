import type { OrganizerView } from "@/contracts/santa";
import {
  ORIGIN,
  PHONE,
  addExclusionViaUi,
  createCircleViaUi,
  expect,
  fmt,
  joinCard,
  nickname,
  openInvite,
  readJoinLink,
  readRecipient,
  rowActions,
  signInViaUi,
  signUpAndAcceptInline,
  signUpViaUi,
  t,
  test,
  tokenOf,
} from "./helpers";

const en = t("en");

test("organizer and three friends: one shared link, exclusion, draw, results on the phone", async ({ newUser }) => {
  test.setTimeout(180_000);

  // --- Organizer signs up and creates a circle with a budget; lands on the join link -------
  const organizer = await newUser();
  const orgNick = nickname("olga");
  const organizerUrls: string[] = [];
  organizer.context.on("request", (r) => organizerUrls.push(r.url()));
  await signUpViaUi(organizer.page, "en", orgNick);
  const circleName = `Office party ${Date.now() % 100000}`;
  const org = { nick: orgNick, displayName: "Olga Organizer", wishlist: "Organizer: a hardcover notebook" };
  const circleId = await createCircleViaUi(organizer.page, "en", {
    name: circleName,
    giftBudget: "≈ 300 MDL",
    displayName: org.displayName,
    wishlist: org.wishlist,
  });
  await expect(organizer.page.getByRole("heading", { level: 1, name: circleName })).toBeVisible();
  // The card is focused for the organizer and holds the one link, with Share and Copy.
  await expect(organizer.page.locator("#join-link-title")).toBeFocused();
  const link = await readJoinLink(organizer.page, "en");
  const token = tokenOf(link);
  const card = joinCard(organizer.page, "en");
  await card.getByRole("button", { name: en.share.copy, exact: true }).click();
  await expect(card.getByText(en.share.copied, { exact: true })).toBeVisible();
  // Headless Chromium has no navigator.share, so Share falls back to copying.
  await card.getByRole("button", { name: en.share.share, exact: true }).click();
  await expect(card.getByText(en.share.copied, { exact: true })).toBeVisible();

  // --- Three friends open THE SAME link in their own contexts, sign up inline and join -----
  const friends = [
    { displayName: "Ana Popescu", wishlist: "Ana: warm wool socks" },
    { displayName: "Boris Ivanov", wishlist: "Boris: a jar of acacia honey" },
    { displayName: "Clara Moraru", wishlist: "Clara: a paperback mystery" },
  ];
  const people = [{ ...org, user: organizer }];
  for (const [i, f] of friends.entries()) {
    const user = await newUser();
    const urls: string[] = [];
    user.context.on("request", (r) => urls.push(r.url()));
    await openInvite(user.page, link);
    await expect(user.page.getByRole("heading", { level: 1, name: fmt(en.invite.joinTitle, { name: circleName }) })).toBeVisible();
    await expect(user.page.getByText("≈ 300 MDL", { exact: true })).toBeVisible();
    await expect(user.page.getByText(org.displayName, { exact: true })).toBeVisible();
    // "Already in: N" counts the organizer plus everyone who joined before.
    await expect(user.page.locator("dt", { hasText: en.invite.members }).locator("xpath=following-sibling::dd[1]")).toHaveText(String(i + 1));
    const nick = nickname(f.displayName.split(" ")[0].toLowerCase());
    await signUpAndAcceptInline(user.page, "en", nick, f.displayName, f.wishlist);
    expect(user.page.url()).not.toContain("#");
    await expect(user.page.getByRole("heading", { name: en.participant.waitingTitle })).toBeVisible();
    // The token was only ever in the fragment and is now forgotten by the page.
    expect(await user.page.evaluate(() => sessionStorage.getItem("santa_invite_token"))).toBeNull();
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) {
      expect(u.startsWith(`${ORIGIN}/`), `${u} is first-party`).toBe(true);
      expect(u, "no request URL carries the join token").not.toContain(token);
    }
    people.push({ nick, displayName: f.displayName, wishlist: f.wishlist, user });
  }

  // --- Organizer sees everyone, adds a mutual exclusion and runs the draw after confirming --
  await organizer.page.reload();
  for (const f of friends) await expect(rowActions(organizer.page, "en", f.displayName)).toBeVisible();
  const [ana, boris] = [friends[0].displayName, friends[1].displayName];
  await addExclusionViaUi(organizer.page, "en", ana, boris);

  await expect(organizer.page.getByText(en.manage.drawReady)).toBeVisible();
  await organizer.page.getByRole("button", { name: en.manage.drawStart, exact: true }).click();
  await expect(organizer.page.getByText(en.manage.drawConfirm)).toBeVisible();
  const organizerResponses: string[] = [];
  organizer.page.on("response", async (res) => {
    if (res.url().includes("/api/") && res.request().resourceType() === "fetch") {
      organizerResponses.push(await res.text().catch(() => ""));
    }
  });
  await organizer.page.getByRole("button", { name: en.manage.drawYes, exact: true }).click();
  await expect(organizer.page.getByText(en.manage.drawDone)).toBeVisible();

  // --- The organizer's manage screen shows neither wishlists nor recipients -----------------
  await organizer.page.reload();
  await expect(organizer.page.getByText(en.manage.drawDone)).toBeVisible();
  await expect(joinCard(organizer.page, "en").getByText(en.manage.joinClosed)).toBeVisible();
  const manageText = await organizer.page.locator("main").innerText();
  for (const p of people) expect(manageText).not.toContain(p.wishlist);
  expect(manageText).not.toContain(en.participant.revealTitle);
  await expect(organizer.page.getByRole("heading", { name: en.participant.recipientWishlist, exact: true })).toHaveCount(0);
  await expect(organizer.page.getByRole("region", { name: en.participant.revealTitle })).toHaveCount(0);
  await expect.poll(() => organizerResponses.length).toBeGreaterThan(0);
  for (const raw of organizerResponses) {
    for (const p of people) expect(raw).not.toContain(p.wishlist);
    expect(raw).not.toMatch(/assignment|recipientDisplayName|wishlist/i);
  }
  const view: OrganizerView = await organizer.api.organizerView(circleId);
  expect(JSON.stringify(view)).not.toMatch(/assignment|recipient(DisplayName|Wishlist)|wishlist/i);
  expect(view.joinLink.token).toBe(token);
  expect(organizerUrls.filter((u) => u.includes(token))).toEqual([]);

  // --- Everyone, the organizer included, opens their result on a phone ----------------------
  const names = people.map((p) => p.displayName);
  const seen = new Map<string, string>();
  for (const p of people) {
    // The participant view never carries the join token, not even the organizer's.
    const pv = await p.user.api.participantView(circleId);
    expect(pv.ok).toBe(true);
    expect(JSON.stringify(pv)).not.toContain(token);

    const phone = await newUser(PHONE);
    await signInViaUi(phone.page, "en", p.nick);
    const result = await readRecipient(phone.page, "en", circleId);

    expect(names.filter((n) => result.cardText.includes(n)), `${p.displayName} sees exactly one name`).toEqual([result.recipient]);
    expect(result.recipient).not.toBe(p.displayName);
    if (p.displayName === ana) expect(result.recipient).not.toBe(boris);
    if (p.displayName === boris) expect(result.recipient).not.toBe(ana);
    const recipient = people.find((q) => q.displayName === result.recipient);
    expect(recipient, `${result.recipient} is a participant`).toBeDefined();
    expect(result.wishlist).toBe(recipient!.wishlist);
    // No one else's wishlist is on the card.
    for (const q of people) if (q !== recipient) expect(result.cardText).not.toContain(q.wishlist);
    seen.set(p.displayName, result.recipient);
    expect(await phone.page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  }
  // Together the results form a full draw: everyone receives exactly once.
  expect(new Set(seen.values()).size).toBe(people.length);
});
