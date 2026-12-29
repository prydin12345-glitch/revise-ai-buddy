import { loadSubjectProfileStats, subjectProfileStatsQuery } from './subject-profile-stats-query';
import {
  EMPTY_SUBJECT_PROFILE_STATS,
  statsSubjectKey,
  type SubjectProfileStatsData,
  summariseStatsTopics,
} from './subject-profile-stats';
import type { WorkspaceStore } from '@/hooks/use-workspace-session';
import { loadTutorTopicRows } from './tutor-topic-query';

/** Dashboard and Stats share one owner-scoped query and in-flight request.
 * The tutor tooltip has a different, RLS-limited audience and cache key. */
export function unifiedTopicQuery(studentId: string, scopeKey: string, store: WorkspaceStore) {
  const scope = new Set<string>(JSON.parse(scopeKey));
  const query = store.ownerId === studentId ? subjectProfileStatsQuery(store) : {
    queryKey: ['workspace-unified-topics', studentId],
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      if (!store.ownerId) return loadSubjectProfileStats(studentId, signal);
      const topicAnswers = await loadTutorTopicRows([studentId], signal);
      return { ...EMPTY_SUBJECT_PROFILE_STATS, topicAnswers };
    },
  };
  return {
    ...query,
    queryKey: query.queryKey as readonly string[],
    select: (data: SubjectProfileStatsData) =>
      summariseStatsTopics(
        data.topicAnswers.filter((row) => !scope.size || scope.has(statsSubjectKey(row.subject))),
      ),
  };
}
