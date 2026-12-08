/** Mock API responses for UI tests, typed with the contract's DTOs. Never import from `src/`. */
import type {
  ApiResponse,
  InvitePreview,
  IssuedRestoreLink,
  JoinLinkDto,
  MyCircleSummary,
  OrganizerView,
  ParticipantView,
} from "@/contracts/santa";

export const TOKEN = "A".repeat(43);

export const myCircles: ApiResponse<MyCircleSummary[]> = {
  ok: true,
  data: [
    { id: "c1", name: "Офис, Новый год 2027", state: "OPEN", isOrganizer: true, displayName: "Аня" },
    { id: "c2", name: "Familia", state: "DRAWN", isOrganizer: false, displayName: "Ion" },
  ],
};

export const participantOpen: ApiResponse<ParticipantView> = {
  ok: true,
  data: {
    circle: {
      id: "c1",
      name: "Офис, Новый год 2027",
      giftBudget: "≈ 300 MDL",
      state: "OPEN",
      organizerDisplayName: "Аня",
      participantCount: 3,
      drawnAt: null,
    },
    me: { participantId: "p1", displayName: "Аня", wishlist: "Книга или настолка", isOrganizer: true },
    assignment: null,
  },
};

export const participantDrawn: ApiResponse<ParticipantView> = {
  ok: true,
  data: {
    circle: {
      id: "c2",
      name: "Familia",
      giftBudget: null,
      state: "DRAWN",
      organizerDisplayName: "Maria",
      participantCount: 4,
      drawnAt: "2026-12-10T18:00:00.000Z",
    },
    me: { participantId: "p7", displayName: "Ion", wishlist: "Ceai bun", isOrganizer: false },
    assignment: { recipientDisplayName: "Elena", recipientWishlist: "Șosete calde\nO carte de poezie" },
  },
};

export const joinLink: JoinLinkDto = { token: TOKEN, active: true };

export const organizerOpen: ApiResponse<OrganizerView> = {
  ok: true,
  data: {
    circle: { id: "c1", name: "Офис, Новый год 2027", giftBudget: "≈ 300 MDL", state: "OPEN", drawnAt: null },
    joinLink,
    participants: [
      { id: "p1", isOrganizer: true, displayName: "Аня", joinedAt: "2026-12-01T10:00:00.000Z", pendingRestore: null },
      { id: "p2", isOrganizer: false, displayName: "Борис", joinedAt: "2026-12-02T09:30:00.000Z", pendingRestore: null },
      {
        id: "p3",
        isOrganizer: false,
        displayName: "Маша",
        joinedAt: "2026-12-03T20:15:00.000Z",
        pendingRestore: { expiresAt: "2026-12-22T10:00:00.000Z", expired: false },
      },
    ],
    exclusions: [
      { giverId: "p1", recipientId: "p2" },
      { giverId: "p2", recipientId: "p1" },
      { giverId: "p3", recipientId: "p1" },
    ],
    draw: { canDraw: true, blockers: [] },
  },
};

export const organizerTooFew: ApiResponse<OrganizerView> = {
  ok: true,
  data: {
    circle: { id: "c3", name: "Двое", giftBudget: null, state: "OPEN", drawnAt: null },
    joinLink: { token: TOKEN, active: false },
    participants: [{ id: "p1", isOrganizer: true, displayName: "Аня", joinedAt: "2026-12-01T10:00:00.000Z", pendingRestore: null }],
    exclusions: [],
    draw: { canDraw: false, blockers: ["NOT_ENOUGH_PARTICIPANTS"] },
  },
};

export const restoreLink: ApiResponse<IssuedRestoreLink> = {
  ok: true,
  data: { participantId: "p2", token: "B".repeat(43), expiresAt: "2026-12-22T10:00:00.000Z" },
};

export const invitePreviewJoin: ApiResponse<InvitePreview> = {
  ok: true,
  data: {
    kind: "JOIN",
    circleName: "Офис, Новый год 2027",
    organizerDisplayName: "Аня",
    giftBudget: "≈ 300 MDL",
    state: "OPEN",
    participantCount: 3,
    joiningPaused: false,
    current: null,
  },
};

export const invitePreviewRestore: ApiResponse<InvitePreview> = {
  ok: true,
  data: {
    kind: "RESTORE",
    circleName: "Familia",
    organizerDisplayName: "Maria",
    giftBudget: null,
    state: "DRAWN",
    participantCount: 4,
    joiningPaused: false,
    current: { displayName: "Ion", wishlist: "Ceai bun" },
  },
};

export const joiningPaused: ApiResponse<InvitePreview> = { ok: false, error: { code: "JOINING_PAUSED" } };
export const inviteExpired: ApiResponse<InvitePreview> = { ok: false, error: { code: "INVITE_EXPIRED" } };
export const validationError: ApiResponse<null> = { ok: false, error: { code: "VALIDATION", fields: ["wishlist", "displayName"] } };
