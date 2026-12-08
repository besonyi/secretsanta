import type { OrganizerView } from "@/contracts/santa";
import {
  PHONE,
  addExclusionViaUi,
  createCircleViaUi,
  expect,
  fmt,
  issueInviteViaUi,
  nickname,
  openInvite,
  readRecipient,
  signInViaUi,
  signUpAndAcceptInline,
  signUpViaUi,
  t,
  test,
} from "./helpers";

const en = t("en");

test("organizer and three friends: invites, exclusion, draw, results on the phone", async ({ newUser }) => {
  test.setTimeout(180_000);

  // --- Organizer signs up and creates a circle with a budget -------------------------------
  const organizer = await newUser();
  const orgNick = nickname("olga");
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

  // --- Three invites, each link copied from the UI ------------------------------------------
  const friends = [
    { label: "Ana from work", displayName: "Ana Popescu", wishlist: "Ana: warm wool socks" },
    { label: "Boris neighbour", displayName: "Boris Ivanov", wishlist: "Boris: a jar of acacia honey" },
    { label: "Clara cousin", displayName: "Clara Moraru", wishlist: "Clara: a paperback mystery" },
  ];
  const links: string[] = [];
  for (const f of friends) links.push(await issueInviteViaUi(organizer.page, "en", f.label));
  expect(new Set(links).size).toBe(3);
  for (const f of friends) {
    await expect(organizer.page.getByRole("group", { name: fmt(en.manage.actionsFor, { name: f.label }) })).toBeVisible();
  }

  // --- Each friend opens their link in their own context, signs up inline and accepts --------
  const people = [{ ...org, user: organizer }];
  for (const [i, f] of friends.entries()) {
    const user = await newUser();
    await openInvite(user.page, links[i]);
    await expect(user.page.getByRole("heading", { level: 1, name: fmt(en.invite.joinTitle, { name: circleName }) })).toBeVisible();
    await expect(user.page.getByText("≈ 300 MDL", { exact: true })).toBeVisible();
    await expect(user.page.getByText(org.displayName, { exact: true })).toBeVisible();
    const nick = nickname(f.displayName.split(" ")[0].toLowerCase());
    await signUpAndAcceptInline(user.page, "en", nick, f.displayName, f.wishlist);
    expect(user.page.url()).not.toContain("#");
    await expect(user.page.getByRole("heading", { name: en.participant.waitingTitle })).toBeVisible();
    // The token was only ever in the fragment and is now forgotten by the page.
    expect(await user.page.evaluate(() => sessionStorage.getItem("santa_invite_token"))).toBeNull();
    people.push({ nick, displayName: f.displayName, wishlist: f.wishlist, user });
  }

  // --- Organizer adds a mutual exclusion and runs the draw after confirming -----------------
  await organizer.page.reload();
  for (const f of friends) {
    await expect(organizer.page.getByRole("group", { name: fmt(en.manage.actionsFor, { name: f.displayName }) })).toBeVisible();
  }
  const [ana, boris] = [friends[0].displayName, friends[1].displayName];
  await addExclusionViaUi(organizer.page, "en", ana, boris);

  await expect(organizer.page.getByText(en.manage.drawReady)).toBeVisible();
  await organizer.page.getByRole("button", { name: en.manage.drawStart, exact: true }).click();
  await expect(organizer.page.getByText(en.manage.drawConfirm)).toBeVisible();
  const organizerViews: OrganizerView[] = [];
  organizer.page.on("response", async (res) => {
    if (res.url().endsWith(`/api/circles/${circleId}/organizer`)) organizerViews.push((await res.json()).data);
  });
  await organizer.page.getByRole("button", { name: en.manage.drawYes, exact: true }).click();
  await expect(organizer.page.getByText(en.manage.drawDone)).toBeVisible();

  // --- The organizer's manage screen shows neither wishlists nor recipients -----------------
  await organizer.page.reload();
  await expect(organizer.page.getByText(en.manage.drawDone)).toBeVisible();
  const manageText = await organizer.page.locator("main").innerText();
  for (const p of people) expect(manageText).not.toContain(p.wishlist);
  expect(manageText).not.toContain(en.participant.revealTitle);
  await expect(organizer.page.getByRole("heading", { name: en.participant.recipientWishlist, exact: true })).toHaveCount(0);
  await expect(organizer.page.getByRole("region", { name: en.participant.revealTitle })).toHaveCount(0);
  expect(organizerViews.length).toBeGreaterThan(0);
  for (const view of organizerViews) {
    const raw = JSON.stringify(view);
    for (const p of people) expect(raw).not.toContain(p.wishlist);
    expect(raw).not.toMatch(/assignment|recipientDisplayName|wishlist/i);
  }

  // --- Everyone, the organizer included, opens their result on a phone ----------------------
  const names = people.map((p) => p.displayName);
  const seen = new Map<string, string>();
  for (const p of people) {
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
