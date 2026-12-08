"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { acceptInviteRequest, tokenSchema, type AccountDto, type ApiError, type ErrorCode, type InvitePreview } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { fieldsFromError, validate, type FieldErrors } from "@/components/lib/forms";
import { paths } from "@/components/lib/links";
import { useI18n } from "@/components/providers/i18n";
import { useSession } from "@/components/providers/session";
import { TextArea, TextField } from "@/components/ui/field";
import { ErrorPanel, LiveStatus, Loading, StateBadge } from "@/components/ui/status";
import { switchLocaleInPath } from "@/i18n/negotiate";
import { AuthForm, type AuthMode } from "./auth-form";

const TOKEN_KEY = "santa_invite_token";
const TERMINAL: readonly ErrorCode[] = ["INVITE_INVALID", "INVITE_EXPIRED", "INVITE_USED"];

/*
 * The invite token arrives in the URL fragment, which browsers never send to the server.
 * It is kept in sessionStorage (so it survives sign-in, sign-up and a language switch on this
 * page) and removed from the address bar straight away.
 */
const readToken = (): string | null => window.location.hash.slice(1) || sessionStorage.getItem(TOKEN_KEY);
const readTokenOnServer = (): undefined => undefined;
function subscribeToHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}
const forgetToken = () => sessionStorage.removeItem(TOKEN_KEY);

