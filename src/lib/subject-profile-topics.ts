import type { UnifiedTopicScore } from '@/hooks/useUnifiedTopicPerformance';

/** Selects a profile's topics from already subject-scoped performance data. */
export function profileTopicRows(
  topics: readonly string[],
  performance: readonly UnifiedTopicScore[],
  profileId?: string,
): UnifiedTopicScore[] {
  const scores = performance.filter((row) => !profileId || row.profileId === profileId);
  const unique = new Map(topics.map((topic) => [topic.trim().toLowerCase(), topic.trim()]));
  return [...unique].filter(([key]) => key).flatMap(([key, topic]): UnifiedTopicScore[] => {
    const matches = scores.filter((row) => row.topic.trim().toLowerCase() === key);
    return matches.length ? matches : [{
      topic,
      subjectId: null,
      unifiedScore: 0,
      examScore: null,
      practiceScore: null,
      examQuestionCount: 0,
      practiceQuestionCount: 0,
      mastery: 'untested',
      lastAttempted: null,
      practicedSinceLastExam: false,
    }];
  });
}
