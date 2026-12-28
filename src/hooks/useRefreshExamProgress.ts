import { useContext } from "react";
import { QueryClientContext } from "@tanstack/react-query";
import { useWorkspaceSession } from "@/hooks/use-workspace-session";
import { refreshLibraryReads } from "@/lib/library-item-cache";

export function useRefreshExamProgress() {
  const { store } = useWorkspaceSession();
  const client = useContext(QueryClientContext);
  return async () => {
    if (!client || !store.ownerId) return;
    // A disconnected dashboard cache must never fail a committed submission.
    await refreshLibraryReads(store, client, "exam").catch(() => {
      console.warn("Exam progress will refresh on the next library load.");
    });
  };
}
