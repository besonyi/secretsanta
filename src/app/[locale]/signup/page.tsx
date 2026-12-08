import { Suspense } from "react";
import { AuthScreen } from "@/components/screens/auth-screen";
import { PageLoading } from "@/components/ui/page-loading";
import { titleFrom } from "@/i18n/server";

export const generateMetadata = titleFrom((t) => t.auth.signUpTitle);

export default function SignUpPage() {
  // AuthScreen reads `?next=`, which is only known at request time.
  return (
    <Suspense fallback={<PageLoading />}>
      <AuthScreen mode="signUp" />
    </Suspense>
  );
}
