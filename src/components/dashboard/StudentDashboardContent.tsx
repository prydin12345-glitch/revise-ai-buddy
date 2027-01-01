import { useLaunch } from "@/launch";
import {eligibleProfile} from "../../../supabase/functions/_shared/launch-assessments";
import { classSubjectLabels } from "@/lib/class-subjects";
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ListChecks, Target, TrendingUp } from "lucide-react";
import { JoinClassModal } from "@/components/tutor/JoinClassModal";
import { LoadError } from "@/components/shared/ListFeedback";
import { RefreshableList } from "@/components/shared/RefreshableList";
import { useStatsDrilldown } from "@/hooks/useStatsDrilldown";
import { useSubjectProfiles } from "@/hooks/useSubjectProfiles";
import { useSubjectProfileStats } from "@/hooks/useSubjectProfileStats";
import { useUserSubjects } from "@/hooks/useUserSubjects";
import { useWorkspaceSession } from "@/hooks/use-workspace-session";
import { getExamNavigationUrl, getExamState, getMarkingStep } from "@/lib/exam-navigation";
import { studentDashboardQuery, type PracticeSetWithProgress } from "@/lib/student-dashboard-query";
import { buildHomeSubjects } from "@/lib/student-home-model";
import { DashboardSkeleton } from "./DashboardSkeleton";
import type { ExamWithSubmission } from "./ExamRowItem";
import { StudentHome } from "./home/StudentHome";
import type { ClassItem } from "./types";

interface DashboardContentProps {
  userEmail: string;
}

const MOTIFS: ClassItem["motif"][] = ["grid", "dots", "wave"];
const GLYPHS = [TrendingUp, ListChecks, Target];

/** Owns the data and where each action leads. Everything visual lives in ./home. */
export const StudentDashboardContent = ({ userEmail }: DashboardContentProps) => {
  const navigate = useNavigate();
  const access = useLaunch();
  const { ownerId, store } = useWorkspaceSession();
  const { subjects: userSubjects, getSubjectColor, isLoading: subjectsLoading } = useUserSubjects();
  const { examProfiles } = useSubjectProfiles();
  const stats = useSubjectProfileStats();
  const drilldown = useStatsDrilldown();
  const [showJoinClass, setShowJoinClass] = useState(false);

  const { data: dash, isLoading: dashLoading, isError, refetch } = useQuery(studentDashboardQuery(ownerId, store?.generation));
  const allExams: ExamWithSubmission[] = useMemo(() => dash?.allExams || [], [dash]);
  const practiceSets: PracticeSetWithProgress[] = useMemo(() => dash?.practiceSets || [], [dash]);

  const classes: ClassItem[] = useMemo(() => {
    if (!access.classes || !dash?.classesRaw) return [];
    return dash.classesRaw.map((g) => {
      const subjectTag =
        classSubjectLabels(g.subjects_covered, userSubjects)[0]?.name || g.name;
      return {
        id: g.id,
        title: g.name,
        teacher: dash.tutorById.get(g.tutorId) || "Tutor",
        students: g.students,
        progress: 0,
        next: "No upcoming work",
        subjectTag,
        accentColor: getSubjectColor(subjectTag),
        motif: MOTIFS[g.index % MOTIFS.length],
        glyph: GLYPHS[g.index % GLYPHS.length],
      };
    });
  }, [dash, getSubjectColor, userSubjects,access.classes]);

  const subjects = useMemo(
    () => buildHomeSubjects({ subjects: userSubjects, profiles: access.curriculum ? examProfiles : examProfiles.filter(eligibleProfile), exams: allExams, practiceSets, classSubjects: classes.map(item => item.subjectTag) }),
    [userSubjects, examProfiles, allExams, practiceSets, classes,access.curriculum]
  );

  if ((dashLoading && !dash) || (subjectsLoading && !userSubjects.length)) return <DashboardSkeleton />;

  const handleOpenExam = (id: string) => {
    const ex = allExams.find((e) => e.id === id);
    navigate(getExamNavigationUrl(id, getExamState(ex?.submission), getMarkingStep(ex?.submission)));
  };
  // The exam history also lists finished exams that are no longer on the dashboard. Those open their review.
  const handleReviewExam = (id: string) => {
    if (allExams.find((e) => e.id === id)?.submission?.status === "in_progress") handleOpenExam(id);
    else navigate(`/exam/${id}/review`);
  };
  const handleStartQuiz = (id: string) => {
    const set = practiceSets.find((p) => p.id === id);
    if (set?.progress?.completed_at) {
      navigate(`/practice-questions/${id}/preview`);
    } else {
      navigate(`/practice-questions/${id}/take`);
    }
  };
  const withQuery = (path: string, values: Record<string, string | null | undefined>) => {
    const query = new URLSearchParams(Object.entries(values).filter((entry): entry is [string, string] => !!entry[1])).toString();
    return query ? `${path}?${query}` : path;
  };

  return (
    <RefreshableList onRefresh={() => refetch()}>
      {isError && <LoadError message="Couldn’t load your dashboard. Your existing content is kept below." onRetry={() => void refetch()} />}
      <StudentHome
        firstName={(dash?.userName || userEmail.split("@")[0]).split(" ")[0]}
        ownerId={ownerId}
        savedOrder={dash?.savedOrder}
        subjects={subjects}
        streak={dash?.currentStreak || 0}
        stats={stats.data}
        statsLoading={stats.loading}
        statsError={!!stats.error && !stats.hasData}
        onRetryStats={() => void stats.refetch()}
        classes={classes}
        announcements={dash?.announcements || []}
        drilldown={drilldown}
        onOpenExam={handleOpenExam}
        onReviewExam={handleReviewExam}
        onOpenQuiz={handleStartQuiz}
        onCreateExam={(subject, profileId) => navigate(withQuery("/upload", { subject, profileId }))}
        onCreateQuiz={(subject, subtopic, profileId) => navigate(withQuery("/create-practice-questions", { source: subtopic && "weak_topics", subject, subtopic, profileId }))}
        onViewLibrary={() => navigate("/my-exams")}
        onAddSubject={() => navigate("/my-subjects")}
        onOpenSubject={(name) => navigate(`/my-subjects/${encodeURIComponent(name)}`)}
        onOpenClass={(id) => navigate(`/my-classes?classId=${id}`)}
        onJoinClass={() => setShowJoinClass(true)}
      />
      {access.classes && <JoinClassModal open={showJoinClass} onOpenChange={setShowJoinClass} onSuccess={() => window.location.reload()} />}
    </RefreshableList>
  );
};
