"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { AccountDto } from "@/contracts/santa";
import { paths, safeNext } from "@/components/lib/links";
import { useI18n } from "@/components/providers/i18n";
import { useSession } from "@/components/providers/session";
import { Loading } from "@/components/ui/status";
import { switchLocaleInPath } from "@/i18n/negotiate";
import { AuthForm, type AuthMode } from "./auth-form";

/** `/{locale}/signin` and `/{locale}/signup`. Must be rendered inside <Suspense> (reads search params). */
export function AuthScreen({ mode }: { mode: AuthMode }) {
  const { locale, t, fmt } = useI18n();
  const session = useSession();
  const router = useRouter();
  const rawNext = useSearchParams().get("next");
  const next = safeNext(rawNext, paths.home(locale));
  const nextParam = rawNext && next !== paths.home(locale) ? next : undefined;

  function done(account: AccountDto) {
    session.signedIn(account);
    // The account's saved language wins after sign-in.
    router.replace(switchLocaleInPath(next, account.locale));
  }

  if (session.status === "loading") {
    return (
      <div className="page">
        <Loading />
      </div>
    );
  }

  if (session.status === "signedIn") {
    return (
      <div className="page">
        <h1 className="page-title">{mode === "signUp" ? t.auth.signUpTitle : t.auth.signInTitle}</h1>
        <p className="lead mt-3">{fmt(t.auth.alreadySignedIn, { nickname: session.account.nickname })}</p>
        <Link href={next} className="btn btn-primary mt-5">
          {t.auth.continue}
        </Link>
      </div>
    );
  }

  return (
    <div className="page">
      <div className="max-w-md">
        <AuthForm mode={mode} onSuccess={done} />
        <p className="mt-6 border-t border-line pt-4">
          {mode === "signUp" ? t.auth.haveAccount : t.auth.noAccount}{" "}
          <Link className="link link-action font-semibold" href={mode === "signUp" ? paths.signIn(locale, nextParam) : paths.signUp(locale, nextParam)}>
            {mode === "signUp" ? t.auth.toSignIn : t.auth.toSignUp}
          </Link>
        </p>
      </div>
    </div>
  );
}
