"use client";

import { useId, type InputHTMLAttributes, type KeyboardEvent, type ReactNode, type TextareaHTMLAttributes } from "react";

type Common = {
  label: string;
  hint?: string;
  /** Shown, and the control marked invalid, when set. */
  error?: string | null;
  optionalLabel?: string;
};

type ControlA11y = { id: string; "aria-invalid"?: true; "aria-describedby"?: string };

function FieldShell({ label, hint, error, optionalLabel, render }: Common & { render: (a11y: ControlA11y) => ReactNode }) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [error ? errorId : null, hint ? hintId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="mb-4">
      <label htmlFor={id} className="field-label">
        {label}
        {optionalLabel ? <span className="muted font-normal"> ({optionalLabel})</span> : null}
      </label>
      {render({ id, "aria-invalid": error ? true : undefined, "aria-describedby": describedBy })}
      {error ? (
        <p id={errorId} className="field-error">
          {error}
        </p>
      ) : null}
      {hint ? (
        <p id={hintId} className="field-hint">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/**
 * With `enterKeyHint="next"` the keyboard's Enter key moves to the next field instead of
 * submitting the form half-filled.
 */
function focusNextOnEnter(e: KeyboardEvent<HTMLInputElement>) {
  if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
  const form = e.currentTarget.form;
  if (!form) return;
  const controls = Array.from(form.elements).filter(
    (el): el is HTMLElement =>
      el instanceof HTMLElement && !(el as HTMLInputElement).disabled && el.tabIndex >= 0 && el.matches("input:not([type=hidden]), textarea, select"),
  );
  const next = controls[controls.indexOf(e.currentTarget) + 1];
  if (next) {
    e.preventDefault();
    next.focus();
  }
}

/** Labelled single-line input; hint and error are linked through `aria-describedby`. */
export function TextField({ label, hint, error, optionalLabel, ...input }: Common & Omit<InputHTMLAttributes<HTMLInputElement>, "id">) {
  const onKeyDown = input.onKeyDown ?? (input.enterKeyHint === "next" ? focusNextOnEnter : undefined);
  return (
    <FieldShell
      label={label}
      hint={hint}
      error={error}
      optionalLabel={optionalLabel}
      render={(a11y) => <input className="input" {...input} onKeyDown={onKeyDown} {...a11y} />}
    />
  );
}

/** Labelled textarea; hint and error are linked through `aria-describedby`. */
export function TextArea({ label, hint, error, optionalLabel, ...textarea }: Common & Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, "id">) {
  return (
    <FieldShell
      label={label}
      hint={hint}
      error={error}
      optionalLabel={optionalLabel}
      render={(a11y) => <textarea className="input" {...textarea} {...a11y} />}
    />
  );
}
