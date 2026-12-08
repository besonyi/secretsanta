"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { displayNameSchema, wishlistSchema, type ErrorCode, type ParticipantView } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { useApiQuery, useRedirectOnUnauthenticated } from "@/components/lib/hooks";
import { paths } from "@/components/lib/links";
import { useI18n } from "@/components/providers/i18n";
import { TextArea, TextField } from "@/components/ui/field";
import { ErrorPanel, LiveStatus, Loading, StateBadge } from "@/components/ui/status";

const revealKey = (circleId: string) => `santa_revealed_${circleId}`;

function Reveal({ circleId, assignment }: { circleId: string; assignment: NonNullable<ParticipantView["assignment"]> }) {
  const { t } = useI18n();
  // Sealed by default so the name isn't shown to whoever is looking over your shoulder;
  // once opened it stays open for this browser tab.
  const [open, setOpen] = useState(() => typeof window !== "undefined" && sessionStorage.getItem(revealKey(circleId)) === "1");

  function toggle(next: boolean) {
    setOpen(next);
    if (next) sessionStorage.setItem(revealKey(circleId), "1");
    else sessionStorage.removeItem(revealKey(circleId));
  }

  return (
    <section aria-labelledby="reveal-title" className="mt-8 overflow-hidden rounded-2xl bg-pine text-pine-ink">
      <div className="p-5 sm:p-7">
        <h2 id="reveal-title" className="text-lg font-normal opacity-90">
          {t.participant.revealTitle}
        </h2>
        <div aria-live="polite">
          {open ? (
            <div className="reveal-in">
              <p className="font-display mt-1 break-words text-4xl font-semibold sm:text-5xl">{assignment.recipientDisplayName}</p>
              <div className="mt-5 rounded-xl bg-surface p-4 text-ink">
                <h3 className="font-sans text-sm font-semibold text-ink-soft">{t.participant.recipientWishlist}</h3>
                <p className="mt-1 whitespace-pre-wrap break-words">{assignment.recipientWishlist}</p>
              </div>
            </div>
          ) : (
            <div className="mt-3 flex items-center gap-4">
              <span className="seal shrink-0" aria-hidden="true">
                <svg viewBox="0 0 24 24" className="size-6" fill="currentColor">
                  <path d="M12 2l2.4 6.9H22l-6 4.4 2.3 7L12 16l-6.3 4.3 2.3-7-6-4.4h7.6z" />
                </svg>
              </span>
              <p className="opacity-90">{t.participant.sealedText}</p>
            </div>
          )}
        </div>
        <button
          type="button"
          className={`btn mt-5 ${open ? "btn-quiet text-pine-ink" : "btn-primary"}`}
          aria-expanded={open}
          onClick={() => toggle(!open)}
        >
          {open ? t.participant.hideButton : t.participant.revealButton}
        </button>
      </div>
    </section>
  );
}

type SaveState = { saving: boolean; error: ErrorCode | null; saved: boolean };
const idle: SaveState = { saving: false, error: null, saved: false };

