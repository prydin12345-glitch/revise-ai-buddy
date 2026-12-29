import { workspaceQueryClient } from "./workspace-query-client";
import type { QueryClient } from "@tanstack/react-query";
import type { WorkspaceStore } from "@/hooks/use-workspace-session";

export type LibraryKind = "exam" | "quiz";
export const LIBRARY_REVISION = "library:revision";

/** Apply only a server-confirmed change. Filters, drafts and navigation state are retained. */
export async function refreshLibraryItemCaches(store: WorkspaceStore, queryClient: QueryClient, kind: LibraryKind, id: string, status?: string) {
  const update = <T extends { id: string; status?: string | null }>(items: T[]) => status
    ? items.map(item => item.id === id ? { ...item, status } : item)
    : items.filter(item => item.id !== id);
  if (kind === "exam") {
    store.set("exams:exams", update, []);
    store.set("tutor-exams:exams", update, []);
    if (!status) {
      for (const key of ["exams:completedExamIds", "exams:favouriteExamIds"]) store.set<string[]>(key, ids => ids.filter(value => value !== id), []);
      for (const key of ["exams:examProgress", "exams:examStates"]) store.set<Map<string, unknown>>(key, previous => { const next = new Map(previous); next.delete(id); return next; }, new Map());
    }
  } else {
    store.set("quizzes:practiceSets", update, []);
    if (!status) {
      store.set<Set<string>>("quizzes:favourites", previous => { const next = new Set(previous); next.delete(id); return next; }, new Set());
      store.set<Record<string, unknown>>("quizzes:progressMap", previous => { const next = { ...previous }; delete next[id]; return next; }, {});
      store.set<Record<string, number | null>>("quizzes:totalMarks", previous => { const next = { ...previous }; delete next[id]; return next; }, {});
    }
  }
  return refreshLibraryReads(store, queryClient, kind);
}

/** A submission changes progress without changing the saved exam or filters. */
export async function refreshLibraryReads(store: WorkspaceStore, queryClient: QueryClient, kind: LibraryKind) {
  const previousRevision = store.get(LIBRARY_REVISION, 0);
  // Lists ignore reads started before this change and refetch rather than resurrecting old rows.
  store.set<number>(LIBRARY_REVISION, previous => previous + 1, 0);
  store.set(`navigation:${kind}-library`, null, null);
  const reads = workspaceQueryClient(store);
  const staleReads = { queryKey: ["workspace-library", kind], predicate: (query: { queryKey: readonly unknown[] }) => Number(query.queryKey[2]) <= previousRevision };
  await reads.cancelQueries(staleReads);
  reads.removeQueries(staleReads);
  await refreshAnalytics(store, queryClient);
}

/** Unknown/incomplete mark metadata must not become a fabricated zero. */
export function sumLibraryMarks(rows: ReadonlyArray<{ marks: number | null }>): number | null {
  if (!rows.length || rows.some(row => row.marks === null || !Number.isFinite(row.marks) || row.marks < 0)) return null;
  const total = rows.reduce((sum, row) => sum + row.marks!, 0);
  return total > 0 ? total : null;
}

/** Bulk deletion has no retained per-item snapshot; reload both libraries from surviving rows. */
export async function refreshDeletedContentCaches(store: WorkspaceStore, applicationClient: QueryClient) {
  const reads = workspaceQueryClient(store);
  await reads.cancelQueries({ queryKey: ["workspace-library"] });
  reads.removeQueries({ queryKey: ["workspace-library"] });
  for (const key of ["exams:loaded", "quizzes:loaded", "tutor-exams:loaded", "feedback:loaded"]) store.set(key, false, false);
  for (const key of ["exams:exams", "tutor-exams:exams", "quizzes:practiceSets", "exams:completedExamIds", "exams:favouriteExamIds", "feedback:threads"]) store.set(key, [], []);
  for (const key of ["exams:examProgress", "exams:examStates"]) store.set(key, new Map(), new Map());
  for (const key of ["quizzes:progressMap", "quizzes:totalMarks"]) store.set(key, {}, {});
  store.set("quizzes:favourites", new Set(), new Set());
  store.set("navigation:exam-library", null, null);
  store.set("navigation:quiz-library", null, null);
  store.set<number>(LIBRARY_REVISION, revision => revision + 1, 0);
  await refreshAnalytics(store, applicationClient);
}

/** Cancel in-flight snapshots too. Invalidation alone can let an older first
 * load complete after a grade or deletion, restoring obsolete totals. */
async function refreshAnalytics(store: WorkspaceStore, app: QueryClient) {
  const reads = workspaceQueryClient(store);
  const keys = new Set(['workspace-exam-stats', 'workspace-accuracy-trend',
    'workspace-subject-average', 'workspace-unified-topics', 'workspace-subject-profile-stats:v1']);
  const stats = { predicate: (query: { queryKey: readonly unknown[] }) => keys.has(String(query.queryKey[0])) };
  const home = { queryKey: ['student-dashboard', store.ownerId] };
  await Promise.all([reads.cancelQueries(stats), app.cancelQueries(home)]);
  reads.removeQueries({ ...stats, type: 'inactive' });
  app.removeQueries({ ...home, type: 'inactive' });
  // Active consumers should refresh in place, without delaying navigation.
  void reads.invalidateQueries(stats);
  void app.invalidateQueries(home);
}
