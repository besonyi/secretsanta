/** Mock API responses for UI tests, typed with the contract's DTOs. Never import from `src/`. */
import type { ApiResponse, InvitePreview, MyCircleSummary, OrganizerView, ParticipantView } from "@/contracts/santa";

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
    circle: { id: "c1", name: "Офис, Новый год 2027", giftBudget: "≈ 300 MDL", state: "OPEN", organizerDisplayName: "Аня", joinedCount: 2, invitedCount: 1 },
    me: { participantId: "p1", displayName: "Аня", wishlist: "Книга или настолка", isOrganizer: true },
    assignment: null,
  },
};

export const participantDrawn: ApiResponse<ParticipantView> = {
  ok: true,
  data: {
    circle: { id: "c2", name: "Familia", giftBudget: null, state: "DRAWN", organizerDisplayName: "Maria", joinedCount: 4, invitedCount: 0 },
    me: { participantId: "p7", displayName: "Ion", wishlist: "Ceai bun", isOrganizer: false },
    assignment: { recipientDisplayName: "Elena", recipientWishlist: "Șosete calde\nO carte de poezie" },
  },
};

export const organizerOpen: ApiResponse<OrganizerView> = {
  ok: true,
  data: {
    circle: { id: "c1", name: "Офис, Новый год 2027", giftBudget: "≈ 300 MDL", state: "OPEN", drawnAt: null },
    participants: [
      { id: "p1", status: "JOINED", isOrganizer: true, displayName: "Аня", inviteLabel: null, pendingInvite: null },
      { id: "p2", status: "JOINED", isOrganizer: false, displayName: "Борис", inviteLabel: "Боря из бухгалтерии", pendingInvite: null },
      {
        id: "p3",
        status: "INVITED",
        isOrganizer: false,
        displayName: null,
        inviteLabel: "Маша с работы",
        pendingInvite: { expiresAt: "2026-12-22T10:00:00.000Z", expired: false },
      },
    ],
    exclusions: [
      { giverId: "p1", recipientId: "p2" },
      { giverId: "p2", recipientId: "p1" },
      { giverId: "p3", recipientId: "p1" },
    ],
    draw: { canDraw: false, blockers: ["NOT_ENOUGH_PARTICIPANTS", "PENDING_INVITES"] },
  },
};

export const invitePreviewReissue: ApiResponse<InvitePreview> = {
  ok: true,
  data: {
    kind: "REISSUE",
    circleName: "Familia",
    organizerDisplayName: "Maria",
    giftBudget: null,
    state: "DRAWN",
    current: { displayName: "Ion", wishlist: "Ceai bun" },
  },
};

export const inviteExpired: ApiResponse<InvitePreview> = { ok: false, error: { code: "INVITE_EXPIRED" } };
export const validationError: ApiResponse<null> = { ok: false, error: { code: "VALIDATION", fields: ["wishlist", "displayName"] } };
