import { useLaunch } from "@/launch";
import { hasColourClash } from "@/lib/setup-colours";
import { clearOnboardingStatus } from "@/components/OnboardingGuard";
import { setupComplete } from "@/lib/onboarding-status";
import { useWorkspaceQueryScope } from "@/hooks/use-workspace-query-client";
import { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getSafeRedirectFromParams } from "@/lib/safe-redirect";
import { useToast } from "@/hooks/use-toast";
import { toast as sonnerToast } from "sonner";
import { useUserRole } from "@/hooks/useUserRole";
import { useSubjects } from "@/hooks/useSubjects";
import { supabase } from "@/integrations/supabase/client";
import { AccountBar } from "@/components/account/AccountBar";
import { ExamNames } from "@/components/onboarding/setup/ExamNames";
import { SetupSummary } from "@/components/onboarding/setup/SetupSummary";
import { SubjectPicker } from "@/components/onboarding/setup/SubjectPicker";
import TutorOnboarding from "@/components/onboarding/TutorOnboarding";
import { accountDefaults, addSubject, emptySetup, removeSubject, setupRows, subjectRows, type SetupDraft } from "@/lib/account-setup";
import { saveStudyDefaults } from "@/lib/save-study-defaults";
import { subjectLetters } from "@/lib/subject-letters";
import "@/styles/account.css";

type StudentStep = "subjects" | "exams" | "summary";
const STUDENT_STEPS: StudentStep[] = ["subjects", "exams", "summary"];

