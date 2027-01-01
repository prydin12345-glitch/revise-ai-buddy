import { useLaunch } from "@/launch";
import {useCallback as useLaunchCallback} from "react";
import {eligibleProfile} from "../../supabase/functions/_shared/launch-assessments";
import {ukSubject} from "../../supabase/functions/_shared/launch-policy";
import {ukQuizDefaults} from "@/lib/launch-options";
import { generationDefaults } from "@/lib/generation-defaults";
import { practiceMedia } from "../../supabase/functions/_shared/practice-plan";
import { CreditQuote } from "@/components/CreditQuote";
import { useSetupDraft } from "@/hooks/use-setup-draft";
import { SetupDraftNotice } from "@/components/shared/SetupDraftNotice";
import { useEffect, useRef, useState } from "react";
import { getLevelsForBoard, LEVEL_DISPLAY_NAMES } from "@/lib/board-level-mapping";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Sparkles, Upload, Info, Settings2, ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SubjectSelector } from "@/components/dashboard/SubjectSelector";
import { SubtopicSelector, detectBoardFingerprint, type BoardDetectionResult } from "@/components/practice/SubtopicSelector";
import { DifficultySettings } from "@/components/practice/DifficultySettings";
import { ResourceModeSelector, type ResourceMode } from "@/components/practice/ResourceModeSelector";
import { ResourcePackUploader, type ResourcePack } from "@/components/practice/ResourcePackUploader";
import { ResourcePackPreview } from "@/components/practice/ResourcePackPreview";
import { AIResourceGenerator } from "@/components/practice/AIResourceGenerator";
import { Slider } from "@/components/ui/slider";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PracticeSetCompleteModal } from "@/components/practice/PracticeSetCompleteModal";
import { GenerationLoadingScreen } from "@/components/exam/GenerationLoadingScreen";
import { NotesInput } from "@/components/ui/notes-input";
import { useUserSubjects } from "@/hooks/useUserSubjects";
import { useSubjectProfiles } from "@/hooks/useSubjectProfiles";
import { supabase } from "@/integrations/supabase/client";
import { sanitizeNotes, type NotesSanitizationResult } from "@/lib/notes-sanitizer";
import { CurriculumPromptModal, TopicLimitWarning } from "@/components/exam/CurriculumPromptModal";
import { CurriculumTopicBadge } from "@/components/exam/CurriculumTopicBadge";
import { useExamNameValidator } from "@/hooks/useExamNameValidator";
import { useUserPreferences } from "@/hooks/useUserPreferences";
import { profileNeedsSetup, unfinishedProfileMessage } from "../../supabase/functions/_shared/profile-readiness";
import { resolveProfileContext } from "@/lib/profile-context";
import { getBoardDisplayName } from "@/lib/board-scrubber";
import { profileTopicLabel } from "@/lib/profile-topic-presentation";

type QuestionFormat = 'written_only' | 'mcq_only' | 'mixed';

