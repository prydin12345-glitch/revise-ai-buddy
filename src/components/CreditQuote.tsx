import { Coins, RefreshCw } from "lucide-react";
import { useEffect, useRef } from "react";
import { useCreditSummary, type CreditAction } from "@/hooks/useCreditSummary";
import { cn } from "@/lib/utils";

const labels: Record<CreditAction, string> = {
  exam_generation: "Exam generation",
  exam_marking: "AI marking",
  practice_generation: "Practice generation",
  practice_marking: "AI practice marking",
  profile_creation: "AI profile creation",
  tutoring: "AI tutoring",
};

type QuoteProps = {
  action: CreditAction;
  count?: number;
  /** Re-fetch after actions that keep the same page open. */
  busy?: boolean;
  className?: string;
};

export function CreditQuote({ action, count = 1, busy = false, className }: QuoteProps) {
  const { data, isError, refetch } = useCreditSummary();
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (wasBusy.current && !busy) void refetch();
    wasBusy.current = busy;
  }, [busy, refetch]);

  const marking = action === "practice_marking" || action === "exam_marking";
  const price = data?.prices[action];
  const cost = price * count;
  return (
    <div className={cn("flex min-w-0 items-start gap-1.5 text-xs leading-5 text-muted-foreground", className)} aria-live="polite">
      <Coins className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
      {isError ? <span>Test credits unavailable. You can still continue.</span> : !data ? <span>Checking test credits…</span> :
        <span className="min-w-0 tabular-nums">
          <strong className="font-medium text-foreground">{labels[action]} · {marking && count > 0 ? "up to " : ""}{cost} test credit{cost === 1 ? "" : "s"}</strong>
          {count > 1 && <> ({count} × {price})</>}
          {" · "}Balance {data.balance} → {data.balance - cost}
          {marking && " · Automatic checks and self-marking are free."}
        </span>
      }
    </div>
  );
}

export function CreditHistory() {
  const { data, isError, isFetching, refetch } = useCreditSummary();
  return (
    <section className="rounded-xl border border-border/60 bg-card" aria-labelledby="credits-heading">
      <div className="space-y-2 p-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold" id="credits-heading">
            <Coins className="h-5 w-5 text-primary" aria-hidden /> Examly test credits
          </h2>
          <button type="button" onClick={() => void refetch()} disabled={isFetching}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1.5 text-xs text-primary hover:bg-muted">
            <RefreshCw aria-hidden className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
            Refresh
          </button>
        </div>
        {isError ? <p role="alert">Credit history unavailable. Refresh to try again.</p> : !data ?
          <p className="text-sm">Loading credits…</p> : <>
          <p className="flex flex-wrap items-baseline gap-x-2">
            <strong className="text-3xl font-semibold tabular-nums">{data.balance}</strong>
            <span className="text-sm text-muted-foreground">remaining · {data.allowance} monthly allowance</span>
          </p>
          <p className="text-xs leading-relaxed text-muted-foreground">
            Resets on the first of each month at 00:00 UTC. Reservations reduce your available balance until the action succeeds or is refunded.
            Negative balances are allowed during testing. No payments are taken.
          </p>
        </>}
      </div>
      {data && !isError && (
        <div className="border-t border-border/60 px-5 py-4">
          <h3 className="text-sm font-medium">Recent credit history</h3>
          {!data.history.length ? <p className="pt-2 text-xs text-muted-foreground">No activity yet.</p> :
            <ul className="mt-2 max-h-80 divide-y divide-border/60 overflow-y-auto" aria-label="Recent credit history" tabIndex={0}>
              {data.history.map(({ action, created_at, status, amount }, index) => (
                <li key={index} className="flex items-center justify-between gap-3 py-3 text-sm">
                  <div className="min-w-0">
                    <p>{labels[action] ?? action}</p>
                    <time dateTime={created_at} className="text-xs text-muted-foreground">{new Date(created_at).toLocaleString()}</time>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <p>{status === "refunded" ? "0" : -amount}</p>
                    <p className="text-xs capitalize text-muted-foreground">{status}{status === "refunded" ? ` (${amount})` : ""}</p>
                  </div>
                </li>
              ))}
            </ul>
          }
        </div>
      )}
    </section>
  );
}
