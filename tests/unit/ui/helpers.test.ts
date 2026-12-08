import { afterEach, describe, expect, it, vi } from "vitest";
import { createCircleRequest } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { groupExclusions } from "@/components/lib/exclusions";
import { fieldsFromError, validate } from "@/components/lib/forms";
import { joinLink, myCircles, organizerOpen, validationError } from "./fixtures";

describe("groupExclusions", () => {
  it("collapses both directions into one mutual row and keeps one-way rows", () => {
    if (!organizerOpen.ok) throw new Error("fixture");
    const rows = groupExclusions(organizerOpen.data.exclusions);
    expect(rows.map((r) => [r.giverId, r.recipientId, r.mutual])).toEqual([
      ["p1", "p2", true],
      ["p3", "p1", false],
    ]);
  });
});

describe("forms", () => {
  it("names the invalid fields from a contract schema", () => {
    const res = validate(createCircleRequest, { name: " ", displayName: "Аня", wishlist: "" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.fields).toEqual({ name: true, wishlist: true });
  });

  it("highlights fields from a server VALIDATION error", () => {
    if (validationError.ok) throw new Error("fixture");
    expect(fieldsFromError(validationError.error)).toEqual({ wishlist: true, displayName: true });
    expect(fieldsFromError({ code: "INTERNAL" })).toEqual({});
  });
});

describe("api client", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("sends same-origin JSON to the contract path and returns the envelope", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(myCircles), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const res = await api("listCircles");
    expect(res).toEqual(myCircles);
    expect(fetchMock).toHaveBeenCalledWith("/api/circles", expect.objectContaining({ method: "GET", credentials: "same-origin", body: undefined }));
  });

  it("fills path params and serialises the body", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, data: null })));
    vi.stubGlobal("fetch", fetchMock);
    await api("addExclusion", { params: { circleId: "c 1" }, body: { giverId: "a", recipientId: "b", mutual: true } });
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/circles/c%201/exclusions",
      expect.objectContaining({ method: "POST", body: JSON.stringify({ giverId: "a", recipientId: "b", mutual: true }) }),
    );
  });

  it("calls the join-link, remove and restore endpoints of the contract", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true, data: joinLink })));
    vi.stubGlobal("fetch", fetchMock);
    const res = await api("updateJoinLink", { params: { circleId: "c1" }, body: { active: false } });
    expect(res).toEqual({ ok: true, data: joinLink });
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/circles/c1/join-link",
      expect.objectContaining({ method: "PATCH", body: JSON.stringify({ active: false }) }),
    );
    await api("removeParticipant", { params: { circleId: "c1", participantId: "p2" } });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/circles/c1/participants/p2", expect.objectContaining({ method: "DELETE", body: undefined }));
    await api("restoreLink", { params: { circleId: "c1", participantId: "p2" } });
    expect(fetchMock).toHaveBeenLastCalledWith("/api/circles/c1/participants/p2/restore-link", expect.objectContaining({ method: "POST" }));
  });

  it("maps network failures and non-envelope bodies to INTERNAL", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect(await api("me")).toEqual({ ok: false, error: { code: "INTERNAL" } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>502</html>", { status: 502 })));
    expect(await api("me")).toEqual({ ok: false, error: { code: "INTERNAL" } });
  });

  it("passes through typed errors with fields", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(validationError), { status: 400 })));
    expect(await api("updateMe", { body: { locale: "ro" } })).toEqual(validationError);
  });
});
