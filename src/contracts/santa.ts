export const locales = ["ru", "ro", "en"] as const;
export type Locale = (typeof locales)[number];
export const defaultLocale: Locale = "ru";

export const limits = { title: 100, name: 80, wish: 1000, participants: 100 } as const;
export const organizerCredentials = { usernameMin: 3, usernameMax: 32, passwordMin: 12, passwordMax: 128 } as const;
export type CircleStatus = "OPEN" | "DRAWN";
export type InvitationStatus = "PENDING" | "ACCEPTED" | "REVOKED";
export type Role = "organizer" | "participant";

export type Circle = { id: string; title: string; status: CircleStatus };
export type OrganizerCredentials = { username: string; password: string };
export type OrganizerCircles = { username: string; circles: Circle[] };
export type Participant = { id: string; name: string; invitationStatus: InvitationStatus };
export type Exclusion = { giverId: string; recipientId: string };
export type OrganizerView = { circle: Circle; participants: Participant[]; exclusions: Exclusion[] };
export type ParticipantView = {
  circle: Circle;
  name: string;
  wish: string;
  recipient: { name: string; wish: string } | null;
};

export const errorCodes = [
  "INVALID_INPUT", "FORBIDDEN", "UNAUTHORIZED", "NOT_FOUND", "INVALID_TOKEN",
  "EXPIRED_TOKEN", "TOKEN_USED", "RATE_LIMITED", "ALREADY_DRAWN",
  "PENDING_INVITATIONS", "TOO_FEW_PARTICIPANTS", "NO_MATCH", "INTERNAL_ERROR",
  "PARTICIPANT_LIMIT",
  "INVALID_CREDENTIALS", "USERNAME_TAKEN", "ACCOUNT_ALREADY_PARTICIPATES",
] as const;
export type ErrorCode = (typeof errorCodes)[number];
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: { code: ErrorCode } };

export type Operations = {
  registerOrganizer: { input: OrganizerCredentials; output: null };
  loginOrganizer: { input: OrganizerCredentials; output: null };
  logoutOrganizer: { input: Record<string, never>; output: null };
  listCircles: { input: undefined; output: OrganizerCircles };
  listParticipantCircles: { input: undefined; output: OrganizerCircles };
  createCircle: { input: { title: string }; output: { circleId: string } };
  acceptInvitation: { input: { token: string; name: string }; output: { circleId: string } };
  organizer: { input: undefined; output: OrganizerView };
  participant: { input: undefined; output: ParticipantView };
  issueInvitation: { input: { name?: string }; output: { token: string } };
  revokeInvitation: { input: { participantId: string }; output: null };
  updateWish: { input: { wish: string }; output: null };
  updateExclusions: { input: { exclusions: Exclusion[] }; output: null };
  draw: { input: { closePending?: boolean }; output: null };
};

const circlePath = (circleId: string) => `/api/circles/${encodeURIComponent(circleId)}`;

export const endpoints = {
  registerOrganizer: { method: "POST", path: () => "/api/organizer/register" },
  loginOrganizer: { method: "POST", path: () => "/api/organizer/login" },
  logoutOrganizer: { method: "POST", path: () => "/api/organizer/logout" },
  listCircles: { method: "GET", path: () => "/api/circles" },
  listParticipantCircles: { method: "GET", path: () => "/api/participant/circles" },
  createCircle: { method: "POST", path: () => "/api/circles" },
  acceptInvitation: { method: "POST", path: () => "/api/invitations/accept" },
  organizer: { method: "GET", path: (id: string) => `${circlePath(id)}/organizer` },
  participant: { method: "GET", path: (id: string) => `${circlePath(id)}/participant` },
  issueInvitation: { method: "POST", path: (id: string) => `${circlePath(id)}/invitations` },
  revokeInvitation: { method: "POST", path: (id: string) => `${circlePath(id)}/invitations/revoke` },
  updateWish: { method: "PATCH", path: (id: string) => `${circlePath(id)}/wish` },
  updateExclusions: { method: "PUT", path: (id: string) => `${circlePath(id)}/exclusions` },
  draw: { method: "POST", path: (id: string) => `${circlePath(id)}/draw` },
} as const;

export type DrawResult =
  | { ok: true; assignments: Exclusion[] }
  | { ok: false; code: "NO_MATCH" | "TOO_FEW_PARTICIPANTS" };

// nextInt returns a uniformly sampled integer from 0 through upperBound - 1.
export type Draw = (ids: readonly string[], exclusions: readonly Exclusion[], nextInt: (upperBound: number) => number) => DrawResult;

// UI routes under /[locale]: /, /invite#<token>, /organizer, /organizer/<circleId>, /participant/<circleId>.
