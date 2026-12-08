import { InviteScreen } from "@/components/screens/invite";
import { titleFrom } from "@/i18n/server";

export const generateMetadata = titleFrom((t) => t.invite.title);

/** The token is in the URL fragment; InviteScreen reads it in the browser and clears it. */
export default function InvitePage() {
  return <InviteScreen />;
}
