"use client";

import { useState, type FormEvent } from "react";
import { signInRequest, signUpRequest, type AccountDto, type ApiResponse, type ErrorCode } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { fieldsFromError, validate, type FieldErrors } from "@/components/lib/forms";
import { useI18n } from "@/components/providers/i18n";
import { TextField } from "@/components/ui/field";
import { LiveStatus } from "@/components/ui/status";

export type AuthMode = "signIn" | "signUp";

/**
 * Nickname + password form for both sign-in and sign-up. Used by the auth pages and inline on
 * the invite page (so an invite token never has to travel through a URL).
 */
export function AuthForm({ mode, onSuccess, headingLevel = 1 }: { mode: AuthMode; onSuccess: (account: AccountDto) => void; headingLevel?: 1 | 2 }) {
  const { locale, t, errorText } = useI18n();
  const [nickname, setNickname] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fields, setFields] = useState<FieldErrors>({});
  const [error, setError] = useState<ErrorCode | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function invalid(f: FieldErrors) {
    setFields(f);
    setError("VALIDATION");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    let request: Promise<ApiResponse<AccountDto>>;
    if (mode === "signUp") {
      const checked = validate(signUpRequest, { nickname, password, locale });
      if (!checked.ok) return invalid(checked.fields);
      request = api("signUp", { body: checked.data });
    } else {
      const checked = validate(signInRequest, { nickname, password });
      if (!checked.ok) return invalid(checked.fields);
      request = api("signIn", { body: checked.data });
    }
    setFields({});
    setSubmitting(true);
    const res = await request;
    setSubmitting(false);
    if (res.ok) {
      onSuccess(res.data);
      return;
    }
    setFields(fieldsFromError(res.error));
    setError(res.error.code);
  }

  const Heading = headingLevel === 1 ? "h1" : "h2";
  const isSignUp = mode === "signUp";
  return (
    <form onSubmit={submit} noValidate aria-labelledby={`auth-${mode}-title`}>
      <Heading id={`auth-${mode}-title`} className={headingLevel === 1 ? "page-title" : "section-title"}>
        {isSignUp ? t.auth.signUpTitle : t.auth.signInTitle}
      </Heading>
      <p className="lead mb-5 mt-2">{isSignUp ? t.auth.signUpLead : t.auth.signInLead}</p>
      <TextField
        label={t.auth.nickname}
        name="nickname"
        autoComplete="username"
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        enterKeyHint="next"
        required
        value={nickname}
        onChange={(e) => setNickname(e.target.value)}
        hint={isSignUp ? t.auth.nicknameHint : undefined}
        error={fields.nickname ? t.fields.nickname : null}
      />
      <TextField
        label={t.auth.password}
        name="password"
        type={showPassword ? "text" : "password"}
        autoComplete={isSignUp ? "new-password" : "current-password"}
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint="go"
        required
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        hint={isSignUp ? t.auth.passwordHint : undefined}
        error={fields.password ? t.fields.password : null}
      />
      <label className="check -mt-2 mb-4">
        <input type="checkbox" checked={showPassword} onChange={(e) => setShowPassword(e.target.checked)} />
        {t.auth.showPassword}
      </label>
      {isSignUp ? <p className="notice notice-warn mb-4 text-sm">{t.auth.noRecovery}</p> : null}
      <button type="submit" className="btn btn-primary w-full sm:w-auto" disabled={submitting}>
        {submitting ? t.auth.submitting : isSignUp ? t.auth.signUpSubmit : t.auth.signInSubmit}
      </button>
      <LiveStatus tone="error">{error ? errorText(error) : null}</LiveStatus>
    </form>
  );
}
