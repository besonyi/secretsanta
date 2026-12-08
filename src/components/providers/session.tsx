"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { AccountDto, ErrorCode } from "@/contracts/santa";
import { api } from "@/components/api/client";
import { writeLocaleCookie } from "@/components/lib/links";

export type SessionState =
  | { status: "loading"; account: null }
  | { status: "signedIn"; account: AccountDto }
  | { status: "signedOut"; account: null }
  | { status: "error"; account: null; code: ErrorCode };

type Session = SessionState & {
  /** Re-reads `GET /api/me`. */
  refresh: () => void;
  /** Call after sign-in / sign-up with the returned account. */
  signedIn: (account: AccountDto) => void;
  /** `POST /api/auth/signout`, then forget the account locally. */
  signOut: () => Promise<void>;
};

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<SessionState>({ status: "loading", account: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api("me").then((res) => {
      if (cancelled) return;
      if (res.ok) {
        setState(res.data ? { status: "signedIn", account: res.data } : { status: "signedOut", account: null });
      } else if (res.error.code === "UNAUTHENTICATED") {
        setState({ status: "signedOut", account: null });
      } else {
        setState({ status: "error", account: null, code: res.error.code });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [version]);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  const signedIn = useCallback((account: AccountDto) => {
    writeLocaleCookie(account.locale);
    setState({ status: "signedIn", account });
  }, []);

  const signOut = useCallback(async () => {
    await api("signOut");
    setState({ status: "signedOut", account: null });
  }, []);

  const value = useMemo<Session>(() => ({ ...state, refresh, signedIn, signOut }), [state, refresh, signedIn, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const ctx = useContext(SessionContext);
  if (!ctx) throw new Error("useSession must be used inside <SessionProvider>");
  return ctx;
}
