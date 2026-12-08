/** What happened when the visitor asked to share a link. */
export type ShareOutcome = "shared" | "copied" | "cancelled" | "failed";

export type ShareData = { title: string; text: string; url: string };

/** The slice of `navigator` used here; injectable for tests. */
export type ShareNavigator = {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data: ShareData) => boolean;
  clipboard?: { writeText: (text: string) => Promise<void> };
};

const isAbort = (err: unknown) => typeof err === "object" && err !== null && (err as { name?: unknown }).name === "AbortError";

/** Copies text to the clipboard. Resolves to whether it worked. */
export async function copyText(text: string, nav: ShareNavigator = navigator): Promise<boolean> {
  try {
    if (!nav.clipboard) return false;
    await nav.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Opens the system share sheet (Web Share API). Falls back to copying the URL when the API is
 * missing or fails, but not when the visitor dismissed the sheet (`AbortError`).
 */
export async function shareOrCopy(data: ShareData, nav: ShareNavigator = navigator): Promise<ShareOutcome> {
  if (typeof nav.share === "function" && (typeof nav.canShare !== "function" || nav.canShare(data))) {
    try {
      await nav.share(data);
      return "shared";
    } catch (err) {
      if (isAbort(err)) return "cancelled";
    }
  }
  return (await copyText(data.url, nav)) ? "copied" : "failed";
}
