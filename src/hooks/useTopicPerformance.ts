import { useMemo } from "react";
import { useSubjectProfileStats } from "./useSubjectProfileStats";
import { statsSubjectKey, summariseStatsTopics } from "@/lib/subject-profile-stats";

export type TopicMastery = "untested" | "weak" | "developing" | "strong";

interface TopicPerformance {
  topic: string;
  mastery: TopicMastery;
  percentage: number; // 0-100
  questionsAttempted: number;
}

/**
 * Color mapping for mastery levels
 */
export const MASTERY_COLORS: Record<TopicMastery, { bg: string; text: string; border: string }> = {
  untested: {
    bg: "hsl(var(--muted))",
    text: "hsl(var(--muted-foreground))",
    border: "hsl(var(--border))",
  },
  weak: {
    bg: "hsl(0 84% 60% / 0.12)",
    text: "hsl(0 84% 45%)",
    border: "hsl(0 84% 60% / 0.3)",
  },
  developing: {
    bg: "hsl(38 92% 50% / 0.12)",
    text: "hsl(38 92% 40%)",
    border: "hsl(38 92% 50% / 0.3)",
  },
  strong: {
    bg: "hsl(142 76% 36% / 0.12)",
    text: "hsl(142 76% 30%)",
    border: "hsl(142 76% 36% / 0.3)",
  },
};

export function useTopicPerformance(subjectName: string) {
  const { data, loading } = useSubjectProfileStats();
  const topics = useMemo(() => summariseStatsTopics(data.topicAnswers.filter(
    row => statsSubjectKey(row.subject) === statsSubjectKey(subjectName)
  )), [data, subjectName]);
  function getPerformances(name: string) {
    return topics.filter(row => statsSubjectKey(row.topic) === statsSubjectKey(name));
  }
  // The subject summary highlights the weakest individual result. Never
  // blend identically named topics across different curricula.
  function getPerformance(topic: string): TopicPerformance {
    const row = getPerformances(topic)[0];
    return { topic, percentage: row?.unifiedScore ?? 0, mastery: row?.mastery ?? 'untested',
      questionsAttempted: row ? row.examQuestionCount + row.practiceQuestionCount : 0 };
  }
  return { getPerformance, getPerformances, loading };
}