const Onboarding = () => {
  const [step, setStep] = useState<StudentStep | "tutor" | null>(null);
  const access = useLaunch();
  const [draft, setDraft] = useState<SetupDraft>(access.curriculum ? emptySetup : {...emptySetup,region:"GB",language:"en"});
  const [examAt, setExamAt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [studyError, setStudyError] = useState("");
  const [person, setPerson] = useState({ name: "", email: "" });
  const savedRows = useRef("");
  const [alreadyCompleted, setAlreadyCompleted] = useState(false);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const nextPath = getSafeRedirectFromParams(searchParams, "next", "/dashboard");
  const { toast } = useToast();
  const { client } = useWorkspaceQueryScope();
  const { primaryRole, loading: roleLoading } = useUserRole();
  const { subjects, loading: subjectsLoading, saveUserSubjects } = useSubjects();

  // Tutor step tracking
  const [tutorStep, setTutorStep] = useState(1);

  useEffect(() => {
    const checkAlreadyCompleted = async () => {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) return;

      if (await setupComplete(user.id)) {
        clearOnboardingStatus();
        setAlreadyCompleted(true);
        navigate(nextPath, { replace: true });
      }
    };
    void checkAlreadyCompleted().catch(() => toast({title:"Could not check setup status", variant:"destructive"}));
  }, [navigate, nextPath]);

  useEffect(() => {
    const checkAuth = async () => {
      if (!roleLoading && !alreadyCompleted) {
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (!user) {
          toast({
            title: "Authentication required",
            description: "Please sign in to continue",
            variant: "destructive",
          });
          navigate(`/auth?mode=login&next=${encodeURIComponent("/onboarding?next=" + encodeURIComponent(nextPath))}`, { replace: true });
          return;
        }

        const { first_name, last_name, full_name } = user.user_metadata ?? {};
        setPerson({ name: [first_name, last_name].filter(Boolean).join(" ") || full_name || "", email: user.email ?? "" });

        if (step === null) {
          if (primaryRole === "tutor") {
            setStep("tutor");
          } else {
            setStep("subjects");
          }
        }
      }
    };

    checkAuth();
  }, [primaryRole, roleLoading, step, navigate, toast, alreadyCompleted, nextPath]);

  const letters = useMemo(
    () => subjectLetters([...subjects.map(subject => subject.name), ...draft.subjects.map(subject => subject.name)]),
    [subjects, draft.subjects],
  );

  useEffect(() => { window.scrollTo?.(0, 0); }, [step, examAt]);

  /** Saves the chosen subjects and their colours, unless nothing has changed since the last save. */
  const saveSubjects = async () => {
    const rows = subjectRows(draft);
    const signature = JSON.stringify(rows);
    if (signature === savedRows.current) return true;
    const saved = await saveUserSubjects(rows, primaryRole || "student");
    // The steps already show what was saved, and the message would cover the next button.
    if (saved) { savedRows.current = signature; sonnerToast.dismiss(); }
    return saved;
  };

  const handleSubjectsComplete = async () => {
    if (!draft.subjects.length || saving) return;
    setSaving(true);
    try {
      if (!(await saveSubjects())) return;

      setExamAt(0);
      setStep("exams");
    } finally {
      setSaving(false);
    }
  };

  const handleExamsComplete = async () => {
    if (saving) return;
    setSaving(true);
    setStudyError("");
    try {
      const userId = await saveStudyDefaults(accountDefaults(draft), false);
      const { error } = await supabase.from("user_onboarding_status").upsert(
        { user_id: userId, role: primaryRole || "student", profile_completed: true, last_step: "profile" },
        { onConflict: "user_id,role" },
      );
      if (error) throw error;
      setStep("summary");
    } catch {
      setStudyError("We couldn’t save your study details. Try again or skip this step.");
    } finally {
      setSaving(false);
    }
  };

  const handleFinish = async () => {
    if (hasColourClash(setupRows(draft).map(s => s.subject_color))) {
      toast({title: "Choose more distinct subject colours before finishing.", variant: "destructive"});
      return;
    }
    if (saving) return;
    setSaving(true);
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");
      const {error} = await supabase.rpc("save_setup_subjects", {
        p_role: primaryRole || "student",
        p_finish: true,
        p_subjects: setupRows(draft),
      });
      if (error) throw error;
      clearOnboardingStatus();
      await Promise.all(["workspace-subjects","workspace-profiles"].map(key =>
        client.invalidateQueries({queryKey:[key]})));

      toast({
        title: "Welcome aboard!",
        description: "Your account is all set up. Let's start revising!",
      });

      navigate(nextPath, { replace: true });
    } catch (error) {
      console.error("Error finishing set-up:", error);
      toast({
        title: "Error",
        description: "Failed to finish setting up. Please try again.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const handleTutorComplete = () => {
    clearOnboardingStatus();
    navigate(nextPath, { replace: true });
  };

  if (roleLoading || step === null) {
    return (
      <div className="join-page">
        <AccountBar />
        <main className="join-main"><p className="setup-quiet" role="status">Loading your profile…</p></main>
      </div>
    );
  }

  if (step === "tutor") {
    return (
      <div className="join-page">
        <AccountBar step={{ now: tutorStep, total: 4 }} />
        <main className="join-main"><div className="setup-tutor">
          <TutorOnboarding subjects={subjects} onComplete={handleTutorComplete} currentStep={tutorStep} onStepChange={setTutorStep} />
        </div></main>
      </div>
    );
  }

  return (
    <div className="join-page">
      <AccountBar step={{ now: STUDENT_STEPS.indexOf(step) + 1, total: 3 }} />
      <main className="join-main setup-main" data-step={step}>
        {step === "subjects" && (
          <SubjectPicker subjects={subjects} loading={subjectsLoading} chosen={draft.subjects} letters={letters} saving={saving}
            onAdd={(name, id) => setDraft(current => addSubject(current, name, id))}
            onRemove={name => setDraft(current => removeSubject(current, name))}
            onContinue={handleSubjectsComplete} />
        )}
        {step === "exams" && (
          <ExamNames draft={draft} letters={letters} at={examAt} saving={saving} error={studyError} onChange={setDraft} onMove={setExamAt}
            onBack={() => setStep("subjects")} onSkip={() => setStep("summary")} onContinue={handleExamsComplete} />
        )}
        {step === "summary" && (
          <SetupSummary draft={draft} letters={letters} person={person} saving={saving} onChange={setDraft}
            onEdit={at => { setExamAt(at); setStep("exams"); }} onBack={() => setStep("exams")} onFinish={handleFinish} />
        )}
      </main>
    </div>
  );
};

export default Onboarding;
