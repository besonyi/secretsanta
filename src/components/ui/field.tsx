"use client";

import { useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from "react";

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

/** Labelled single-line input; hint and error are linked through `aria-describedby`. */
export function TextField({ label, hint, error, optionalLabel, ...input }: Common & Omit<InputHTMLAttributes<HTMLInputElement>, "id">) {
  return (
    <FieldShell
      label={label}
      hint={hint}
      error={error}
      optionalLabel={optionalLabel}
      render={(a11y) => <input className="input" {...input} {...a11y} />}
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
