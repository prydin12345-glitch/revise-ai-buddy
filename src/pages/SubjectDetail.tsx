import { useWorkspaceQueryScope } from "@/hooks/use-workspace-query-client";
import { useQueryClient } from "@tanstack/react-query";
import { refreshDeletedContentCaches } from "@/lib/library-item-cache";
import { NamedDeleteDialog } from "@/components/shared/NamedDeleteDialog";
import { Trash2 } from "lucide-react";
import { useState, useMemo, useRef } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { EditSubjectModal } from "@/lib/EditSubjectModal";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { ArrowLeft, BookOpen, Sparkles, Target, FileText, ListChecks, Activity } from "lucide-react";
import { useUserSubjects } from "@/hooks/useUserSubjects";
import { useSubjectProfiles } from "@/hooks/useSubjectProfiles";
import { useSubjectAverage } from "@/hooks/useSubjectAverage";
import { useTopicPerformance } from "@/hooks/useTopicPerformance";
import { ExamProfileModal } from "@/components/stats/ExamProfileModal";
import { ExamProfileCarousel } from "@/components/subjects/ExamProfileCarousel";
import { ExamProfileList } from "@/components/subjects/ExamProfileList";
import { TopicMasteryGrid } from "@/components/subjects/TopicMasteryGrid";
import { RecentActivityList } from "@/components/subjects/RecentActivityList";
import { getBoardDisplayName } from "@/lib/board-scrubber";
import { buildCustomProfilePayload, type ProfileSaveArgs, type ProfileSaveResult } from "@/lib/custom-profile-save";

