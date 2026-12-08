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
/** Errors after which the form makes no sense: the page shows a full explanation instead. */
const TERMINAL: readonly ErrorCode[] = ["INVITE_INVALID", "INVITE_EXPIRED", "INVITE_USED", "JOINING_PAUSED", "CIRCLE_DRAWN", "ALREADY_IN_CIRCLE"];
/** Of those, the ones that can change without a new link (the organizer may resume joining). */
const RETRYABLE: readonly ErrorCode[] = ["JOINING_PAUSED"];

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
  return {
    state,
    reload: () => {
      setState({ status: "loading" });
      setVersion((v) => v + 1);
    },
  };
}

function PreviewCard({ preview }: { preview: InvitePreview }) {
  const { t, fmt } = useI18n();
  const restore = preview.kind === "RESTORE";
  return (
    <div className="tag mt-2">
      <h1 className="page-title break-words">{fmt(restore ? t.invite.restoreTitle : t.invite.joinTitle, { name: preview.circleName })}</h1>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="muted">{t.invite.organizer}</dt>
        <dd className="min-w-0 break-words font-semibold">{preview.organizerDisplayName}</dd>
        <dt className="muted">{t.invite.budget}</dt>
        <dd className="min-w-0 break-words font-semibold">
          {preview.giftBudget ?? <span className="muted font-normal">{t.invite.noBudget}</span>}
        </dd>
        <dt className="muted">{t.invite.members}</dt>
        <dd className="font-semibold">{preview.participantCount}</dd>
      </dl>
      <div className="mt-3">
        <StateBadge state={preview.state} />
      </div>
      {restore && preview.current ? <p className="notice notice-warn mt-4">{fmt(t.invite.restoreText, { name: preview.current.displayName })}</p> : null}
      {preview.state === "DRAWN" && restore ? <p className="muted mt-3">{t.invite.drawnNote}</p> : null}
    </div>
  );
}

/**
 * The server can't say which circle ALREADY_IN_CIRCLE refers to, so look the name up among the
 * account's circles: one match gets a direct link, otherwise "My circles".
 */
function OpenExistingCircle({ circleName }: { circleName: string | null }) {
  const { locale, t } = useI18n();
  const [circleId, setCircleId] = useState<string | null>(null);
  useEffect(() => {
    if (!circleName) return;
    let cancelled = false;
    api("listCircles").then((res) => {
      if (cancelled || !res.ok) return;
      const matches = res.data.filter((c) => c.name === circleName);
      if (matches.length === 1) setCircleId(matches[0].id);
    });
    return () => {
      cancelled = true;
    };
  }, [circleName]);
  return circleId ? (
    <Link href={paths.circle(locale, circleId)} className="btn btn-primary btn-sm">
      {t.invite.openCircle}
    </Link>
  ) : (
    <Link href={paths.home(locale)} className="btn btn-primary btn-sm">
      {t.invite.goCircles}
    </Link>
  );
}

