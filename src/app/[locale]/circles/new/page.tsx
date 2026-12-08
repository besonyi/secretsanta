import { CreateCircleScreen } from "@/components/screens/create-circle";
import { titleFrom } from "@/i18n/server";

export const generateMetadata = titleFrom((t) => t.createCircle.title);

export default function NewCirclePage() {
  return <CreateCircleScreen />;
}
