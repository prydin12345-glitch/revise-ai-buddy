import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { useSubjectProfileStats } from "@/hooks/useSubjectProfileStats";
import { statsSubjectKey, summariseStatsTopics } from "@/lib/subject-profile-stats";

interface TopicScore {
  key?: string;
  topic: string;
  score: number; // -1 means unstarted
  attempts: number;
  source: "exam" | "practice" | "both";
}

interface ProfileTopicGridProps {
  profileId: string;
  profileTopics: string[];
  subjectName: string;
  /** Presentation only; scores and quiz links keep the canonical topic. */
  getTopicLabel?: (topic: string) => string;
}

export const ProfileTopicGrid = ({ profileId, profileTopics, subjectName, getTopicLabel }: ProfileTopicGridProps) => {
  const navigate = useNavigate();
  const {data, loading, error} = useSubjectProfileStats();
  const topicScores = useMemo(() => {
    const topics = summariseStatsTopics(data.topicAnswers.filter(row => row.profileId === profileId &&
      statsSubjectKey(row.subject) === statsSubjectKey(subjectName)));
    const scored: TopicScore[] = topics.map(row => ({
      topic: row.topic, score: row.unifiedScore, key: row.topicKey,
      attempts: row.examQuestionCount + row.practiceQuestionCount,
      source: row.examScore === null ? 'practice' : row.practiceScore === null ? 'exam' : 'both',
    }));
    const seen = new Set(scored.map(row => statsSubjectKey(row.topic)));
    for (const topic of profileTopics) {
      if (seen.has(statsSubjectKey(topic))) continue;
      seen.add(statsSubjectKey(topic));
      scored.push({topic, score: -1, attempts: 0, source: 'practice'});
    }
    return scored;
  }, [data, profileId, profileTopics, subjectName]);

  if (error) return <p role="alert">Couldn’t load topic marks.</p>;
  if (loading) {
    return (
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="h-24 rounded-xl bg-muted/50 animate-pulse" />
        ))}
      </div>
    );
  }

  if (topicScores.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border/60 p-6 text-center">
        <p className="text-13 text-muted-foreground">
          No topic data yet for this profile. Complete an exam or practice quiz to see performance by topic.
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-border bg-card divide-y divide-border/50 overflow-hidden">
      {topicScores.map(({ key, topic, score, attempts, source }) => {
        const unstarted = score === -1;
        const displayScore = Math.max(0, score);

        const bg = unstarted
          ? "bg-muted/30 border-border/40"
          : displayScore >= 70 ? "bg-success/10 border-success/20"
          : displayScore >= 50 ? "bg-warning/10 border-warning/20"
          : "bg-danger/10 border-danger/20";

        const textColor = unstarted
          ? "text-muted-foreground"
          : displayScore >= 70 ? "text-success"
          : displayScore >= 50 ? "text-warning"
          : "text-danger";

        const sourceLabel = source === "both" ? "exam + quiz" : source;

        return (
          <button
            key={key ?? topic}
            disabled={unstarted}
            onClick={() =>
              !unstarted &&
              navigate(
                `/create-practice-questions?subject=${encodeURIComponent(subjectName)}&subtopic=${encodeURIComponent(topic)}&profileId=${profileId}`
              )
            }
            className={`group w-full flex items-center gap-3 px-4 py-3 text-left transition-colors duration-150 ${unstarted ? "cursor-default" : "hover:bg-foreground/[0.03]"}`}
          >
            <span
              aria-hidden="true"
              className={`w-2 h-2 rounded-full shrink-0 ${unstarted ? "bg-border-strong" : displayScore >= 70 ? "bg-success" : displayScore >= 50 ? "bg-warning" : "bg-danger"}`}
            />
            <span className="min-w-0 flex-1 text-13 font-medium text-foreground truncate">{getTopicLabel?.(topic) ?? topic}</span>
            {!unstarted && (
              <span className={`hidden sm:inline text-xs tabular-nums font-semibold ${textColor}`}>{displayScore}%</span>
            )}
            {!unstarted && (
              <span className="hidden md:inline text-10 text-muted-foreground tabular-nums" title={sourceLabel}>{attempts}×</span>
            )}
            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-10 font-medium ${
              unstarted ? "text-muted-foreground/70 border-border-strong bg-transparent"
              : displayScore >= 70 ? "text-success border-success/25 bg-success/[0.07]"
              : displayScore >= 50 ? "text-warning border-warning/25 bg-warning/[0.07]"
              : "text-danger border-danger/25 bg-danger/[0.07]"
            }`}>
              {unstarted ? "Not started" : displayScore >= 70 ? "Mastered" : displayScore >= 50 ? "Improving" : "Review needed"}
            </span>
          </button>
        );
      })}
    </div>
  );
};