const SubjectDetail = () => {
  const { subjectName: raw } = useParams<{ subjectName: string }>();
  const subjectNameParam = raw ? decodeURIComponent(raw) : "";
  const navigate = useNavigate();
  const {store, client} = useWorkspaceQueryScope();
  const app = useQueryClient();

  const { subjects, isLoading: subjectsLoading, refetch: refetchSubjects, deleteSubject } = useUserSubjects();
  const [deleteSubjectOpen, setDeleteSubjectOpen] = useState(false);
  const [editSubjectOpen, setEditSubjectOpen] = useState(false);
  const {
    getTopicsForSubject,
    getProfilesForSubject,
    createProfile,
    updateProfile,
    deleteProfile,
    loading: profilesLoading,
  } = useSubjectProfiles();

  const subject = useMemo(
    () => subjects.find((s) => s.subject_name.toLowerCase() === subjectNameParam.toLowerCase()),
    [subjects, subjectNameParam]
  );

  const { percentage } = useSubjectAverage(subject?.subject_name || "");
  const { getPerformance } = useTopicPerformance(subject?.subject_name || "");

  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<any | null>(null);
  // Keep the draft's initialData stable after a partial create. Its next save
  // must update the inserted row without triggering modal rehydration.
  const createdProfileId = useRef<string | null>(null);

  const topics = subject ? getTopicsForSubject(subject.subject_name) : [];
  const profiles = subject ? getProfilesForSubject(subject.subject_name) : [];
  const topicNames = topics.map((t) => t.topic);

  const weakestTopic = useMemo(() => {
    const scored = topicNames
      .map((t) => {
        const p = getPerformance(t);
        return { topic: t, score: p.percentage, attempts: p.questionsAttempted };
      })
      .filter((t) => t.attempts > 0);
    scored.sort((a, b) => a.score - b.score);
    return scored[0] ?? null;
  }, [topicNames, getPerformance]);

  if (subjectsLoading || profilesLoading) {
    return (
      <DashboardLayout>
        <div className="flex items-center justify-center py-24">
          <div className="w-8 h-8 border-4 border-primary border-t-transparent rounded-full animate-spin" />
        </div>
      </DashboardLayout>
    );
  }

  if (!subject) {
    return (
      <DashboardLayout>
        <div className="p-6 max-w-3xl mx-auto">
          <Card className="p-10 text-center">
            <div className="w-14 h-14 rounded-2xl bg-muted flex items-center justify-center mx-auto mb-4">
              <BookOpen className="w-7 h-7 text-muted-foreground" />
            </div>
            <h2 className="font-semibold text-foreground mb-1">Subject not found</h2>
            <p className="text-sm text-muted-foreground mb-4">
              "{subjectNameParam}" isn't in your subject list.
            </p>
            <Button onClick={() => navigate("/my-subjects")}>Back to subjects</Button>
          </Card>
        </div>
      </DashboardLayout>
    );
  }

  const boardLabel = subject.exam_board ? getBoardDisplayName(subject.exam_board) : null;
  const displayName = (subject as any).custom_name || subject.subject_name;

  const handleOpenCreateProfile = () => {
    createdProfileId.current = null;
    setEditingProfile(null);
    setProfileModalOpen(true);
  };

  const handleSaveProfile = async (...args: ProfileSaveArgs): Promise<ProfileSaveResult> => {
    const advanced = args[5];
    const saveArgs: ProfileSaveArgs = [...args];
    saveArgs[5] = {
      ...advanced,
      examBoard: advanced?.examBoard === undefined ? subject.exam_board ?? null : advanced.examBoard,
    };
    const payload = buildCustomProfilePayload(...saveArgs);
    const profileId = editingProfile?.id ?? createdProfileId.current;
    if (profileId) return updateProfile(profileId, payload);

    const result = await createProfile(subject.subject_name, ...saveArgs);
    if (result.profileId) createdProfileId.current = result.profileId;
    return result;
  };

  return (
    <DashboardLayout>
      <div className="py-6 px-0 md:px-12 lg:px-16 space-y-8 w-full max-w-[1300px] mx-auto">
        {/* Header — back arrow, subject dot, name and board on one row, with the
            subject's vitals as a compact stat cluster on the right instead of
            a middot-joined sentence. */}
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-2 md:gap-y-4 md:pb-5 md:border-b md:border-border">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              to="/my-subjects"
              aria-label="Back to all subjects"
              className="relative flex items-center justify-center w-8 h-8 rounded-lg border border-border text-muted-foreground hover:text-foreground hover:border-border-strong transition-colors shrink-0 before:absolute before:-inset-1.5 before:content-['']"
            >
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <span
              className="w-3 h-3 rounded-full shrink-0"
              style={{ backgroundColor: subject.subject_color }}
              aria-hidden
            />
            <h1 className="text-2xl sm:text-3xl font-bold text-foreground tracking-tight truncate">
              {displayName}
            </h1>
            <button
              onClick={() => setEditSubjectOpen(true)}
              aria-label="Edit subject"
              className="relative p-1.5 rounded-lg text-muted-foreground/60 hover:text-foreground hover:bg-foreground/[0.05] transition-colors shrink-0 before:absolute before:-inset-2 before:content-['']"
            >
              <Pencil className="w-4 h-4" />
            </button>
            <Button type="button" variant="ghost" size="icon" aria-label={`Delete subject ${displayName}`} title={`Delete subject ${displayName}`} onClick={() => setDeleteSubjectOpen(true)} className="text-muted-foreground hover:text-destructive h-11 w-11"><Trash2 className="h-4 w-4" aria-hidden="true" /></Button>
            {boardLabel && (
              <span className="text-11 font-medium px-2 py-0.5 rounded-md bg-primary/10 text-primary border border-primary/20 shrink-0">
                {boardLabel}
              </span>
            )}
          </div>

          <dl className="w-full md:w-auto flex items-center justify-between md:justify-start md:gap-7 rounded-xl border border-border bg-card px-[18px] py-3 md:rounded-none md:border-0 md:bg-transparent md:p-0">
            <div>
              <dt className="text-11 text-muted-foreground">Score</dt>
              <dd className="text-17 font-semibold text-foreground tabular-nums">
                {percentage !== null ? `${percentage}%` : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-11 text-muted-foreground">Topics</dt>
              <dd className="text-17 font-semibold text-foreground tabular-nums">{topics.length}</dd>
            </div>
            <div>
              <dt className="text-11 text-muted-foreground">Profiles</dt>
              <dd className="text-17 font-semibold text-foreground tabular-nums">{profiles.length}</dd>
            </div>
          </dl>
        </div>

        <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_320px] lg:gap-6 lg:items-start space-y-8 lg:space-y-0">
        <div className="space-y-8 min-w-0">
        {/* SECTION 1 — Exam Profiles */}
        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-muted-foreground" />
              <h2 className="text-15 font-semibold text-foreground">Exam Profiles</h2>
              <span className="md:hidden text-xs text-muted-foreground tabular-nums">{profiles.length}</span>
            </div>
            <button
              onClick={handleOpenCreateProfile}
              className="flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] md:min-h-0 rounded-xl bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Build profile for me</span>
            </button>
          </div>

          {profiles.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-card/40 p-10 text-center">
              <FileText className="w-6 h-6 text-muted-foreground/40 mx-auto mb-3" strokeWidth={1.5} />
              <p className="text-13 text-muted-foreground mb-3 max-w-xs mx-auto">
                No exam profiles yet. A profile stores your topics, tier and paper layout for one exam.
              </p>
              <button
                onClick={handleOpenCreateProfile}
                className="text-13 text-primary font-semibold hover:underline"
              >
                Create your first profile
              </button>
            </div>
          ) : (
            <>
              {/* Phones: compact rows, no sideways scroll. */}
              <div className="md:hidden">
                <ExamProfileList
                  profiles={profiles as any[]}
                  subjectName={subject.subject_name}
                  subjectColor={subject.subject_color}
                  onEdit={(profile) => {
                    setEditingProfile(profile);
                    setProfileModalOpen(true);
                  }}
                />
              </div>
              {/* Tablet and up: the card carousel. */}
              <div className="hidden md:block">
                <ExamProfileCarousel
                  profiles={profiles as any[]}
                  subjectName={subject.subject_name}
                  subjectColor={subject.subject_color}
                  onEdit={(profile) => {
                    setEditingProfile(profile);
                    setProfileModalOpen(true);
                  }}
                />
              </div>
            </>
          )}
        </section>
        </div>

        <aside className="space-y-8 lg:sticky lg:top-6">
        {/* SECTION 2 — Topic Mastery */}
        <section className="space-y-4">
          <div>
            <div className="flex items-center gap-2">
              <ListChecks className="w-4 h-4 text-muted-foreground" />
              <h2 className="text-15 font-semibold text-foreground">Topic Performance</h2>
            </div>
            <p className="text-xs text-muted-foreground mt-1 ml-6">
              Across all your exams and practice for {displayName}
            </p>
          </div>

          {weakestTopic && (
            <div className="flex items-start gap-3 rounded-2xl border border-warning/30 bg-warning/5 p-4">
              <div className="w-8 h-8 rounded-lg bg-warning/15 flex items-center justify-center shrink-0">
                <Target className="w-4 h-4 text-warning" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-13 font-semibold text-foreground">
                  Focus area: {weakestTopic.topic}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  Your average on this topic is {Math.round(weakestTopic.score)}%. A targeted practice session could help.
                </div>
              </div>
              <button
                onClick={() =>
                  navigate(
                    `/create-practice-questions?source=weak_topics&subject=${encodeURIComponent(
                      subject.subject_name
                    )}&subtopic=${encodeURIComponent(weakestTopic.topic)}`
                  )
                }
                className="shrink-0 flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-warning text-warning-foreground text-xs font-semibold hover:bg-warning/90 transition-colors whitespace-nowrap"
              >
                Practice now
              </button>
            </div>
          )}

          <TopicMasteryGrid subjectName={subject.subject_name} topics={topicNames} />
        </section>

        {/* SECTION 3 — Recent Activity */}
        <section className="space-y-4">
          <div className="flex items-center gap-2">
            <Activity className="w-4 h-4 text-muted-foreground" />
            <h2 className="text-15 font-semibold text-foreground">Recent Activity</h2>
          </div>
          <RecentActivityList subjectName={subject.subject_name} />
        </section>
        </aside>
        </div>

        <NamedDeleteDialog open={deleteSubjectOpen} onOpenChange={setDeleteSubjectOpen} kind="subject" name={displayName} onConfirm={async name => { const ok = await deleteSubject(subject.id, name); if (ok) navigate("/my-subjects"); return ok; }} onDeleted={() => navigate("/my-subjects")} />
        <EditSubjectModal
          open={editSubjectOpen}
          onOpenChange={setEditSubjectOpen}
          subject={subject as any}
          others={subjects.filter(item => item.id !== subject.id).map(item => ({ name: item.subject_name, colour: item.subject_color }))}
          onSaved={async renamed => {
            if (!renamed) return refetchSubjects();
            await refreshDeletedContentCaches(store, app);
            await Promise.all([client.invalidateQueries(), app.invalidateQueries()]);
            navigate("/my-subjects/" + encodeURIComponent(renamed), {replace:true});
          }}
        />

        <ExamProfileModal
          open={profileModalOpen}
          onOpenChange={(open) => {
            if (!open) createdProfileId.current = null;
            setProfileModalOpen(open);
          }}
          subjectName={subject.subject_name}
          subjectColor={subject.subject_color}
          examBoard={subject.exam_board}
          subjectLevel={subject.educational_tier}
          subjectId={subject.id}
          initialBuilder
          availableTopics={topicNames}
          onSave={handleSaveProfile}
          onDelete={async (id, name) => {
            const ok = await deleteProfile(id, name);
            if (ok) setEditingProfile(null);
            return ok;
          }}
          initialData={editingProfile || undefined}
        />
      </div>
    </DashboardLayout>
  );
};

export default SubjectDetail;
