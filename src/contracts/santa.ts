/**
 * SantaCircle shared contract — owned by the coordinator.
 *
 * Terms follow GLOSSARY.md. Server, UI and draw code import from here; change this file only
 * through the coordinator. Every API response is an `ApiResponse<T>`; every error carries an
 * `ErrorCode` that the UI translates from its dictionaries.
 */
import { z } from "zod";

// ---------------------------------------------------------------------------
// Locales
// ---------------------------------------------------------------------------

export const LOCALES = ["ru", "ro", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "ru";
export const isLocale = (v: unknown): v is Locale =>
  typeof v === "string" && (LOCALES as readonly string[]).includes(v);

/** Cookie holding the preferred locale (mirrors the account's locale once signed in). */
export const LOCALE_COOKIE = "santa_locale";

// ---------------------------------------------------------------------------
// Domain constants
// ---------------------------------------------------------------------------

export const CIRCLE_STATES = ["OPEN", "DRAWN"] as const;
export type CircleState = (typeof CIRCLE_STATES)[number];

export const MIN_JOINED_TO_DRAW = 3;
/** Restore links expire; the circle's join link doesn't (it works while OPEN and active). */
export const RESTORE_TTL_DAYS = 14;
export const SESSION_TTL_DAYS = 90;
/** Secret tokens (session, join link, restore link): bytes from a CSPRNG, sent base64url-encoded. */
export const TOKEN_BYTES = 32;

/**
 * Join and restore links carry the token in the URL fragment so it never reaches server or
 * platform logs:   `${APP_ORIGIN}/${locale}/invite#${token}`
 * The invite page reads `location.hash`, sends the token in a POST body, then clears the hash.
 * One page serves both kinds; the preview says which.
 */
export const invitePath = (locale: Locale) => `/${locale}/invite`;

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export const ERROR_CODES = [
  "VALIDATION", // 400 — body failed schema; `fields` lists offending field names
  "UNAUTHENTICATED", // 401 — no valid session
  "INVALID_CREDENTIALS", // 401 — wrong nickname or password (never say which)
  "CSRF", // 403 — missing/foreign Origin on a mutating request
  "FORBIDDEN", // 403 — member of the circle but lacks the organizer role
  "NOT_FOUND", // 404 — no such circle/participant, or caller is not a member (do not leak existence)
  "NICKNAME_TAKEN", // 409
  "CIRCLE_DRAWN", // 409 — operation is closed once the circle is DRAWN
  "CANNOT_TARGET_SELF", // 409 — organizer tried to remove or restore their own place
  "ALREADY_IN_CIRCLE", // 409 — accepting account already holds a participant in that circle
  "INVITE_INVALID", // 404 — unknown or replaced join link; unknown or superseded restore link
  "INVITE_EXPIRED", // 410 — restore link past RESTORE_TTL_DAYS
  "INVITE_USED", // 410 — restore link already accepted
  "JOINING_PAUSED", // 409 — the organizer paused the join link
  "EXCLUSION_SELF", // 400 — giver and recipient are the same participant
  "NOT_ENOUGH_PARTICIPANTS", // 409 — fewer than MIN_JOINED_TO_DRAW joined
  "DRAW_IMPOSSIBLE", // 409 — exclusions leave no valid assignment; nothing was written
  "RATE_LIMITED", // 429
  "INTERNAL", // 500
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const ERROR_STATUS: Record<ErrorCode, number> = {
  VALIDATION: 400,
  UNAUTHENTICATED: 401,
  INVALID_CREDENTIALS: 401,
  CSRF: 403,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  NICKNAME_TAKEN: 409,
  CIRCLE_DRAWN: 409,
  CANNOT_TARGET_SELF: 409,
  ALREADY_IN_CIRCLE: 409,
  INVITE_INVALID: 404,
  INVITE_EXPIRED: 410,
  INVITE_USED: 410,
  JOINING_PAUSED: 409,
  EXCLUSION_SELF: 400,
  NOT_ENOUGH_PARTICIPANTS: 409,
  DRAW_IMPOSSIBLE: 409,
  RATE_LIMITED: 429,
  INTERNAL: 500,
};

export type ApiError = { code: ErrorCode; fields?: string[] };
export type ApiResponse<T> = { ok: true; data: T } | { ok: false; error: ApiError };

// ---------------------------------------------------------------------------
// Request schemas (shared by server validation and client forms)
// ---------------------------------------------------------------------------

/** 3–24 chars: Latin, Cyrillic (incl. Romanian letters), digits, `_ . -`. Unique case-insensitively. */
export const NICKNAME_RE = /^[\p{Script=Latin}\p{Script=Cyrillic}0-9_.-]{3,24}$/u;
export const nicknameSchema = z.string().trim().regex(NICKNAME_RE);
export const passwordSchema = z.string().min(8).max(128);
export const displayNameSchema = z.string().trim().min(1).max(40);
export const wishlistSchema = z.string().trim().min(1).max(2000);
export const circleNameSchema = z.string().trim().min(1).max(80);
export const giftBudgetSchema = z.string().trim().max(80); // "" clears it
export const tokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/); // 32 bytes base64url
export const idSchema = z.string().min(1).max(64);

export const signUpRequest = z.object({
  nickname: nicknameSchema,
  password: passwordSchema,
  locale: z.enum(LOCALES),
});
export const signInRequest = z.object({ nickname: z.string().trim().min(1).max(24), password: z.string().min(1).max(128) });
export const updateMeRequest = z.object({ locale: z.enum(LOCALES) });

export const createCircleRequest = z.object({
  name: circleNameSchema,
  giftBudget: giftBudgetSchema.optional(),
  displayName: displayNameSchema, // organizer's own display name in this circle
  wishlist: wishlistSchema, // organizer's own wishlist
});
export const updateCircleRequest = z
  .object({ name: circleNameSchema.optional(), giftBudget: giftBudgetSchema.optional() })
  .refine((v) => v.name !== undefined || v.giftBudget !== undefined);
export const updateMyParticipantRequest = z
  .object({ displayName: displayNameSchema.optional(), wishlist: wishlistSchema.optional() })
  .refine((v) => v.displayName !== undefined || v.wishlist !== undefined);

/** Organizer: pause/resume the join link and/or replace it with a new token. */
export const updateJoinLinkRequest = z
  .object({ active: z.boolean().optional(), replace: z.literal(true).optional() })
  .refine((v) => v.active !== undefined || v.replace !== undefined);

/** `mutual: true` (UI default) writes/removes both directions in one operation. */
export const exclusionRequest = z.object({ giverId: idSchema, recipientId: idSchema, mutual: z.boolean() });

export const invitePreviewRequest = z.object({ token: tokenSchema });
export const acceptInviteRequest = z.object({
  token: tokenSchema,
  displayName: displayNameSchema,
  wishlist: wishlistSchema,
});

export type SignUpRequest = z.infer<typeof signUpRequest>;
export type SignInRequest = z.infer<typeof signInRequest>;
export type UpdateMeRequest = z.infer<typeof updateMeRequest>;
export type CreateCircleRequest = z.infer<typeof createCircleRequest>;
export type UpdateCircleRequest = z.infer<typeof updateCircleRequest>;
export type UpdateMyParticipantRequest = z.infer<typeof updateMyParticipantRequest>;
export type UpdateJoinLinkRequest = z.infer<typeof updateJoinLinkRequest>;
export type ExclusionRequest = z.infer<typeof exclusionRequest>;
export type InvitePreviewRequest = z.infer<typeof invitePreviewRequest>;
export type AcceptInviteRequest = z.infer<typeof acceptInviteRequest>;

// ---------------------------------------------------------------------------
// Response DTOs
// ---------------------------------------------------------------------------

export type AccountDto = { id: string; nickname: string; locale: Locale };

export type MyCircleSummary = {
  id: string;
  name: string;
  state: CircleState;
  isOrganizer: boolean;
  displayName: string; // my display name in that circle
};

/** What a joined participant sees. Never contains anyone's assignment but their own. */
export type ParticipantView = {
  circle: {
    id: string;
    name: string;
    giftBudget: string | null;
    state: CircleState;
    organizerDisplayName: string;
    participantCount: number;
    drawnAt: string | null;
  };
  me: { participantId: string; displayName: string; wishlist: string; isOrganizer: boolean };
  /** null while OPEN. */
  assignment: { recipientDisplayName: string; recipientWishlist: string } | null;
};

export type OrganizerParticipant = {
  id: string;
  isOrganizer: boolean;
  displayName: string;
  joinedAt: string;
  /** Latest unused, unrevoked restore link for this place, if any. */
  pendingRestore: { expiresAt: string; expired: boolean } | null;
};

/** The circle's shared join link. `token` is always present (the organizer can share it again). */
export type JoinLinkDto = { token: string; active: boolean };

/** What the organizer sees. Never contains assignments or wishlists. */
export type OrganizerView = {
  circle: { id: string; name: string; giftBudget: string | null; state: CircleState; drawnAt: string | null };
  joinLink: JoinLinkDto;
  participants: OrganizerParticipant[];
  exclusions: { giverId: string; recipientId: string }[];
  draw: { canDraw: boolean; blockers: Extract<ErrorCode, "NOT_ENOUGH_PARTICIPANTS" | "CIRCLE_DRAWN">[] };
};

/** Returned once, when a restore link is made. The server stores only the token's hash. */
export type IssuedRestoreLink = { participantId: string; token: string; expiresAt: string };

export type InvitePreview = {
  /** JOIN: the circle's join link. RESTORE: take over one participant's place (their wishlist and assignment move with it). */
  kind: "JOIN" | "RESTORE";
  circleName: string;
  organizerDisplayName: string;
  giftBudget: string | null;
  state: CircleState;
  participantCount: number;
  /** True only for kind JOIN when the organizer paused the join link; always false for RESTORE. */
  joiningPaused: boolean;
  /** RESTORE only: the place's current display name and wishlist, to prefill the form. */
  current: { displayName: string; wishlist: string } | null;
};

export type DrawOutcome = { alreadyDrawn: boolean };

export type HealthDto = { status: "ok" };

// ---------------------------------------------------------------------------
// HTTP API — JSON bodies, `ApiResponse<T>` envelopes, session in an HttpOnly cookie.
// Every mutating request must carry an Origin header matching APP_ORIGIN.
// ---------------------------------------------------------------------------

export const API = {
  signUp: { method: "POST", path: "/api/auth/signup" }, // SignUpRequest → AccountDto (sets session)
  signIn: { method: "POST", path: "/api/auth/signin" }, // SignInRequest → AccountDto (sets session)
  signOut: { method: "POST", path: "/api/auth/signout" }, // → null (revokes session)
  me: { method: "GET", path: "/api/me" }, // → AccountDto | null
  updateMe: { method: "PATCH", path: "/api/me" }, // UpdateMeRequest → AccountDto

  listCircles: { method: "GET", path: "/api/circles" }, // → MyCircleSummary[]
  createCircle: { method: "POST", path: "/api/circles" }, // CreateCircleRequest → { circleId }
  updateCircle: { method: "PATCH", path: "/api/circles/:circleId" }, // organizer, OPEN; UpdateCircleRequest → null
  deleteCircle: { method: "DELETE", path: "/api/circles/:circleId" }, // organizer, any state → null

  participantView: { method: "GET", path: "/api/circles/:circleId/participant" }, // → ParticipantView
  updateMyParticipant: { method: "PATCH", path: "/api/circles/:circleId/me" }, // displayName OPEN only; wishlist any state → null
  organizerView: { method: "GET", path: "/api/circles/:circleId/organizer" }, // organizer → OrganizerView

  updateJoinLink: { method: "PATCH", path: "/api/circles/:circleId/join-link" }, // organizer, OPEN; UpdateJoinLinkRequest → JoinLinkDto
  removeParticipant: { method: "DELETE", path: "/api/circles/:circleId/participants/:participantId" }, // organizer, OPEN, not self → null (exclusions go too)
  restoreLink: { method: "POST", path: "/api/circles/:circleId/participants/:participantId/restore-link" }, // organizer, any state, not self → IssuedRestoreLink

  addExclusion: { method: "POST", path: "/api/circles/:circleId/exclusions" }, // organizer, OPEN; ExclusionRequest → null (idempotent)
  removeExclusion: { method: "DELETE", path: "/api/circles/:circleId/exclusions" }, // organizer, OPEN; ExclusionRequest → null (idempotent)
  draw: { method: "POST", path: "/api/circles/:circleId/draw" }, // organizer → DrawOutcome

  invitePreview: { method: "POST", path: "/api/invites/preview" }, // InvitePreviewRequest → InvitePreview; join or restore token; no auth, changes nothing
  acceptInvite: { method: "POST", path: "/api/invites/accept" }, // signed in; join (OPEN, active) or restore; AcceptInviteRequest → { circleId }

  health: { method: "GET", path: "/api/health" }, // → HealthDto
} as const;

export const apiPath = (path: string, params: Record<string, string> = {}) =>
  path.replace(/:(\w+)/g, (_, k: string) => encodeURIComponent(params[k] ?? ""));

// ---------------------------------------------------------------------------
// Draw domain (pure; src/domain/draw)
// ---------------------------------------------------------------------------

export type Exclusion = { giverId: string; recipientId: string };
export type Assignment = { giverId: string; recipientId: string };

/** Uniform integer in [0, maxExclusive). Production: crypto.randomInt; tests: seeded. */
export type RandomSource = { nextInt(maxExclusive: number): number };

export type DrawError = "TOO_FEW_PARTICIPANTS" | "NO_VALID_ASSIGNMENT" | "INVALID_INPUT";
export type DrawResult = { ok: true; assignments: Assignment[] } | { ok: false; error: DrawError };

/**
 * Signature implemented by `findAssignments` in src/domain/draw.
 * Input: distinct participant IDs (≥ 2 for the pure function; the server enforces MIN_JOINED_TO_DRAW),
 * directed exclusions between those IDs. Output: a perfect matching — everyone gives exactly once
 * and receives exactly once, nobody gives to themselves, no exclusion is violated — or an error.
 */
export type FindAssignments = (participantIds: readonly string[], exclusions: readonly Exclusion[], random: RandomSource) => DrawResult;
