import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useApi } from "../api/ApiContext";
import { SESSION_ENDED_EVENT, isApiError } from "../api/client";
import type { Account } from "../api/types";

interface AuthValue {
  account: Account | null;
  loading: boolean;
  /** True when the session ended while the visitor was signed in (expired, revoked, or signed out elsewhere). */
  sessionEnded: boolean;
  setAccount(account: Account | null): void;
  refresh(): Promise<void>;
}

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const api = useApi();
  const [account, setAccountState] = useState<Account | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionEnded, setSessionEnded] = useState(false);
  const current = useRef<Account | null>(null);

  const setAccount = useCallback((next: Account | null) => {
    current.current = next;
    setAccountState(next);
    if (next) setSessionEnded(false);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setAccount(await api.me());
    } catch (error) {
      if (!isApiError(error, "unauthenticated")) console.error(error);
      setAccount(null);
    } finally {
      setLoading(false);
    }
  }, [api, setAccount]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // A private request got 401 and the session could not be renewed. Sign the page out, so the
  // dashboard sends the visitor to sign-in instead of showing a Retry button that can't work.
  useEffect(() => {
    function onSessionEnded() {
      if (!current.current) return;
      current.current = null;
      setSessionEnded(true);
      setAccountState(null);
    }
    window.addEventListener(SESSION_ENDED_EVENT, onSessionEnded);
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onSessionEnded);
  }, []);

  const value = useMemo(
    () => ({ account, loading, sessionEnded, setAccount, refresh }),
    [account, loading, sessionEnded, setAccount, refresh],
  );
  return <AuthContext value={value}>{children}</AuthContext>;
}

export function useAuth(): AuthValue {
  const value = use(AuthContext);
  if (!value) throw new Error("useAuth needs an AuthProvider.");
  return value;
}
