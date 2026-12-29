import { useCallback, useContext } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/hooks/use-workspace-session";
import { refreshLibraryReads } from "@/lib/library-item-cache";

export function useRefreshExamProgress(kind: "exam" | "quiz" = "exam") {
  const { store } = useWorkspaceSession();
  const client = useContext(QueryClientContext);
  return useCallback(async () => {
    if (!client || !store.ownerId) return;
    // A disconnected dashboard cache must never fail a committed submission.
    await refreshLibraryReads(store, client, kind).catch(() => {
      console.warn("Exam progress will refresh on the next library load.");
    });
  }, [store, client, kind]);
}