function ProfileForms({ view, onSaved }: { view: ParticipantView; onSaved: () => void }) {
  const { t, errorText } = useI18n();
  const circleId = view.circle.id;
  const isOpen = view.circle.state === "OPEN";
  const [displayName, setDisplayName] = useState(view.me.displayName);
  const [wishlist, setWishlist] = useState(view.me.wishlist);
  const [nameState, setNameState] = useState<SaveState>(idle);
  const [wishState, setWishState] = useState<SaveState>(idle);
  const [unauth, setUnauth] = useState(false);
  useRedirectOnUnauthenticated(unauth ? { code: "UNAUTHENTICATED" } : null);

  async function save(field: "displayName" | "wishlist", e: FormEvent) {
    e.preventDefault();
    const set = field === "displayName" ? setNameState : setWishState;
    const schema = field === "displayName" ? displayNameSchema : wishlistSchema;
    const value = field === "displayName" ? displayName : wishlist;
    const parsed = schema.safeParse(value);
    if (!parsed.success) {
      set({ saving: false, error: "VALIDATION", saved: false });
      return;
    }
    set({ saving: true, error: null, saved: false });
    const res = await api("updateMyParticipant", { params: { circleId }, body: { [field]: parsed.data } });
    if (res.ok) {
      set({ saving: false, error: null, saved: true });
      onSaved();
      return;
    }
    if (res.error.code === "UNAUTHENTICATED") setUnauth(true);
    set({ saving: false, error: res.error.code, saved: false });
  }

  return (
    <section className="section" aria-labelledby="profile-title">
      <h2 id="profile-title" className="section-title">
        {t.participant.profileTitle}
      </h2>

      {isOpen ? (
        <form onSubmit={(e) => void save("displayName", e)} noValidate className="mb-6">
          <TextField
            label={t.participant.displayName}
            enterKeyHint="done"
            required
            maxLength={40}
            value={displayName}
            onChange={(e) => {
              setDisplayName(e.target.value);
              setNameState(idle);
            }}
            error={nameState.error === "VALIDATION" ? t.fields.displayName : null}
          />
          <button type="submit" className="btn btn-secondary" disabled={nameState.saving}>
            {nameState.saving ? t.common.saving : t.participant.saveName}
          </button>
          <LiveStatus tone={nameState.error ? "error" : "ok"}>
            {nameState.error && nameState.error !== "VALIDATION" ? errorText(nameState.error) : nameState.saved ? t.common.saved : null}
          </LiveStatus>
        </form>
      ) : (
        <div className="mb-6">
          <p className="field-label">{t.participant.displayName}</p>
          <p className="text-lg">{view.me.displayName}</p>
          <p className="field-hint">{t.participant.displayNameLocked}</p>
        </div>
      )}

      <form onSubmit={(e) => void save("wishlist", e)} noValidate>
        <TextArea
          label={t.participant.wishlist}
          hint={t.participant.wishlistHint}
          required
          maxLength={2000}
          rows={6}
          value={wishlist}
          onChange={(e) => {
            setWishlist(e.target.value);
            setWishState(idle);
          }}
          error={wishState.error === "VALIDATION" ? t.fields.wishlist : null}
        />
        <button type="submit" className="btn btn-secondary" disabled={wishState.saving}>
          {wishState.saving ? t.common.saving : t.participant.saveWishlist}
        </button>
        <LiveStatus tone={wishState.error ? "error" : "ok"}>
          {wishState.error && wishState.error !== "VALIDATION" ? errorText(wishState.error) : wishState.saved ? t.common.saved : null}
        </LiveStatus>
      </form>
    </section>
  );
}

export function ParticipantScreen({ circleId }: { circleId: string }) {
  const { locale, t, fmt, plural, errorText, formatDate } = useI18n();
  const query = useApiQuery("participantView", { circleId });
  const redirecting = useRedirectOnUnauthenticated(query.error);

  if (query.status === "loading" || redirecting) {
    return (
      <div className="page">
        <Loading label={redirecting ? t.misc.redirecting : undefined} />
      </div>
    );
  }
  if (query.status === "error") {
    return (
      <div className="page">
        <ErrorPanel message={errorText(query.error.code)} onRetry={query.error.code === "NOT_FOUND" ? undefined : query.reload}>
          <Link href={paths.home(locale)} className="btn btn-secondary btn-sm">
            {t.common.backHome}
          </Link>
        </ErrorPanel>
      </div>
    );
  }

  const view = query.data;
  const { circle } = view;
  return (
    <div className="page">
      <div className="flex flex-wrap items-center gap-3">
        <StateBadge state={circle.state} />
        {view.me.isOrganizer ? (
          <Link href={paths.manage(locale, circle.id)} className="link link-action ml-auto font-semibold">
            {t.participant.manageLink}
          </Link>
        ) : null}
      </div>
      <h1 className="page-title mt-3 break-words">{circle.name}</h1>
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
        <dt className="muted">{t.participant.organizer}</dt>
        <dd className="font-semibold">{circle.organizerDisplayName}</dd>
        <dt className="muted">{t.participant.budget}</dt>
        <dd className="font-semibold">{circle.giftBudget ?? <span className="muted font-normal">{t.participant.noBudget}</span>}</dd>
      </dl>
      <p className="muted mt-2">{plural(t.participant.joined, circle.participantCount)}</p>
      {circle.state === "DRAWN" && circle.drawnAt ? <p className="muted">{fmt(t.participant.drawnOn, { date: formatDate(circle.drawnAt) })}</p> : null}

      {view.assignment ? (
        <Reveal circleId={circle.id} assignment={view.assignment} />
      ) : (
        <section aria-labelledby="waiting-title" className="notice notice-warn mt-8">
          <h2 id="waiting-title" className="text-lg">
            {t.participant.waitingTitle}
          </h2>
          <p className="mt-1">{t.participant.waitingText}</p>
        </section>
      )}

      <ProfileForms key={`${circle.state}`} view={view} onSaved={query.reload} />
    </div>
  );
}
