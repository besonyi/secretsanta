import { describe, expect, it } from "vitest";
import { parseAcceptLanguage, pickLocale, switchLocaleInPath } from "@/i18n/negotiate";

describe("parseAcceptLanguage", () => {
  it("orders by q, then by position", () => {
    expect(parseAcceptLanguage("en;q=0.5, ro-MD, ru;q=0.9, *;q=0.1")).toEqual(["ro-md", "ru", "en"]);
  });
  it("handles empty and junk input", () => {
    expect(parseAcceptLanguage(null)).toEqual([]);
    expect(parseAcceptLanguage(",;q=1, de;q=0")).toEqual([]);
  });
});

describe("pickLocale", () => {
  it("prefers the cookie", () => {
    expect(pickLocale({ cookie: "en", acceptLanguage: "ro" })).toBe("en");
  });
  it("ignores an invalid cookie and uses Accept-Language", () => {
    expect(pickLocale({ cookie: "de", acceptLanguage: "de-DE, ro-RO;q=0.8, en;q=0.5" })).toBe("ro");
  });
  it("maps the legacy Moldovan tag to Romanian", () => {
    expect(pickLocale({ acceptLanguage: "mo" })).toBe("ro");
  });
  it("falls back to ru", () => {
    expect(pickLocale({ acceptLanguage: "fr-FR, de" })).toBe("ru");
    expect(pickLocale({})).toBe("ru");
  });
});

describe("switchLocaleInPath", () => {
  it("swaps the locale segment and keeps the rest", () => {
    expect(switchLocaleInPath("/ru/circles/abc/manage", "ro")).toBe("/ro/circles/abc/manage");
    expect(switchLocaleInPath("/en", "ru")).toBe("/ru");
  });
  it("prefixes when there is no locale segment", () => {
    expect(switchLocaleInPath("/", "en")).toBe("/en");
    expect(switchLocaleInPath("/foo", "en")).toBe("/en/foo");
  });
});