const CreatePracticeQuestions = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { getSubjectColor, subjects: savedSubjects } = useUserSubjects();
  const access = useLaunch();
  const { getProfilesForSubject: allProfiles, getTopicsForSubject: allTopics } = useSubjectProfiles();
  const getProfilesForSubject = useLaunchCallback((name:string) => allProfiles(name).filter(p=>access.curriculum || eligibleProfile(p)),[allProfiles,access.curriculum]);
  const getTopicsForSubject = access.curriculum ? allTopics : () => [];
  const { preferences, loading: prefsLoading } = useUserPreferences();
  
  // Smart profile prompt
  const [showProfilePrompt, setShowProfilePrompt] = useState(false);
  const [selectedProfileId, setSelectedProfileId] = useState<string | null>(null);
  const [profileMaxQuestions, setProfileMaxQuestions] = useState<number | null>(null);
  const [profileTopics, setProfileTopics] = useState<string[]>([]);

  const pollIntervalRef = useRef<number | null>(null);
  const pollTimeoutRef = useRef<number | null>(null);
  const pollInFlightRef = useRef(false);
  const generatingRef = useRef(false);

  // Form state
  const [setName, setSetName] = useState("");
  const nameValidator = useExamNameValidator('practice_question_sets');
  const [notes, setNotes] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [subjectColor, setSubjectColor] = useState("#3b82f6");
  const [selectedSubtopics, setSelectedSubtopics] = useState<string[]>([]);
  const [questionCount, setQuestionCount] = useState(10);
  const [freshQuestions, setFreshQuestions] = useState(false);
  const [difficultyMode, setDifficultyMode] = useState<"fixed" | "increasing" | "mixed">("increasing");
  const [difficultyLevel, setDifficultyLevel] = useState<"easy" | "medium" | "hard">("medium");
  const [exampleFile, setExampleFile] = useState<File | null>(null);
  const [educationalTier, setEducationalTier] = useState("");
  const [examBoard, setExamBoard] = useState("");

  const [customEducationalTier, setCustomEducationalTier] = useState("");
  const [customExamBoard, setCustomExamBoard] = useState("");
  const [notesValidation, setNotesValidation] = useState<NotesSanitizationResult | null>(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // MCQ format state
  const [questionFormat, setQuestionFormat] = useState<QuestionFormat>('written_only');
  const [preferredMcqs, setMcqCount] = useState(5);
  const mcqCount = Math.max(1, Math.min(preferredMcqs, questionCount - 1));

  // Board detection + deep topic scan state
  const [detectedBoard, setDetectedBoard] = useState<BoardDetectionResult | null>(null);
  const [autoExtractedTopics, setAutoExtractedTopics] = useState<string[]>([]);
  const [isScanning, setIsScanning] = useState(false);

  // Resource pack state
  const [resourceMode, setResourceMode] = useState<ResourceMode>('none');
  const [resourcePack, setResourcePack] = useState<ResourcePack | null>(null);

  // Generation states
  const [generating, setGenerating] = useState(false);
  
  const [showGenerationComplete, setShowGenerationComplete] = useState(false);
  const [generatedSetId, setGeneratedSetId] = useState("");
  const [totalQuestionsGenerated, setTotalQuestionsGenerated] = useState(0);

  const clearPolling = () => {
    if (pollIntervalRef.current) {
      window.clearInterval(pollIntervalRef.current);
      pollIntervalRef.current = null;
    }
    if (pollTimeoutRef.current) {
      window.clearTimeout(pollTimeoutRef.current);
      pollTimeoutRef.current = null;
    }
    pollInFlightRef.current = false;
  };

  const stopGenerating = () => {
    clearPolling();
    generatingRef.current = false;
    setGenerating(false);
  };

  useEffect(() => {
    return () => {
      clearPolling();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);



  const selectedProfile = selectedProfileId && selectedProfileId !== 'all_topics'
    ? getProfilesForSubject(subjectId).find(profile => profile.id === selectedProfileId)
    : null;
  const {board:effectiveExamBoard,level:chosenLevel,levels:effectiveLevelOptions} =
    access.curriculum ? generationDefaults(savedSubjects,subjectId,preferences,selectedProfile,examBoard,educationalTier) :
      ukQuizDefaults(savedSubjects,subjectId,preferences,selectedProfile,educationalTier);
  const effectiveEducationalTier = chosenLevel === "other" ? customEducationalTier.trim() : chosenLevel;
  const getTopicLabel = (topic: string) => profileTopicLabel(selectedProfile, topic);

  // Pre-fill from weak topics navigation
  // Deep-link contract from subject pages: ?subject= &subtopic= (legacy &topic=
  // accepted too) &profileId= — any combination prefills the form.
  const prefillSubtopic = searchParams.get("subtopic") ?? searchParams.get("topic");
  const prefillSource = searchParams.get("source");
  const prefillSubject = searchParams.get("subject");
  const prefillProfileId = searchParams.get("profileId");

  useEffect(() => {
    if (!access.curriculum && prefillSubject && !ukSubject(prefillSubject)) return;
    if (!prefillSubject && !prefillSubtopic && !prefillProfileId) return;

    // Step 1: Set subject if provided
    if (prefillSubject && !subjectId) {
      handleSubjectChange(prefillSubject);
    }

    // Step 1b: preselect a profile if the link carried one
    if (prefillProfileId && subjectId) {
      const match = getProfilesForSubject(subjectId).find((pr) => pr.id === prefillProfileId);
      if (match && selectedProfileId !== prefillProfileId) {
        handleSelectProfile(prefillProfileId);
      }
    }

    // Step 2: Set subtopic after a tick so subject loads first
    if (prefillSubtopic && (access.curriculum || !prefillProfileId || selectedProfile)) {
      const timer = setTimeout(() => {
        setSelectedSubtopics((prev) =>
          prev.includes(prefillSubtopic) ? prev : [...prev, prefillSubtopic]
        );
      }, 100);

      // Auto-generate a set name
      if (!setName) {
        setSetName(`${prefillSubtopic} — Targeted Practice`);
      }

      return () => clearTimeout(timer);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillSubtopic, prefillSource, prefillSubject, prefillProfileId, subjectId, selectedProfileId, getProfilesForSubject]);

  const handleSubjectChange = (value: string) => {
    if (value !== subjectId) {
      setSelectedSubtopics([]);
      setAutoExtractedTopics([]);
      setExampleFile(null);
      setDetectedBoard(null);
      setResourcePack(null);
      setResourceMode("none");
    }
    setSubjectId(value);
    setSubjectColor(getSubjectColor(value));
    setSelectedProfileId(null);
    setProfileMaxQuestions(null);
    setProfileTopics([]);
    
    setExamBoard("");
    setEducationalTier("");

    // Check if user has topics/profiles for smart prompt
    const topics = getTopicsForSubject(value);
    const profiles = getProfilesForSubject(value);
    if (profiles.length > 0 || topics.length > 1) {
      setShowProfilePrompt(true);
    }
  };

  const handleSelectProfile = (profileId: string) => {
    const profile = getProfilesForSubject(subjectId).find(p => p.id === profileId);
    if (profile) {
      setSelectedProfileId(profileId);
      setSelectedSubtopics(profile.topics);
      setProfileTopics(profile.topics);
      setProfileMaxQuestions(profile.question_count);



    }
    setShowProfilePrompt(false);
  };

  // Deep Topic Scan: reads text from uploaded PDF and detects board + topics
  const handleExampleFileChange = async (file: File | null) => {
    setExampleFile(file);
    if (!file) {
      setDetectedBoard(null);
      setAutoExtractedTopics([]);
      return;
    }

    setIsScanning(true);
    setDetectedBoard(null);
    setAutoExtractedTopics([]);

    try {
      // Read file as text (best-effort — PDFs may be partially readable)
      const text = await file.text().catch(() => '');
      const scannedText = text.length > 50 ? text : '';

      // Board fingerprint detection (client-side, instant)
      const boardResult = detectBoardFingerprint(scannedText);
      setDetectedBoard(boardResult);

      // If board detected and no examBoard selected yet, set it silently (not aqa default)
      if (boardResult.board && !examBoard) {
        setExamBoard(boardResult.board);
      }

      // Simple keyword topic extraction from text (fallback without server call)
      if (scannedText.length > 100) {
        const topicKeywords = [
          'algebra', 'calculus', 'trigonometry', 'statistics', 'probability',
          'mechanics', 'kinematics', 'forces', 'energy', 'waves', 'optics',
          'electricity', 'magnetism', 'thermodynamics', 'genetics', 'evolution',
          'ecology', 'cell biology', 'organic chemistry', 'inorganic chemistry',
          'economics', 'microeconomics', 'macroeconomics', 'history', 'geography',
          'differentiation', 'integration', 'sequences', 'series', 'matrices',
          'vectors', 'complex numbers', 'logarithms', 'exponentials',
          'quadratics', 'polynomials', 'inequalities', 'coordinate geometry',
        ];
        const found = topicKeywords.filter(kw =>
          scannedText.toLowerCase().includes(kw)
        );
        if (found.length > 0) {
          // Capitalise and limit to 12 topics
          const formatted = found.slice(0, 12).map(t =>
            t.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
          );
          setAutoExtractedTopics(formatted);
        }
      }
    } catch (err) {
      console.error('Deep scan error:', err);
    } finally {
      setIsScanning(false);
    }
  };

  // Compute effective MCQ/written counts
  const effectiveMcqCount = questionFormat === 'mcq_only' ? questionCount : questionFormat === 'mixed' ? mcqCount : 0;
  const effectiveWrittenCount = questionFormat === 'written_only' ? questionCount : questionFormat === 'mixed' ? questionCount - mcqCount : 0;

  const handleGenerate = async () => {
    if (!access.curriculum && (!ukSubject(subjectId) || (selectedProfileId && !selectedProfile) || (prefillProfileId && !getProfilesForSubject(subjectId).some(p=>p.id===prefillProfileId)))) { toast.error("Choose an available UK subject or start a new topic quiz."); return; }
    if (profileNeedsSetup(selectedProfile)) {
      toast.error(unfinishedProfileMessage);
      return;
    }
    if (selectedProfileId && selectedProfileId !== 'all_topics' && !selectedProfile) {
      toast.error("Wait for your saved profile or choose another one."); return;
    }
    // Validation
    if (!setName.trim()) {
      toast.error("Please enter a set name");
      return;
    }

    if (!subjectId) {
      toast.error("Please select a subject");
      return;
    }

    if (selectedSubtopics.length === 0) {
      toast.error("Please select at least one subtopic");
      return;
    }

    if (!effectiveEducationalTier) {
      toast.error("Please select an educational level");
      return;
    }

    if (educationalTier === "other" && !customEducationalTier.trim()) {
      toast.error("Please enter a custom educational level");
      return;
    }

    if (examBoard === "other" && !customExamBoard.trim()) {
      toast.error("Please enter a custom exam board");
      return;
    }

    if (access.resources && resourceMode !== "none" && !resourcePack?.items.length) {
      toast.error("Finish preparing the resource pack or choose standalone questions.");
      return;
    }

    // Check for duplicate name (real-time already shows warning, but double-check)
    if (generatingRef.current || nameValidator.loading) return;
    if (nameValidator.isDuplicate) {
      toast.error("Name already exists. Please choose a different name.");
      return;
    }

    // Validate notes before generation
    if (notes.trim()) {
      const result = sanitizeNotes(notes);
      if (!result.isValid) {
        toast.error(result.blockedReasons[0] || "Please revise your notes");
        return;
      }
    }

    await proceedWithGeneration();
  };

  const proceedWithGeneration = async () => {
    clearPolling();
    generatingRef.current = true;
    setGenerating(true);
    try {
      // Check session first (faster, from cache)
      let { data: { session } } = await supabase.auth.getSession();
      
      // If no session or expired, try to refresh
      if (!session) {
        const { data: refreshData, error: refreshError } = await supabase.auth.refreshSession();
        if (refreshError || !refreshData.session) {
          toast.error("Your session has expired. Please refresh and try again.", {
            action: {
              label: "Refresh",
              onClick: () => window.location.reload(),
            },
            duration: 10000,
          });
          stopGenerating();
          return;
        }
        session = refreshData.session;
      }
      
      const user = session.user;
      if (!user) {
        toast.error("Please log in to generate practice questions.", {
          action: {
            label: "Log In",
            onClick: () => window.location.href = "/auth",
          },
          duration: 10000,
        });
        stopGenerating();
        return;
      }

      // Upload files if provided
      let exampleFileUrl = null;

      if (access.resources && exampleFile) {
        const examplePath = `${user.id}/examples/${crypto.randomUUID()}-${exampleFile.name}`;
        const { error: exampleUploadError } = await supabase.storage
          .from("exam-files")
          .upload(examplePath, exampleFile);
        if (exampleUploadError) throw exampleUploadError;
        exampleFileUrl = examplePath;
      }

      // Resolve board + qualification once, so the row we create already
      // matches what the backend will re-resolve (Profile > Subject > Manual >
      // Preference). The server still re-validates and owns the snapshot.
      const activeProfile = selectedProfileId && selectedProfileId !== 'all_topics'
        ? getProfilesForSubject(subjectId).find((pr) => pr.id === selectedProfileId) ?? null
        : null;
      const generationContext = resolveProfileContext({
        subjectName: subjectId,
        practice: true,
        profile: activeProfile as any,
        subjectExamBoard: effectiveExamBoard,
        manualExamBoard: examBoard === "other" ? customExamBoard.trim() : effectiveExamBoard,
        manualEducationalTier: effectiveEducationalTier,
        preferredExamBoard: access.curriculum ? preferences?.preferred_exam_board : null,
        preferredEducationalLevel: access.curriculum ? preferences?.preferred_educational_level : null,
      });
      if (generationContext.configurationError) throw new Error(generationContext.configurationError);

      // Create practice set record
      const { data: setData, error: setError } = await supabase
        .from("practice_question_sets")
        .insert({
          user_id: user.id,
          subject_id: subjectId,
          set_name: setName.trim(),
          notes: notes || null,
          subtopics: selectedSubtopics,
          question_count: questionCount,
          difficulty_mode: difficultyMode,
          difficulty_level: difficultyLevel,
          specification_file_url: null,
          example_questions_file_url: exampleFileUrl,
          educational_tier: generationContext.educationalTier,
          exam_board: access.curriculum || activeProfile ? generationContext.examBoard : null,
          status: "draft",
          extraction_status: "pending",
          // Graphs and tables are now auto-detected by AI based on context
          ...practiceMedia(selectedSubtopics, notes),
          // Resource pack linking
          resource_pack_id: !access.resources || resourceMode === "none" ? null : resourcePack?.id || null,
          resource_mode: access.resources ? resourceMode : "none",
          // MCQ format settings
          question_format: questionFormat,
          mcq_count: effectiveMcqCount,
          written_count: effectiveWrittenCount,
          // Link back to the exam profile (if a real profile was picked —
          // 'all_topics' is a UI sentinel, not a real profile row).
          profile_id:
            selectedProfileId && selectedProfileId !== 'all_topics'
              ? selectedProfileId
              : null,
        } as any)
        .select()
        .single();

      if (setError) throw setError;

      // The authoritative course snapshot is created by the generation
      // function after it re-reads the OWNED profile. The browser deliberately
      // does NOT write generation_context — a client-written snapshot would be
      // discarded server-side anyway. The quiz difficulty control is not part
      // of the context and can never change the assessment tier.

      setGeneratedSetId(setData.id);

      // Trigger generation
      const { error: genError } = await supabase.functions.invoke(
        "generate-practice-questions",
        {
          body: {
            setId: setData.id,
            forceRefresh: freshQuestions,
          },
        }
      );

      if (genError) {
        // Handle auth errors specifically
        if (genError.message?.includes("JWT") || genError.message?.includes("auth") || genError.message?.includes("401")) {
          toast.error("Your session has expired. Please refresh and try again.", {
            action: {
              label: "Refresh",
              onClick: () => window.location.reload(),
            },
            duration: 10000,
          });
          stopGenerating();
          return;
        }
        throw genError;
      }

      // Poll for completion
      pollIntervalRef.current = window.setInterval(async () => {
        if (!generatingRef.current) return;
        if (pollInFlightRef.current) return;
        pollInFlightRef.current = true;

        try {
          const { data: checkData, error: checkError } = await supabase
            .from("practice_question_sets")
            .select("extraction_status, total_questions_generated, extraction_error")
            .eq("id", setData.id)
            .single();

          if (checkError) throw checkError;
          if (!checkData) return;

          if (checkData.extraction_status === "completed") {
            clearPolling();
            generatingRef.current = false;
            setTotalQuestionsGenerated(checkData.total_questions_generated || 0);
            setGenerating(false);
            setShowGenerationComplete(true);
          } else if (checkData.extraction_status === "failed") {
            clearPolling();
            generatingRef.current = false;
            setGenerating(false);
            toast.error(checkData.extraction_error || "Failed to generate questions. Please try again.");
          }
        } catch (e: any) {
          console.error("Polling error:", e);
          stopGenerating();
          toast.error(
            e?.message ||
              "Lost connection while checking generation status. Please refresh and try again."
          );
        } finally {
          pollInFlightRef.current = false;
        }
      }, 2000);

      // Timeout after 5 minutes
      pollTimeoutRef.current = window.setTimeout(() => {
        if (!generatingRef.current) return;
        clearPolling();
        generatingRef.current = false;
        setGenerating(false);
        toast.error("Generation timed out. Please try again.");
      }, 300000);
    } catch (error: any) {
      console.error("Error generating practice set:", error);
      
      // Better error messaging for common issues
      const errorMessage = error.message?.toLowerCase() || "";
      if (errorMessage.includes("auth") || errorMessage.includes("session") || errorMessage.includes("jwt")) {
        toast.error("Your session has expired. Please refresh and try again.", {
          action: {
            label: "Refresh",
            onClick: () => window.location.reload(),
          },
          duration: 10000,
        });
      } else {
        toast.error(error.message || "Failed to generate practice set");
      }
      stopGenerating();
    }
  };

  const handlePreview = () => {
    setShowGenerationComplete(false);
    navigate(`/practice-questions/${generatedSetId}/preview`);
  };

  const handleSaveToPracticeSets = async () => {
    try {
      if (!generatedSetId) return;

      await supabase
        .from('practice_question_sets')
        .update({ status: 'published' })
        .eq('id', generatedSetId);

      toast.success("Practice set saved successfully!");
      setShowGenerationComplete(false);
      navigate('/quizzes');
    } catch (error: any) {
      console.error("Error saving practice set:", error);
      toast.error(error.message || "Failed to save practice set");
    }
  };

  // Question format display helper
  const formatDisplayLabel = questionFormat === 'written_only' 
    ? 'Written only'
    : questionFormat === 'mcq_only' 
    ? 'Multiple choice only'
    : `Mixed (${mcqCount} MCQ + ${questionCount - mcqCount} written)`;

  const formatOptions = [
    {
      id: 'written_only' as QuestionFormat,
      label: 'Written questions only',
      detail: 'Short answer and extended response questions',
      icon: '✍️',
    },
    {
      id: 'mcq_only' as QuestionFormat,
      label: 'Multiple choice only',
      detail: 'All questions have 4 answer options — good for quick revision',
      icon: '☑️',
    },
    {
      id: 'mixed' as QuestionFormat,
      label: 'Mix of both',
      detail: 'Combination of MCQ and written questions',
      icon: '🔀',
    },
  ];

  const setupDraft = useSetupDraft({
    item: (access.curriculum ? "create-practice:" : "uk-create-practice:") + searchParams.toString(),
    values: { selectedProfileId, profileMaxQuestions, profileTopics, setName, notes, subjectId, subjectColor, selectedSubtopics, questionCount, freshQuestions, difficultyMode, difficultyLevel, educationalTier, examBoard, customEducationalTier, customExamBoard, questionFormat, mcqCount, autoExtractedTopics },
    dirty: !!(setName.trim() || notes.trim() || subjectId),
    enabled: !generating,
    restore: values => {
      setSelectedProfileId(!access.curriculum && values.selectedProfileId==="all_topics" ? null : values.selectedProfileId);
      setProfileMaxQuestions(values.profileMaxQuestions);
      setProfileTopics(values.profileTopics);
      setSetName(values.setName);
      setNotes(values.notes);
      setSubjectId(access.curriculum || ukSubject(values.subjectId) ? values.subjectId : "");
      setSubjectColor(values.subjectColor);
      setSelectedSubtopics(values.selectedSubtopics);
      setQuestionCount(Math.max(2, Math.min(values.questionCount, 25)));
      setFreshQuestions(values.freshQuestions === true);
      setDifficultyMode(values.difficultyMode);
      setDifficultyLevel(values.difficultyLevel);
      setEducationalTier(values.educationalTier);
      setExamBoard(access.curriculum ? values.examBoard : "");
      setExampleFile(null);setResourceMode("none");setResourcePack(null);

      setCustomEducationalTier(values.customEducationalTier);
      setCustomExamBoard(values.customExamBoard);
      setQuestionFormat(values.questionFormat);
      setMcqCount(values.mcqCount);
      setAutoExtractedTopics(access.resources ? values.autoExtractedTopics : []);
      nameValidator.checkName(values.setName);
    },
  });
  const clearSetupDraft = setupDraft.clear;
  useEffect(() => { if (showGenerationComplete) clearSetupDraft(); }, [showGenerationComplete, clearSetupDraft]);

  return (
    <DashboardLayout>
      <div className="container max-w-6xl mx-auto p-6 space-y-8">
        <SetupDraftNotice draft={setupDraft} />
        {/* Weak topics prefill banner */}
        {prefillSource === "weak_topics" && prefillSubtopic && (
          <div className="rounded-lg border border-primary/30 border-l-4 border-l-primary bg-primary/5 p-3 flex items-center justify-between text-sm">
            <div className="text-muted-foreground">
              🎯{" "}
              <span className="text-muted-foreground">Targeted practice: </span>
              {prefillSubject && (
                <>
                  <strong className="text-foreground">{prefillSubject}</strong>
                  <span className="text-muted-foreground mx-1.5">›</span>
                </>
              )}
              <strong className="text-foreground">{getTopicLabel(prefillSubtopic)}</strong>
            </div>
            <button
              onClick={() => {
                setSearchParams({});
                setSelectedSubtopics((prev) => prev.filter((s) => s !== prefillSubtopic));
                setSetName("");
                nameValidator.reset();
                if (prefillSubject) setSubjectId("");
              }}
              className="text-muted-foreground hover:text-foreground text-xs"
            >
              Clear ×
            </button>
          </div>
        )}
        {/* Sticky Header */}
        <div className="flex flex-wrap gap-2 items-center justify-between sticky top-0 z-20 bg-background py-4 border-b -mx-6 px-6 -mt-6 mb-4">
          <div>
            <h1 className="text-3xl font-bold">Create Practice Questions</h1>
            <p className="text-muted-foreground mt-1">
              Generate targeted practice questions for specific subtopics
            </p>
            <CreditQuote action="practice_generation" busy={generating} />
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <Button 
              onClick={handleGenerate} 
              disabled={generating || nameValidator.loading || nameValidator.isDuplicate}
              size="lg"
              style={{ backgroundColor: subjectColor }}
              className="hover:opacity-90"
            >
              <Sparkles className="h-5 w-5 mr-2" />
              Generate
            </Button>
          </div>
        </div>

        {/* Main Form */}
        <div className="grid grid-cols-1 lg:grid-cols-[65%_35%] gap-4 lg:gap-6">
          {/* Left Column - Form Fields */}
          <div className="space-y-4">
            {/* Set Name & Subject */}
            <Card className="p-4 space-y-4">
              <div className="space-y-2">
                <Label htmlFor="set-name">Set Name</Label>
                <Input
                  id="set-name"
                  placeholder="e.g. Sequences Drill Set"
                  value={setName}
                  onChange={(e) => {
                    setSetName(e.target.value);
                    nameValidator.checkName(e.target.value);
                  }}
                  className={nameValidator.isDuplicate ? 'border-destructive focus-visible:ring-destructive' : ''}
                />
                {nameValidator.isDuplicate && (
                  <div className="space-y-1.5">
                    <p className="text-sm text-destructive">A practice set with this name already exists. Please choose a unique name.</p>
                    <div className="flex flex-wrap gap-2">
                      {nameValidator.suggestions.map((s) => (
                        <button
                          key={s}
                          onClick={() => {
                            setSetName(s);
                            nameValidator.checkName(s);
                          }}
                          className="text-xs px-2.5 py-1 rounded-md bg-accent text-accent-foreground hover:bg-accent/80 transition-colors"
                        >
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <Label htmlFor="subject">Subject</Label>
                <SubjectSelector 
                  value={subjectId} 
                  color={subjectColor}
                  onValueChange={handleSubjectChange}
                  onColorChange={setSubjectColor}
                  showLabel={false}
                />
              </div>

              {!access.curriculum && prefillProfileId && subjectId && !getProfilesForSubject(subjectId).some(p=>p.id===prefillProfileId) &&
                <p>Profile unavailable. <a className="underline" href="/create-practice-questions">Start a new topic quiz</a></p>}
              {/* Selected Profile / Curriculum Badge */}
              {selectedProfileId && profileTopics.length > 0 && (() => {
                const profile = selectedProfileId === 'all_topics'
                  ? null
                  : getProfilesForSubject(subjectId).find(p => p.id === selectedProfileId);
                return (
                  <CurriculumTopicBadge
                    profileName={profile?.profile_name || 'All Saved Topics'}
                    topics={profileTopics}
                    getTopicLabel={getTopicLabel}
                    questionCount={questionCount}
                    questionLimit={null}
                    selectedTopics={selectedSubtopics}
                    subjectColor={subjectColor}
                    onRemoveProfile={() => {
                      setSelectedProfileId(null);
                      setProfileMaxQuestions(null);
                      setProfileTopics([]);
                      setSelectedSubtopics([]);
                    }}
                    onActiveTopicsChange={(activeTopics) => {
                      setSelectedSubtopics(current => [...activeTopics,...current.filter(t=>!profileTopics.includes(t))]);
                    }}
                  />
                );
              })()}

              <div className="space-y-2">
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={freshQuestions} onChange={e=>setFreshQuestions(e.target.checked)} />
                  Generate fresh questions, even if an unused quiz matches
                </label>
                <Label htmlFor="notes">Notes (Optional)</Label>
                <NotesInput
                  value={notes}
                  onChange={setNotes}
                  onValidationChange={setNotesValidation}
                  placeholder="Add custom instructions e.g. 'Make it extra hard' or 'Focus on word problems'..."
                />
              </div>
            </Card>

            {/* Subtopic Selector */}
            {subjectId && (
              <Card className="p-4">
                {selectedProfileId && <p className="text-sm text-muted-foreground">These selections also update the profile topics above. Added focus terms narrow the practice within your curriculum.</p>}
                <SubtopicSelector
                  subject={subjectId}
                  selectedSubtopics={selectedSubtopics}
                  getTopicLabel={getTopicLabel}
                  additionalSubtopics={profileTopics}
                  onSubtopicsChange={setSelectedSubtopics}
                  educationalTier={effectiveEducationalTier}
                  examBoard={effectiveExamBoard}
                  autoExtractedTopics={autoExtractedTopics.length > 0 ? autoExtractedTopics : undefined}
                  detectedBoard={detectedBoard}
                  isScanning={isScanning}
                />
              </Card>
            )}

            {/* Difficulty Settings */}
            <DifficultySettings
              mode={difficultyMode}
              level={difficultyLevel}
              onModeChange={setDifficultyMode}
              onLevelChange={setDifficultyLevel}
            />

            {/* Question Format (MCQ Options) */}
            <Card className="p-4 space-y-3">
              <div>
                <p className="text-sm font-semibold text-foreground">Question Format</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Choose how your practice questions are formatted
                </p>
              </div>

              <div className="flex flex-col gap-2">
                {formatOptions.map(option => (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setQuestionFormat(option.id)}
                    className={`flex items-center gap-3 px-3.5 py-2.5 rounded-lg border text-left transition-all ${
                      questionFormat === option.id
                        ? 'bg-primary/10 border-primary'
                        : 'bg-muted/30 border-border hover:border-muted-foreground/30'
                    }`}
                  >
                    <span className="text-lg shrink-0">{option.icon}</span>
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm font-medium ${questionFormat === option.id ? 'text-foreground' : 'text-muted-foreground'}`}>
                        {option.label}
                      </p>
                      <p className="text-xs text-muted-foreground/70 mt-0.5">
                        {option.detail}
                      </p>
                    </div>
                    <div className={`w-4 h-4 rounded-full border-2 shrink-0 flex items-center justify-center transition-all ${
                      questionFormat === option.id ? 'border-primary bg-primary' : 'border-muted-foreground/30'
                    }`}>
                      {questionFormat === option.id && (
                        <span className="text-primary-foreground text-[9px]">✓</span>
                      )}
                    </div>
                  </button>
                ))}
              </div>

              {/* MCQ count slider — only for mixed */}
              {questionFormat === 'mixed' && (
                <div className="pt-3 border-t border-border">
                  <div className="flex justify-between mb-1.5">
                    <span className="text-xs text-muted-foreground">MCQ questions</span>
                    <span className="text-sm font-bold text-primary">{mcqCount}</span>
                  </div>
                  <Slider
                    min={1}
                    max={Math.max(1, questionCount - 1)}
                    step={1}
                    value={[mcqCount]}
                    onValueChange={(v) => setMcqCount(v[0])}
                    className="w-full"
                  />
                  <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
                    <span>1</span>
                    <span>{questionCount - 1} max</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">
                    {mcqCount} MCQ + {questionCount - mcqCount} written = {questionCount} total
                  </p>
                </div>
              )}

              {questionFormat === 'mcq_only' && (
                <div className="pt-3 border-t border-border">
                  <p className="text-xs text-muted-foreground rounded-md bg-muted/50 px-2.5 py-1.5">
                    All {questionCount} questions will be multiple choice
                  </p>
                </div>
              )}
            </Card>

{access.resources && <>
            {/* Resource Mode Selector */}
            <ResourceModeSelector
              value={resourceMode}
              onChange={mode => { if (mode !== resourceMode) setResourcePack(null); setResourceMode(mode); }}
              subjectColor={subjectColor}
            />

            {/* Resource Pack Uploader (when mode is 'uploaded') */}
            {resourceMode === 'uploaded' && (
              <ResourcePackUploader
                subjectId={subjectId}
                educationalTier={effectiveEducationalTier}
                examBoard={effectiveExamBoard}
                onPackReady={setResourcePack}
                onPackCleared={() => setResourcePack(null)}
                currentPack={resourcePack}
                subjectColor={subjectColor}
              />
            )}

            {/* AI Resource Generation (when mode is 'ai_generated') */}
            {resourceMode === 'ai_generated' && !resourcePack && (
              <AIResourceGenerator
                subjectId={subjectId}
                educationalTier={effectiveEducationalTier}
                examBoard={effectiveExamBoard}
                subtopics={selectedSubtopics}
                onPackReady={setResourcePack}
                subjectColor={subjectColor}
              />
            )}

            {/* Resource Pack Preview (when pack is ready) */}
            {resourcePack && resourcePack.items.length > 0 && (
              <Card className="p-4">
                <ResourcePackPreview
                  pack={resourcePack}
                  subjectColor={subjectColor}
                  maxHeight="300px"
                />
              </Card>
            )}

            {/* File Uploads — Example Questions only */}
            <Card className="p-4">
              <Label className="text-sm font-medium mb-3 block">Example Questions (Optional)</Label>
              <div className="space-y-2">
                <input
                  type="file"
                  id="example-file"
                  accept=".pdf"
                  className="hidden"
                  onChange={(e) => handleExampleFileChange(e.target.files?.[0] || null)}
                />
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-full h-16 flex-col gap-2"
                        onClick={() => document.getElementById("example-file")?.click()}
                      >
                        <Upload className="h-5 w-5" />
                        <span className="text-xs text-center">
                          {exampleFile ? exampleFile.name.slice(0, 20) + "..." : "📎 Upload Example Questions PDF"}
                        </span>
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>
                      <p className="text-xs">Upload example questions — AI will scan for topics and board style automatically</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              </div>
            </Card>
</>}

            {/* Educational Level & Exam Board - Mobile */}
            <Card className="p-4 lg:hidden">
              <div className="space-y-4">
                {/* Educational Level */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Label htmlFor="educational-tier-mobile">Educational Level</Label>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger>
                          <Info className="h-3 w-3 text-muted-foreground" />
                        </TooltipTrigger>
                        <TooltipContent>
                          <p className="text-xs">Select the level for this quiz</p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                  <Select disabled={!access.curriculum && !!selectedProfile} value={chosenLevel} onValueChange={setEducationalTier}>
                    <SelectTrigger id="educational-tier-mobile">
                      <SelectValue placeholder="Select level..." />
                    </SelectTrigger>
                    <SelectContent>
                      {effectiveLevelOptions.map((level) => (
                        <SelectItem key={level.id} value={level.id}>{level.label}</SelectItem>
                      ))}
                      {access.curriculum && <SelectItem value="other">Other (Custom)</SelectItem>}
                    </SelectContent>
                  </Select>
                  {access.curriculum && educationalTier === "other" && (
                    <Input
                      placeholder="Enter custom educational level..."
                      value={customEducationalTier}
                      onChange={(e) => setCustomEducationalTier(e.target.value)}
                      className="mt-2"
                    />
                  )}
                </div>

                <p className="text-xs text-muted-foreground">
                  {selectedProfile ? "Uses the selected profile." : "Independent topic practice. No exam board is assumed."}
                </p>
              </div>
            </Card>
          </div>

          {/* Right Column - Summary (Desktop only uses sticky) */}
          <div className="hidden lg:block space-y-6">
            <Card className="p-6 sticky top-24 space-y-6">
              <div>
                <h3 className="text-lg font-semibold mb-4" style={{ color: subjectColor }}>
                  Configuration Summary
                </h3>
                <div className="space-y-3">
                  <div>
                    <p className="text-sm text-muted-foreground">Subject</p>
                    <p className="font-medium">{subjectId || "Not selected"}</p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Topics</p>
                    <p className="font-medium text-sm">
                      {selectedSubtopics.length > 0
                        ? `${selectedSubtopics.length} topic${selectedSubtopics.length > 1 ? 's' : ''} selected`
                        : "None — will cover all topics"}
                    </p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Question Format</p>
                    <p className="font-medium text-sm">{formatDisplayLabel}</p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Total Questions</p>
                    <p className="font-medium">{questionCount} questions</p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Difficulty</p>
                    <p className="font-medium capitalize">
                      {difficultyMode === "increasing"
                        ? "Increasing"
                        : difficultyMode === "mixed"
                        ? "Mixed"
                        : difficultyLevel}
                    </p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Exam Board</p>
                    <p className="font-medium text-sm">
                      {effectiveExamBoard ? getBoardDisplayName(effectiveExamBoard) : "Not set — generic style"}
                    </p>
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Educational Level</p>
                    <p className="font-medium text-sm">
                      {effectiveEducationalTier
                        ? LEVEL_DISPLAY_NAMES[effectiveEducationalTier] ?? effectiveEducationalTier
                        : "Not set"}
                    </p>
                  </div>
{access.resources && <>
                  <div>
                    <p className="text-sm text-muted-foreground">Example Questions</p>
                    <p className="font-medium">{exampleFile ? exampleFile.name.slice(0, 20) + "…" : "None"}</p>
                  </div>
</>}
                </div>
              </div>
              
              {/* Number of Questions Slider */}
              <div className="border-t pt-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Label className="text-sm font-medium">Questions</Label>
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger>
                            <Info className="h-3 w-3 text-muted-foreground" />
                          </TooltipTrigger>
                          <TooltipContent>
                            <p className="text-xs">Choose the exact number of practice questions.</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                    <span className="text-sm font-semibold px-2.5 py-1 rounded-md" style={{ color: subjectColor, backgroundColor: `${subjectColor}1a` }}>
                      {questionCount}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {[
                      { label: 'Quick check', count: 4 },
                      { label: 'Short', count: 6 },
                      { label: 'Standard', count: 10 },
                      { label: 'Full', count: 15 },
                      { label: 'Exam', count: 20 },
                    ].map((p) => {
                      const active = questionCount === p.count;
                      return (
                        <button
                          key={p.label}
                          type="button"
                          onClick={() => setQuestionCount(p.count)}
                          className="text-xs px-2.5 py-1 rounded-md border transition-colors"
                          style={{
                            borderColor: active ? subjectColor : 'hsl(var(--border))',
                            background: active ? subjectColor : 'transparent',
                            color: active ? 'hsl(var(--primary-foreground))' : 'hsl(var(--foreground))',
                          }}
                        >
                          {p.label} ({p.count})
                        </button>
                      );
                    })}
                  </div>

                  <Slider
                    min={2}
                    max={25}
                    step={1}
                    value={[questionCount]}
                    onValueChange={([count]) => setQuestionCount(count)}
                    className="w-full"
                    style={{
                      '--slider-track': 'hsl(var(--muted))',
                      '--slider-range': subjectColor,
                    } as React.CSSProperties}
                  />

                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>2 min</span>
                    <span>Exactly {questionCount} questions</span>
                    <span>{25} max</span>
                  </div>

                  {selectedProfileId && (
                    <p className="text-xs text-muted-foreground mt-1">
                      Questions draw from your selected topics. Extra focus terms stay within the selected curriculum.
                    </p>
                  )}

                  <TopicLimitWarning
                    topicCount={selectedSubtopics.length}
                    questionCount={questionCount}
                    subjectColor={subjectColor}
                  />
                </div>
              </div>

              {/* Educational Level - Desktop */}
              <div className="border-t pt-6 space-y-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Label htmlFor="educational-tier">Educational Level</Label>
                    <TooltipProvider>
                      <Tooltip>
                        <TooltipTrigger>
                          <Info className="h-3 w-3 text-muted-foreground" />
                        </TooltipTrigger>
                        <TooltipContent>
                          <p className="text-xs">Select the level for this quiz</p>
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  </div>
                  <Select disabled={!access.curriculum && !!selectedProfile} value={chosenLevel} onValueChange={setEducationalTier}>
                    <SelectTrigger id="educational-tier">
                      <SelectValue placeholder="Select level..." />
                    </SelectTrigger>
                    <SelectContent>
                      {effectiveLevelOptions.map((level) => (
                        <SelectItem key={level.id} value={level.id}>{level.label}</SelectItem>
                      ))}
                      {access.curriculum && <SelectItem value="other">Other (Custom)</SelectItem>}
                    </SelectContent>
                  </Select>
                  {access.curriculum && educationalTier === "other" && (
                    <Input
                      placeholder="Enter custom educational level..."
                      value={customEducationalTier}
                      onChange={(e) => setCustomEducationalTier(e.target.value)}
                      className="mt-2"
                    />
                  )}
                </div>

                <p className="text-xs text-muted-foreground mt-1">
                  {selectedProfile ? "Uses the selected profile." : "Independent topic practice. No exam board is assumed."}
                </p>
              </div>
            </Card>
          </div>

          {/* Mobile Configuration Summary - Not sticky, appears at bottom */}
          <div className="lg:hidden">
            <Card className="p-4 space-y-4">
              <h3 className="text-lg font-semibold" style={{ color: subjectColor }}>
                Configuration Summary
              </h3>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-muted-foreground">Subject</p>
                  <p className="font-medium">{subjectId || "Not selected"}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Questions</p>
                  <p className="font-medium">{questionCount}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Format</p>
                  <p className="font-medium text-sm">{formatDisplayLabel}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Difficulty</p>
                  <p className="font-medium capitalize">
                    {difficultyMode === "increasing"
                      ? "Increasing"
                      : difficultyMode === "mixed"
                      ? "Mixed"
                      : difficultyLevel}
                  </p>
                </div>
                <div>
                  <p className="text-muted-foreground">Exam Board</p>
                  <p className="font-medium">{effectiveExamBoard ? getBoardDisplayName(effectiveExamBoard) : "Not set"}</p>
                </div>
                <div>
                  <p className="text-muted-foreground">Level</p>
                  <p className="font-medium">
                    {effectiveEducationalTier
                      ? LEVEL_DISPLAY_NAMES[effectiveEducationalTier] ?? effectiveEducationalTier
                      : "Not set"}
                  </p>
                </div>
              </div>
              
              {/* Mobile Questions Slider */}
              <div className="pt-2">
                <div className="flex items-center justify-between mb-2">
                  <Label className="text-sm font-medium">Questions</Label>
                  <span className="text-sm font-semibold px-2.5 py-1 rounded-md" style={{ color: subjectColor, backgroundColor: `${subjectColor}1a` }}>
                    {questionCount}
                  </span>
                </div>
                <Slider
                  min={2}
                  max={25}
                  step={1}
                  value={[questionCount]}
                    onValueChange={([count]) => setQuestionCount(count)}
                  className="w-full"
                  style={{
                    '--slider-track': '#D3D3D3',
                    '--slider-range': subjectColor,
                  } as React.CSSProperties}
                />
              </div>
            </Card>
          </div>
        </div>

        {/* Bottom spacing for mobile */}
        <div className="h-8 lg:hidden" />
      </div>

      {/* Modals */}
      {generating && (
        <GenerationLoadingScreen
          message="Creating your practice questions..."
          subjectColor={subjectColor}
          estimatedTime={30}
          variant="practice"
          title={subjectId}
          questionCount={questionCount}
          topicCount={selectedSubtopics.length}
        />
      )}


      <PracticeSetCompleteModal
        open={showGenerationComplete}
        onOpenChange={setShowGenerationComplete}
        setId={generatedSetId}
        totalQuestions={totalQuestionsGenerated}
        subtopics={selectedSubtopics.map(getTopicLabel)}
        difficulty={difficultyMode}
        subjectColor={subjectColor}
        onPreview={handlePreview}
        onSaveToPracticeSets={handleSaveToPracticeSets}
      />

      {/* Smart Profile Prompt Modal */}
      <CurriculumPromptModal
        open={showProfilePrompt}
        onOpenChange={setShowProfilePrompt}
        subjectName={subjectId}
        subjectColor={subjectColor}
        masterTopics={getTopicsForSubject(subjectId)}
        profiles={getProfilesForSubject(subjectId)}
        onPracticeAll={(topics) => {
          setSelectedProfileId('all_topics');
          setProfileTopics(topics);
          setSelectedSubtopics(topics);
          setShowProfilePrompt(false);
        }}
        onSelectProfile={(profile) => {
          handleSelectProfile(profile.id);
        }}
        onStandardMode={() => {
          setShowProfilePrompt(false);
        }}
      />
    </DashboardLayout>
  );
};

export default CreatePracticeQuestions;
