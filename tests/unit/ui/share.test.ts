import { describe, expect, it, vi } from "vitest";
import { copyText, shareOrCopy, type ShareNavigator } from "@/components/lib/share";

const data = { title: "Secret Santa", text: "Join us", url: "https://santa.example/ru/invite#tok" };

function nav(over: Partial<ShareNavigator> = {}) {
  const writeText = vi.fn(async () => {});
  return { nav: { clipboard: { writeText }, ...over } as ShareNavigator, writeText };
}

describe("shareOrCopy", () => {
  it("uses the system share sheet when available", async () => {
    const share = vi.fn(async () => {});
    const { nav: n, writeText } = nav({ share });
    expect(await shareOrCopy(data, n)).toBe("shared");
    expect(share).toHaveBeenCalledWith(data);
    expect(writeText).not.toHaveBeenCalled();
  });

  it("does nothing more when the visitor dismisses the sheet", async () => {
    const share = vi.fn(async () => Promise.reject(new DOMException("cancelled", "AbortError")));
    const { nav: n, writeText } = nav({ share });
    expect(await shareOrCopy(data, n)).toBe("cancelled");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("falls back to copying the URL when sharing fails", async () => {
    const share = vi.fn(async () => Promise.reject(new DOMException("denied", "NotAllowedError")));
    const { nav: n, writeText } = nav({ share });
    expect(await shareOrCopy(data, n)).toBe("copied");
    expect(writeText).toHaveBeenCalledWith(data.url);
  });

  it("copies when there is no share API or it can't share this", async () => {
    const { nav: n1, writeText: w1 } = nav();
    expect(await shareOrCopy(data, n1)).toBe("copied");
    expect(w1).toHaveBeenCalledWith(data.url);
    const share = vi.fn(async () => {});
    const { nav: n2 } = nav({ share, canShare: () => false });
    expect(await shareOrCopy(data, n2)).toBe("copied");
    expect(share).not.toHaveBeenCalled();
  });

  it("reports failure when the clipboard is unavailable too", async () => {
    expect(await shareOrCopy(data, {})).toBe("failed");
    const writeText = vi.fn(async () => Promise.reject(new Error("blocked")));
    expect(await copyText("x", { clipboard: { writeText } })).toBe(false);
  });
});
