import { describe, expect, it } from "vitest";
import { buildInviteLink, paths, safeNext } from "@/components/lib/links";

const FALLBACK = "/ru";

describe("safeNext", () => {
  it.each(["/ru/circles/abc", "/en/circles/abc/manage?tab=1", "/ro"])("keeps same-site path %s", (p) => {
    expect(safeNext(p, FALLBACK)).toBe(p);
  });

  it.each([
    null,
    "",
    "https://evil.example/ru",
    "//evil.example/ru",
    "/\\evil.example",
    "\\\\evil.example",
    "javascript:alert(1)",
    "ru/circles",
    "/ru/circles\n/x",
    "/%0d%0aLocation:x".replace("%0d%0a", "\r\n"),
    "/api/circles",
    "/ru/invite",
    "/ru/invite#abc",
    "/" + "a".repeat(600),
  ])("rejects %j", (p) => {
    expect(safeNext(p, FALLBACK)).toBe(FALLBACK);
  });

  it("drops fragments", () => {
    expect(safeNext("/ru/circles/abc#secret", FALLBACK)).toBe("/ru/circles/abc");
  });

  it("normalises dot segments without leaving the site", () => {
    expect(safeNext("/ru/../en/circles", FALLBACK)).toBe("/en/circles");
  });
});

describe("buildInviteLink", () => {
  it("puts the token in the fragment only", () => {
    const token = "A".repeat(43);
    const link = buildInviteLink("https://santa.example", "ro", token);
    expect(link).toBe(`https://santa.example/ro/invite#${token}`);
    const url = new URL(link);
    expect(url.search).toBe("");
    expect(url.pathname).not.toContain(token);
  });
});

describe("paths", () => {
  it("encodes ids and the next parameter", () => {
    expect(paths.circle("en", "a/b")).toBe("/en/circles/a%2Fb");
    expect(paths.signIn("ru", "/ru/circles/x?y=1")).toBe("/ru/signin?next=%2Fru%2Fcircles%2Fx%3Fy%3D1");
    expect(paths.signIn("ru")).toBe("/ru/signin");
    expect(paths.manageShare("ro", "c1")).toBe("/ro/circles/c1/manage#join-link");
  });
});
