import { z } from "zod";
import { limits, organizerCredentials, type ApiResult, type ErrorCode } from "@/contracts/santa";
import { loginOrganizer, logoutOrganizer, registerOrganizer } from "./accounts";
import {
  acceptInvitation, createCircle, drawCircle, getOrganizer, getParticipant,
  issueInvitation, listCircles, listParticipantCircles, revokeInvitation, updateExclusions, updateWish,
} from "./circles";
import { ApiError } from "./errors";
import { rateLimit, requireOrigin, tokenPattern } from "./security";

export const privateHeaders = {
  "Cache-Control": "private, no-store, max-age=0",
  "Referrer-Policy": "no-referrer",
};
const httpStatus: Record<ErrorCode, number> = {
  INVALID_INPUT: 400, FORBIDDEN: 403, UNAUTHORIZED: 401, NOT_FOUND: 404, INVALID_TOKEN: 404,
  EXPIRED_TOKEN: 410, TOKEN_USED: 409, RATE_LIMITED: 429, ALREADY_DRAWN: 409,
  PENDING_INVITATIONS: 409, TOO_FEW_PARTICIPANTS: 409, NO_MATCH: 409, INTERNAL_ERROR: 500,
  PARTICIPANT_LIMIT: 409, INVALID_CREDENTIALS: 401, USERNAME_TAKEN: 409, ACCOUNT_ALREADY_PARTICIPATES: 409,
};

async function reply<T>(action: () => Promise<{ data: T; cookie?: string }>) {
  try {
    const { data, cookie } = await action();
    return Response.json({ ok: true, data } satisfies ApiResult<T>, {
      headers: cookie ? { ...privateHeaders, "Set-Cookie": cookie } : privateHeaders,
    });
  } catch (error) {
    const code = error instanceof ApiError ? error.code : "INTERNAL_ERROR";
    if (code === "INTERNAL_ERROR") console.error("SantaCircle API operation failed");
    return Response.json({ ok: false, error: { code } } satisfies ApiResult<T>, {
      status: httpStatus[code], headers: privateHeaders,
    });
  }
}

async function body<T>(request: Request, schema: z.ZodType<T>, maxBodyBytes = 1_200_000) {
  const mime = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (mime !== "application/json" || !request.body) throw new ApiError("INVALID_INPUT");

  let input: unknown;
  try {
    if (Number(request.headers.get("content-length")) > maxBodyBytes) throw new ApiError("INVALID_INPUT");

    const reader = request.body.getReader();
    const decoder = new TextDecoder("utf-8", { fatal: true });
    let size = 0;
    let json = "";
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBodyBytes) throw new ApiError("INVALID_INPUT");
        json += decoder.decode(value, { stream: true });
      }
      input = JSON.parse(json + decoder.decode());
    } catch (error) {
      void reader.cancel().catch(() => {});
      throw error;
    } finally {
      reader.releaseLock();
    }
  } catch {
    throw new ApiError("INVALID_INPUT");
  }
  const parsed = schema.safeParse(input);
  if (!parsed.success) throw new ApiError("INVALID_INPUT");
  return parsed.data;
}

const requiredText = (max: number) => z.string().trim().min(1).max(max).refine((value) => !value.includes("\0"));
const id = z.uuid();
const title = z.strictObject({ title: requiredText(limits.title) });
const name = z.strictObject({ name: requiredText(limits.name) });
const acceptInvite = z.strictObject({ name: requiredText(limits.name), token: z.string() });
const issueInvite = name.partial();
const revoke = z.strictObject({ participantId: id });
const wish = z.strictObject({ wish: z.string().max(limits.wish).refine((value) => !value.includes("\0")) });
const exclusions = z.strictObject({
  exclusions: z.array(z.strictObject({ giverId: id, recipientId: id }))
    .max(limits.participants * (limits.participants - 1)),
});
const empty = z.strictObject({});
const drawInput = z.strictObject({ closePending: z.boolean().optional() });
const credentials = z.strictObject({
  username: z.string().trim().min(organizerCredentials.usernameMin).max(organizerCredentials.usernameMax)
    .regex(/^[a-zA-Z0-9_.-]+$/).toLowerCase(),
  password: z.string().min(organizerCredentials.passwordMin).max(organizerCredentials.passwordMax),
});

export function postOrganizerRegistration(request: Request) {
  return reply(async () => {
    requireOrigin(request);
    await rateLimit(request, "register");
    return registerOrganizer(request, await body(request, credentials, 2_048));
  });
}

export function postOrganizerLogin(request: Request) {
  return reply(async () => {
    requireOrigin(request);
    await rateLimit(request, "login");
    const input = await body(request, credentials, 2_048);
    await rateLimit(request, "login-account", input.username);
    return loginOrganizer(request, input);
  });
}

export function postOrganizerLogout(request: Request) {
  return reply(async () => {
    requireOrigin(request);
    await body(request, empty, 2_048);
    return logoutOrganizer(request);
  });
}

export function readCircles(request: Request) {
  return reply(async () => ({ data: await listCircles(request) }));
}

export function readParticipantCircles(request: Request) {
  return reply(async () => ({ data: await listParticipantCircles(request) }));
}

export function postCircle(request: Request) {
  return reply(async () => {
    requireOrigin(request);
    await rateLimit(request, "create");
    const input = await body(request, title);
    return { data: await createCircle(request, input.title) };
  });
}

export function postAcceptance(request: Request) {
  return reply(async () => {
    requireOrigin(request);
    await rateLimit(request, "accept");
    const input = await body(request, acceptInvite);
    if (!tokenPattern.test(input.token)) throw new ApiError("INVALID_TOKEN");
    return acceptInvitation(request, input.token, input.name);
  });
}

export type CircleContext = { params: Promise<{ circleId: string }> };

function circleRoute<T>(action: (request: Request, circleId: string) => Promise<T>) {
  return (request: Request, context: CircleContext) => reply(async () => {
    if (request.method !== "GET" && request.method !== "HEAD") requireOrigin(request);
    const { circleId } = await context.params;
    if (!id.safeParse(circleId).success) throw new ApiError("NOT_FOUND");
    return { data: await action(request, circleId) };
  });
}

export const readOrganizer = circleRoute(getOrganizer);
export const readParticipant = circleRoute(getParticipant);
export const postInvitation = circleRoute(async (request, circleId) =>
  issueInvitation(request, circleId, (await body(request, issueInvite)).name),
);
export const postRevocation = circleRoute(async (request, circleId) =>
  revokeInvitation(request, circleId, (await body(request, revoke)).participantId),
);
export const patchWish = circleRoute(async (request, circleId) =>
  updateWish(request, circleId, (await body(request, wish)).wish),
);
export const putExclusions = circleRoute(async (request, circleId) =>
  updateExclusions(request, circleId, (await body(request, exclusions)).exclusions),
);
export const postDraw = circleRoute(async (request, circleId) => {
  const { closePending } = await body(request, drawInput, 2_048);
  return drawCircle(request, circleId, closePending);
});
