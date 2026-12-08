import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionCookie, sessionCookieName } from "@/server/http";

afterEach(() => vi.unstubAllEnvs());

describe("session cookie", () => {
  it("is Secure with the __Host- prefix in production over https", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_ORIGIN", "https://santa.example.com");
    expect(sessionCookieName()).toBe("__Host-santa_session");
    expect(sessionCookie("t")).toContain("; Secure");
  });

  it("drops Secure in production over plain http (homelab .lab address)", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("APP_ORIGIN", "http://secretsanta.lab");
    expect(sessionCookieName()).toBe("santa_session");
    expect(sessionCookie("t")).not.toContain("Secure");
    expect(sessionCookie("t")).toContain("HttpOnly");
  });

  it("is plain in development", () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(sessionCookieName()).toBe("santa_session");
    expect(sessionCookie("t")).not.toContain("Secure");
  });
});
