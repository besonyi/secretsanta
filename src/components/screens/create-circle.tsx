"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createCircleRequest, type ErrorCode } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { fieldsFromError, validate, type FieldErrors } from "@/components/lib/forms";
import { useRedirectOnUnauthenticated } from "@/components/lib/hooks";
import { paths } from "@/components/lib/links";
import { useI18n } from "@/components/providers/i18n";
import { useSession } from "@/components/providers/session";
import { TextArea, TextField } from "@/components/ui/field";
import { ErrorPanel, LiveStatus, Loading } from "@/components/ui/status";

function CreateCircleForm({ nickname }: { nickname: string }) {
  const { locale, t, errorText } = useI18n();
  const router = useRouter();
  const [name, setName] = useState("");
  const [giftBudget, setGiftBudget] = useState("");
  const [displayName, setDisplayName] = useState(nickname);
  const [wishlist, setWishlist] = useState("");
  const [fields, setFields] = useState<FieldErrors>({});
  const [error, setError] = useState<ErrorCode | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const redirecting = useRedirectOnUnauthenticated(error === "UNAUTHENTICATED" ? { code: error } : null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const checked = validate(createCircleRequest, {
      name,
      displayName,
      wishlist,
      ...(giftBudget.trim() ? { giftBudget } : {}),
    });
    if (!checked.ok) {
      setFields(checked.fields);
      setError("VALIDATION");
      return;
    }
    setFields({});
    setSubmitting(true);
    const res = await api("createCircle", { body: checked.data });
    if (res.ok) {
      // Next step for a new circle is sharing its join link.
      router.push(paths.manageShare(locale, res.data.circleId));
      return;
    }
    setSubmitting(false);
    setFields(fieldsFromError(res.error));
    setError(res.error.code);
  }

  return (
    <form onSubmit={submit} noValidate>
      <fieldset className="section">
        <legend className="section-title float-left w-full">{t.createCircle.circleSection}</legend>
        <div className="clear-both">
          <TextField
            label={t.createCircle.name}
            hint={t.createCircle.nameHint}
            required
            maxLength={80}
            enterKeyHint="next"
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={fields.name ? t.fields.name : null}
          />
          <TextField
            label={t.createCircle.budget}
            optionalLabel={t.common.optional}
            hint={t.createCircle.budgetHint}
            maxLength={80}
            enterKeyHint="next"
            value={giftBudget}
            onChange={(e) => setGiftBudget(e.target.value)}
            error={fields.giftBudget ? t.fields.giftBudget : null}
          />
        </div>
      </fieldset>
      <fieldset className="section">
        <legend className="section-title float-left w-full">{t.createCircle.meSection}</legend>
        <div className="clear-both">
          <TextField
            label={t.createCircle.displayName}
            hint={t.createCircle.displayNameHint}
            required
            maxLength={40}
            autoComplete="nickname"
            enterKeyHint="next"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            error={fields.displayName ? t.fields.displayName : null}
          />
          <TextArea
            label={t.createCircle.wishlist}
            hint={t.createCircle.wishlistHint}
            required
            maxLength={2000}
            rows={5}
            value={wishlist}
            onChange={(e) => setWishlist(e.target.value)}
            error={fields.wishlist ? t.fields.wishlist : null}
          />
        </div>
      </fieldset>
      <div className="action-bar">
        <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={submitting || redirecting}>
          {submitting ? t.createCircle.submitting : t.createCircle.submit}
        </button>
        <LiveStatus tone="error">{error && error !== "UNAUTHENTICATED" ? errorText(error) : null}</LiveStatus>
      </div>
    </form>
  );
}

export function CreateCircleScreen() {
  const { t, errorText } = useI18n();
  const session = useSession();
  const redirecting = useRedirectOnUnauthenticated(null, session.status === "signedOut");

  return (
    <div className="page">
      <h1 className="page-title">{t.createCircle.title}</h1>
      <p className="lead mt-3">{t.createCircle.lead}</p>
      {session.status === "signedIn" ? (
        <CreateCircleForm nickname={session.account.nickname} />
      ) : session.status === "error" ? (
        <ErrorPanel message={errorText(session.code)} onRetry={session.refresh} />
      ) : (
        <Loading label={redirecting ? t.misc.redirecting : undefined} />
      )}
    </div>
  );
}
