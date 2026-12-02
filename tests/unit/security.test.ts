import { describe, expect, it, vi } from "vitest";
import { universalInviteCircleId, universalInviteToken } from "@/server/security";

describe("universal invitation links", () => {
  it("round-trip the circle id and reject tampering", () => {
    vi.stubEnv("INVITE_SECRET", "test-secret");
    const circleId = "123e4567-e89b-12d3-a456-426614174000";
    const token = universalInviteToken(circleId);

    expect(token).toHaveLength(43);
    expect(universalInviteCircleId(token)).toBe(circleId);
    expect(universalInviteCircleId(`${token.slice(0, -1)}${token.endsWith("a") ? "b" : "a"}`)).toBeNull();
    vi.unstubAllEnvs();
  });
});