/** A full-page explanation for a link that can't be used (now or ever). */
function Failure({ error, circleName, onRetry }: { error: ApiError; circleName: string | null; onRetry: () => void }) {
  const { locale, t, errorText } = useI18n();
  const code = error.code;
  const title =
    code === "JOINING_PAUSED"
      ? t.invite.pausedTitle
      : code === "CIRCLE_DRAWN"
        ? t.invite.drawnTitle
        : code === "INVITE_INVALID"
          ? t.invite.invalidTitle
          : code === "ALREADY_IN_CIRCLE"
            ? t.invite.alreadyTitle
            : t.invite.title;
  const message = code === "JOINING_PAUSED" ? t.invite.pausedText : code === "CIRCLE_DRAWN" ? t.invite.drawnText : errorText(code);
  const canRetry = !TERMINAL.includes(code) || RETRYABLE.includes(code);
  return (
    <>
      <h1 className="page-title">{title}</h1>
      <ErrorPanel message={message} onRetry={canRetry ? onRetry : undefined}>
        {code === "ALREADY_IN_CIRCLE" ? (
          <OpenExistingCircle circleName={circleName} />
        ) : (
          <Link href={paths.home(locale)} className="btn btn-secondary btn-sm">
            {t.notFound.home}
          </Link>
        )}
      </ErrorPanel>
    </>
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
  const restore = preview.kind === "RESTORE";

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const checked = validate(acceptInviteRequest, { token, displayName, wishlist });
    if (!checked.ok) {
      if (checked.fields.token) return onTerminal({ code: "INVITE_INVALID" });
      setFields(checked.fields);
      setError("VALIDATION");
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
        autoComplete="nickname"
        enterKeyHint="next"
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
      <div className="action-bar">
        <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={submitting}>
          {submitting ? t.invite.submitting : restore ? t.invite.submitRestore : t.invite.submit}
        </button>
        <LiveStatus tone="error">{error ? errorText(error) : null}</LiveStatus>
      </div>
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
      <div role="group" aria-label={t.invite.authPrompt} className="segmented mb-6 grid grid-cols-2">
        {(["signUp", "signIn"] as const).map((m) => (
          <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}>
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
  const circleName = preview.state.status === "ready" ? preview.state.preview.circleName : null;

  if (rawToken === undefined) {
    return (
      <div className="page">
        <Loading label={t.invite.checking} />
      </div>
    );
  }

  if (!rawToken || !token) {
    return (
      <div className="page">
        {rawToken ? (
          <Failure error={{ code: "INVITE_INVALID" }} circleName={null} onRetry={preview.reload} />
        ) : (
          <>
            <h1 className="page-title">{t.invite.title}</h1>
            <ErrorPanel message={t.invite.missing}>
              <Link href={paths.home(locale)} className="btn btn-secondary btn-sm">
                {t.notFound.home}
              </Link>
            </ErrorPanel>
          </>
        )}
      </div>
    );
  }

  const failure = terminal ?? (preview.state.status === "error" ? preview.state.error : null);
  if (failure) {
    return (
      <div className="page">
        <Failure
          error={failure}
          circleName={circleName}
          onRetry={() => {
            setTerminal(null);
            preview.reload();
          }}
        />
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

  const data = preview.state.preview;
  // A join link to a drawn circle, or a paused one, can't be used: say so before asking anyone
  // to sign in. A paused link may reopen, so it offers a retry.
  const closed = data.kind !== "JOIN" ? null : data.state === "DRAWN" ? "drawn" : data.joiningPaused ? "paused" : null;
  if (closed) {
    return (
      <div className="page">
        <PreviewCard preview={data} />
        <div role="alert" className="notice notice-error mt-6">
          <p className="font-semibold">{closed === "drawn" ? t.invite.drawnTitle : t.invite.pausedTitle}</p>
          <p className="mt-1">{closed === "drawn" ? t.invite.drawnText : t.invite.pausedText}</p>
          <div className="mt-3 flex flex-wrap gap-3">
            {closed === "paused" ? (
              <button type="button" className="btn btn-secondary btn-sm" onClick={preview.reload}>
                {t.common.retry}
              </button>
            ) : null}
            {session.status === "signedIn" ? (
              // Someone already in the circle may be re-opening the link: offer their circle.
              <OpenExistingCircle circleName={data.circleName} />
            ) : (
              <Link href={paths.home(locale)} className="btn btn-secondary btn-sm">
                {t.notFound.home}
              </Link>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="page">
      <PreviewCard preview={data} />
      {session.status === "signedIn" ? (
        <>
          <p className="muted mt-6">
            {fmt(t.invite.signedInAs, { nickname: session.account.nickname })}{" "}
            <button type="button" className="link link-action" onClick={() => void session.signOut()}>
              {t.invite.notYou}
            </button>
          </p>
          <AcceptForm key={session.account.id} token={token} preview={data} account={session.account} onTerminal={setTerminal} />
        </>
      ) : session.status === "error" ? (
        <ErrorPanel message={errorText(session.code)} onRetry={session.refresh} />
      ) : (
        <InlineAuth />
      )}
    </div>
  );
}