function useInviteToken(): string | null | undefined {
  const token = useSyncExternalStore(subscribeToHash, readToken, readTokenOnServer);
  useEffect(() => {
    const fromHash = window.location.hash.slice(1);
    if (!fromHash) return;
    sessionStorage.setItem(TOKEN_KEY, fromHash);
    window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}`);
  }, [token]);
  return token;
}

type PreviewState = { status: "loading" } | { status: "ready"; preview: InvitePreview } | { status: "error"; error: ApiError };

function usePreview(token: string | null) {
  const [state, setState] = useState<PreviewState>({ status: "loading" });
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    api("invitePreview", { body: { token } }).then((res) => {
      if (cancelled) return;
      setState(res.ok ? { status: "ready", preview: res.data } : { status: "error", error: res.error });
    });
    return () => {
      cancelled = true;
    };
  }, [token, version]);
  return { state, reload: () => setVersion((v) => v + 1) };
}

function PreviewCard({ preview }: { preview: InvitePreview }) {
  const { t, fmt } = useI18n();
  const reissue = preview.kind === "REISSUE";
  return (
    <div className="tag mt-2">
      <h1 className="page-title break-words">
        {fmt(reissue ? t.invite.reissueTitle : t.invite.joinTitle, { name: preview.circleName })}
      </h1>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="muted">{t.invite.organizer}</dt>
        <dd className="font-semibold">{preview.organizerDisplayName}</dd>
        <dt className="muted">{t.invite.budget}</dt>
        <dd className="font-semibold">{preview.giftBudget ?? <span className="muted font-normal">{t.invite.noBudget}</span>}</dd>
      </dl>
      <div className="mt-3">
        <StateBadge state={preview.state} />
      </div>
      {reissue && preview.current ? (
        <p className="notice notice-warn mt-4">{fmt(t.invite.reissueText, { name: preview.current.displayName })}</p>
      ) : null}
      {preview.state === "DRAWN" && !reissue ? <p className="muted mt-3">{t.invite.drawnNote}</p> : null}
    </div>
  );
}

function AcceptForm({
  token,
  preview,
  account,
  onTerminal,
}: {
  token: string;
  preview: InvitePreview;
  account: AccountDto;
  onTerminal: (error: ApiError) => void;
}) {
  const { locale, t, errorText } = useI18n();
  const router = useRouter();
  const [displayName, setDisplayName] = useState(preview.current?.displayName ?? account.nickname);
  const [wishlist, setWishlist] = useState(preview.current?.wishlist ?? "");
  const [fields, setFields] = useState<FieldErrors>({});
  const [error, setError] = useState<ErrorCode | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const reissue = preview.kind === "REISSUE";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const checked = validate(acceptInviteRequest, { token, displayName, wishlist });
    if (!checked.ok) {
      setFields(checked.fields);
      setError(checked.fields.token ? "INVITE_INVALID" : "VALIDATION");
      return;
    }
    setFields({});
    setSubmitting(true);
    const res = await api("acceptInvite", { body: checked.data });
    if (res.ok) {
      forgetToken();
      router.push(paths.circle(locale, res.data.circleId));
      return;
    }
    setSubmitting(false);
    if (TERMINAL.includes(res.error.code)) {
      onTerminal(res.error);
      return;
    }
    setFields(fieldsFromError(res.error));
    setError(res.error.code);
  }

  return (
    <form onSubmit={submit} noValidate className="section">
      <h2 className="section-title">{t.invite.formTitle}</h2>
      <TextField
        label={t.invite.displayName}
        hint={t.invite.displayNameHint}
        required
        maxLength={40}
        value={displayName}
        onChange={(e) => setDisplayName(e.target.value)}
        error={fields.displayName ? t.fields.displayName : null}
      />
      <TextArea
        label={t.invite.wishlist}
        hint={t.invite.wishlistHint}
        required
        maxLength={2000}
        rows={5}
        value={wishlist}
        onChange={(e) => setWishlist(e.target.value)}
        error={fields.wishlist ? t.fields.wishlist : null}
      />
      <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={submitting}>
        {submitting ? t.invite.submitting : reissue ? t.invite.submitReissue : t.invite.submit}
      </button>
      <LiveStatus tone="error">
        {error ? (
          <>
            {errorText(error)}
            {error === "ALREADY_IN_CIRCLE" ? (
              <>
                {" "}
                <Link href={paths.home(locale)} className="link font-semibold">
                  {t.invite.goCircles}
                </Link>
              </>
            ) : null}
          </>
        ) : null}
      </LiveStatus>
    </form>
  );
}

function InlineAuth() {
  const { locale, t } = useI18n();
  const session = useSession();
  const router = useRouter();
  const [mode, setMode] = useState<AuthMode>("signUp");

  function done(account: AccountDto) {
    session.signedIn(account);
    // Switch to the account's language; the token waits in sessionStorage.
    if (account.locale !== locale) router.replace(switchLocaleInPath(window.location.pathname, account.locale));
  }

  return (
    <div className="section">
      <p className="mb-4">{t.invite.authPrompt}</p>
      <div role="group" aria-label={t.invite.authPrompt} className="mb-6 grid grid-cols-2 gap-1 rounded-lg border border-line bg-surface p-1">
        {(["signUp", "signIn"] as const).map((m) => (
          <button
            key={m}
            type="button"
            aria-pressed={mode === m}
            onClick={() => setMode(m)}
            className={`min-h-10 rounded-md px-2 text-sm font-semibold ${mode === m ? "bg-pine text-pine-ink" : "text-ink-soft hover:text-ink"}`}
          >
            {m === "signUp" ? t.invite.tabSignUp : t.invite.tabSignIn}
          </button>
        ))}
      </div>
      <AuthForm key={mode} mode={mode} onSuccess={done} headingLevel={2} />
    </div>
  );
}

export function InviteScreen() {
  const { locale, t, fmt, errorText } = useI18n();
  const session = useSession();
  const rawToken = useInviteToken();
  const token = rawToken && tokenSchema.safeParse(rawToken).success ? rawToken : null;
  const preview = usePreview(token);
  const [terminal, setTerminal] = useState<ApiError | null>(null);

  if (rawToken === undefined) {
    return (
      <div className="page">
        <Loading label={t.invite.checking} />
      </div>
    );
  }

  const home = (
    <Link href={paths.home(locale)} className="btn btn-secondary btn-sm">
      {t.notFound.home}
    </Link>
  );

  if (!rawToken || !token) {
    return (
      <div className="page">
        <h1 className="page-title">{t.invite.title}</h1>
        <ErrorPanel message={rawToken ? t.errors.INVITE_INVALID : t.invite.missing}>{home}</ErrorPanel>
      </div>
    );
  }

  const failure = terminal ?? (preview.state.status === "error" ? preview.state.error : null);
  if (failure) {
    const isTerminal = TERMINAL.includes(failure.code);
    return (
      <div className="page">
        <h1 className="page-title">{t.invite.title}</h1>
        <ErrorPanel message={errorText(failure.code)} onRetry={isTerminal ? undefined : preview.reload}>
          {home}
        </ErrorPanel>
      </div>
    );
  }

  if (preview.state.status !== "ready" || session.status === "loading") {
    return (
      <div className="page">
        <Loading label={t.invite.checking} />
      </div>
    );
  }

  return (
    <div className="page">
      <PreviewCard preview={preview.state.preview} />
      {session.status === "signedIn" ? (
        <>
          <p className="muted mt-6">
            {fmt(t.invite.signedInAs, { nickname: session.account.nickname })}{" "}
            <button type="button" className="link" onClick={() => void session.signOut()}>
              {t.invite.notYou}
            </button>
          </p>
          <AcceptForm key={session.account.id} token={token} preview={preview.state.preview} account={session.account} onTerminal={setTerminal} />
        </>
      ) : session.status === "error" ? (
        <ErrorPanel message={errorText(session.code)} onRetry={session.refresh} />
      ) : (
        <InlineAuth />
      )}
    </div>
  );
}
