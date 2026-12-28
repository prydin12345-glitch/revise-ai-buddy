import { Coins } from "lucide-react";
import { Link } from "react-router-dom";
import { useCreditSummary } from "@/hooks/useCreditSummary";

export function HeaderCreditBadge() {
  const { data, isError } = useCreditSummary();
  const current = !isError && data;
  const label = current
    ? `${current.balance} of ${current.allowance} test credits remaining. View credit history`
    : "View test credits and history";

  return (
    <Link to="/settings?tab=ai" title={label} aria-label={label}
      className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-primary">
      <span className="flex items-center gap-1 rounded-full border border-border/60 bg-muted/50 px-2 py-1.5 text-xs font-medium tabular-nums hover:bg-muted sm:gap-1.5 sm:px-3">
        <Coins aria-hidden className="size-4 text-primary" />
        {current ? <>
          <span className={current.balance < 0 ? "text-amber-700 dark:text-amber-300" : undefined}>{current.balance}</span>
          <span className="hidden text-muted-foreground sm:inline">/ {current.allowance} credits</span>
        </> : <span>{isError ? "—" : "…"}</span>}
      </span>
    </Link>
  );
}
