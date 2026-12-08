import { expect, setupCircleViaApi, test } from "./helpers";

const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

test("installable: manifest, icons and theme colour", async ({ newUser }) => {
  const { page, context } = await newUser();
  const res = await context.request.get("/manifest.webmanifest");
  expect(res.status()).toBe(200);
  const manifest = (await res.json()) as {
    name?: string;
    display?: string;
    start_url?: string;
    icons?: { src: string; sizes: string; type?: string }[];
  };
  expect(manifest.name).toBeTruthy();
  expect(manifest.display).toBe("standalone");
  expect(manifest.start_url).toBeTruthy();
  for (const size of ["192x192", "512x512"]) {
    const icon = manifest.icons?.find((i) => i.sizes.split(/\s+/).includes(size));
    expect(icon, `a ${size} icon`).toBeDefined();
    const img = await context.request.get(icon!.src);
    expect(img.status(), `${icon!.src}`).toBe(200);
    expect(img.headers()["content-type"]).toContain("image/png");
    expect([...(await img.body()).subarray(0, 8)]).toEqual(PNG_MAGIC);
  }

  for (const path of ["/apple-icon.png", "/icon.svg"]) {
    const r = await context.request.get(path);
    expect(r.status(), path).toBe(200);
  }
  expect([...(await (await context.request.get("/apple-icon.png")).body()).subarray(0, 8)]).toEqual(PNG_MAGIC);
  expect((await context.request.get("/icon.svg")).headers()["content-type"]).toContain("image/svg+xml");

  await page.goto("/en");
  await expect(page.locator('meta[name="theme-color"]').first()).toHaveAttribute("content", /^#[0-9a-f]{3,8}$/i);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", /manifest\.webmanifest/);
  // The linked icons are the ones that respond.
  for (const sel of ['link[rel="apple-touch-icon"]', 'link[rel="icon"][type="image/svg+xml"]']) {
    const href = await page.locator(sel).first().getAttribute("href");
    expect(href, sel).toBeTruthy();
    expect((await context.request.get(href!)).status(), href!).toBe(200);
  }
});

test("page titles name the app once", async ({ newUser }) => {
  const { circleId, organizer } = await setupCircleViaApi(newUser, []);
  const { page } = organizer;
  const count = (s: string) => s.split("SantaCircle").length - 1;
  for (const path of ["/en", "/ru", "/ro", "/en/signin", "/ro/signup", "/en/circles/new", `/en/circles/${circleId}`, `/ru/circles/${circleId}/manage`, "/en/invite"]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const title = await page.title();
    expect(count(title), `title of ${path}: "${title}"`).toBe(1);
  }
});
