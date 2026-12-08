"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ApiError, ApiResponse } from "@/contracts/santa";
import { api, type ApiData } from "@/components/api/client";
import { useI18n } from "@/components/providers/i18n";
import { paths } from "./links";

type GetEndpoint = "listCircles" | "participantView" | "organizerView";
type ParamsOf<E extends GetEndpoint> = E extends "listCircles" ? undefined : { circleId: string };

export type QueryState<T> =
  | { status: "loading"; data: null; error: null }
  | { status: "ready"; data: T; error: null }
  | { status: "error"; data: null; error: ApiError };

/**
 * Loads a GET endpoint on mount (client-side only, never at build time) and on `reload()`.
 * While reloading, the previous data stays on screen.
 */
export function useApiQuery<E extends GetEndpoint>(endpoint: E, params: ParamsOf<E>, enabled = true) {
  const [state, setState] = useState<QueryState<ApiData<E>>>({ status: "loading", data: null, error: null });
  const [version, setVersion] = useState(0);
  const key = JSON.stringify(params ?? null);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    const parsed = JSON.parse(key) as Record<string, string> | null;
    const signal = controller.signal;
    const request = (parsed ? api(endpoint, { params: parsed, signal } as never) : api(endpoint, { signal } as never)) as Promise<
      ApiResponse<ApiData<E>>
    >;
    request
      .then((res) => {
        if (controller.signal.aborted) return;
        setState(res.ok ? { status: "ready", data: res.data, error: null } : { status: "error", data: null, error: res.error });
      })
      .catch(() => {
        // Aborted on unmount.
      });
    return () => controller.abort();
  }, [endpoint, key, version, enabled]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { ...state, reload };
}

export type ActionState = { busy: boolean; error: ApiError | null; done: string | null };

/**
 * Runs one mutation at a time with busy / error / success state. UNAUTHENTICATED sends the
 * visitor to sign-in. Resolves to the API response.
 */
export function useAction() {
  const [state, setState] = useState<ActionState>({ busy: false, error: null, done: null });
  const redirect = useSignInRedirect();

  const run = useCallback(
    async <T,>(request: () => Promise<ApiResponse<T>>, doneMessage: string | null = null): Promise<ApiResponse<T>> => {
      setState({ busy: true, error: null, done: null });
      const res = await request();
      if (res.ok) {
        setState({ busy: false, error: null, done: doneMessage });
        return res;
      }
      if (res.error.code === "UNAUTHENTICATED") redirect();
      setState({ busy: false, error: res.error, done: null });
      return res;
    },
    [redirect],
  );

  const fail = useCallback((error: ApiError) => setState({ busy: false, error, done: null }), []);
  const reset = useCallback(() => setState({ busy: false, error: null, done: null }), []);
  return { ...state, run, fail, reset };
}

/** Sends the visitor to sign-in, coming back to the current page afterwards. */
export function useSignInRedirect() {
  const router = useRouter();
  const { locale } = useI18n();
  return useCallback(() => {
    const here = `${window.location.pathname}${window.location.search}`;
    router.replace(paths.signIn(locale, here));
  }, [router, locale]);
}

/** Redirects to sign-in whenever `error` is UNAUTHENTICATED. Returns whether it is redirecting. */
export function useRedirectOnUnauthenticated(error: ApiError | null | undefined, signedOut = false): boolean {
  const redirect = useSignInRedirect();
  const shouldRedirect = signedOut || error?.code === "UNAUTHENTICATED";
  useEffect(() => {
    if (shouldRedirect) redirect();
  }, [shouldRedirect, redirect]);
  return shouldRedirect;
}
