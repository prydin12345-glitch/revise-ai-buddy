import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { useWorkspaceSession } from "@/hooks/use-workspace-session";
import { supabase } from "@/integrations/supabase/client";
import { boundedQuery, workspaceQueryClient } from "@/lib/workspace-query-client";

const price = z.number().finite().nonnegative();
const prices = z.object({
  exam_generation: price,
  exam_marking: price,
  practice_generation: price,
  practice_marking: price,
  profile_creation: price,
  tutoring: price,
});
export type CreditAction = keyof z.infer<typeof prices>;

const summary = z.object({
  balance: z.number().finite(),
  allowance: price,
  prices,
  history: z.array(z.object({
    action: z.string(),
    status: z.enum(["reserved", "charged", "refunded"]),
    amount: price,
    created_at: z.string(),
  })),
});

const creditKey = (ownerId: string | null) => ["examly-credit-summary", ownerId] as const;

/** Ask the server for the reservation during a long action, then reconcile
 * on success, failure or navigation. No optimistic balance arithmetic. */
export function useCreditActivity(busy: boolean) {
  const { store, ownerId, ready } = useWorkspaceSession();
  useEffect(() => {
    if (!busy || !ready || !ownerId) return;
    const refresh = () => {
      void workspaceQueryClient(store).invalidateQueries({ queryKey: creditKey(ownerId), exact: true });
    };
    const timer = window.setTimeout(refresh, 750);
    return () => {
      window.clearTimeout(timer);
      refresh();
    };
  }, [busy, store, ownerId, ready]);
}

/** Quotes are advisory. Only the server reserves, charges and refunds credits. */
export function useCreditSummary() {
  const { store, ownerId, ready } = useWorkspaceSession();
  return useQuery({
    ...boundedQuery({
      queryKey: creditKey(ownerId),
      queryFn: async () => {
        const { data, error } = await supabase.rpc("examly_credit_summary");
        if (error) throw error;
        return summary.parse(data);
      },
    }),
    enabled: ready && !!ownerId,
    staleTime: 0,
    // A job may outlive the initiating page or lose its HTTP response.
    refetchInterval: query => query.state.data?.history.some(entry =>
      entry.status === "reserved" && Date.now() - Date.parse(entry.created_at) < 30 * 60_000
    ) ? 5000 : false,
  }, workspaceQueryClient(store));
}

/** Reuse the action ID when retrying a lost response. A deliberate new send
 * after success is a new action. No prompt or answer is put in storage. */
export function useCreditActionId() {
  const pending = useRef(new Map<string, string>());
  return useMemo(() => ({
    async start(key: string) {
      const stored = await storageKey(key);
      let id = pending.current.get(stored);
      if (!id) {
        try { id = sessionStorage.getItem(stored) ?? undefined; } catch { /* memory fallback */ }
        id ||= crypto.randomUUID();
        pending.current.set(stored, id);
        try { sessionStorage.setItem(stored, id); } catch { /* memory fallback */ }
      }
      return id;
    },
    async complete(key: string) {
      const stored = await storageKey(key);
      pending.current.delete(stored);
      try { sessionStorage.removeItem(stored); } catch { /* memory fallback */ }
    },
  }), []);
}


// Reload-safe retry receipt. The server also scopes each ID to the caller
// and action, so IDs from another account can never consume this balance.
async function storageKey(input: string) {
  const bytes = new TextEncoder().encode(input);
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return "examly-action-" + Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
}
