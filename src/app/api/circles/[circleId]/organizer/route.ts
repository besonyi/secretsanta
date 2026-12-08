import { requireAccount } from "@/server/auth";
import { organizerView } from "@/server/circles";
import { route } from "@/server/http";

export const GET = route<{ circleId: string }>(async (ctx, { circleId }) =>
  organizerView((await requireAccount(ctx)).id, circleId),
);
