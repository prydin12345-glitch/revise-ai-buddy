import { createContext, type ReactNode, useContext, useEffect, useState } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { type Capability, launchAccess } from "../supabase/functions/_shared/launch-policy";
import { useUserRole } from "@/hooks/useUserRole";
import { useWorkspaceQueryScope } from "@/hooks/use-workspace-query-client";

export const LaunchContext = createContext(launchAccess());
const CheckingAccess = createContext(false);
export const useLaunch = () => useContext(LaunchContext);

export function LaunchProvider({ children }: { children: ReactNode }) {
  const { store: { ownerId } } = useWorkspaceQueryScope();
  const [verified, set] = useState<{ id: string; grants: ReturnType<typeof launchAccess> }>();
  useEffect(() => {
    if (!ownerId) {
      set(undefined);
      return;
    }
    let seq = 0;
    const refresh = () => {
      const n = ++seq;
      void supabase.auth.getUser().then(({ data: { user } }) => {
        if (n === seq) set({ id: ownerId, grants: launchAccess(user?.id === ownerId ? user : null) });
      }).catch(() => {
        if (n === seq) set({ id: ownerId, grants: launchAccess() });
      });
    };
    refresh();
    window.addEventListener("focus", refresh);
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") {
        seq++;
        set(undefined);
      }
      if (event === "TOKEN_REFRESHED" || event === "SIGNED_IN") queueMicrotask(refresh);
    });
    return () => {
      seq++;
      subscription.unsubscribe();
      window.removeEventListener("focus", refresh);
    };
  }, [ownerId]);
  return (
    <CheckingAccess.Provider value={!!ownerId && verified?.id !== ownerId}>
      <LaunchContext.Provider value={verified && verified.id === ownerId ? verified.grants : launchAccess()}>
        {children}
      </LaunchContext.Provider>
    </CheckingAccess.Provider>
  );
}

export function LaunchGuard({ children }: { children: ReactNode }) {
  const access = useLaunch();
  const { pathname } = useLocation();
  const { primaryRole, loading, error, retry } = useUserRole();
  const checking = useContext(CheckingAccess);
  const { store: { ownerId } } = useWorkspaceQueryScope();
  const required: Capability | undefined = /^\/(my-classes|join|tutor|admin)(\/|$)/i.test(pathname)
    ? "classes"
    : /^\/upload\/[^/]+\/(analyze|settings|format|timer)\/?$/i.test(pathname)
    ? "reference"
    : undefined;
  if (ownerId && error) return <button onClick={() => void retry()}>Retry account check</button>;
  if (ownerId && (loading || checking)) return <p role="status">Checking account…</p>;
  if (!access.classes && (primaryRole === "teacher" || primaryRole === "tutor")) {
    return (
      <main className="p-8">
        <h1>Staff access is paused</h1>
        <p>Your account is unchanged.</p>
        <button
          onClick={async () => {
            await supabase.auth.signOut();
            window.location.replace("/auth");
          }}
        >
          Sign out
        </button>
      </main>
    );
  }
  if (required && !access[required]) return <Navigate replace to="/dashboard" />;
  return <>{children}</>;
}
