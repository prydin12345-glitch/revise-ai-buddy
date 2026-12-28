import { useCreditActivity } from "@/hooks/useCreditSummary";
import { CreditQuote } from "@/components/CreditQuote";
import { curriculumId, languageLabel } from "@/lib/curriculum-options";
import { canDeclareNoTier } from "../../../supabase/functions/_shared/profile-template";
import { LanguageField } from "./LanguageField";
import { NamedDeleteDialog } from "@/components/shared/NamedDeleteDialog";
import { useEffect, useRef, useState } from "react";
import { useBuilderAttachments } from "@/hooks/useBuilderAttachments";
import { BuilderAttachments } from "./BuilderAttachments";
import { BuilderEvidenceDetails } from "./BuilderEvidenceDetails";
import { BuilderFollowupQuestions } from "./BuilderFollowupQuestions";
import { ProfileTopicList } from "./ProfileTopicList";
import { AIProfileReview } from "./AIProfileReview";
import { AIProfileSource } from "./AIProfileSource";
import {
  AssessmentProfileChoices,
  AssessmentProfileOptionalDetails,
  AssessmentProfileReadScope,
  AssessmentProfileStepHeading,
  AssessmentProfileSummary,
  AssessmentProfileWizard,
  AssessmentProfileWizardRail,
  type AssessmentProfileStep,
} from "./AssessmentProfileWizard";
import { profileTopicLabel } from "@/lib/profile-topic-presentation";
import { profileReviewError } from "@/lib/profile-review-validation";
import {
  ASSESSMENT_DISCOVERY_VERSION,
  type AssessmentDiscoveryResult,
} from "../../../supabase/functions/_shared/profile-assessment-discovery";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogCancel,
  AlertDialogAction,
} from "@/components/ui/alert-dialog";
import {
  Copy,
  CheckCircle2,
  Clock3,
  BookOpen,
  FileText,
  Pencil,
  LoaderCircle,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  invokeProfileBuilder,
  type BuilderApi,
  type SourceJobView,
  readPendingBuilderJob,
  rememberPendingBuilderJob,
  clearPendingBuilderJob,
} from "@/lib/profile-builder-client";
import {
  approvalCatalogue,
  type ApprovalResult,
} from "../../../supabase/functions/_shared/preset-approval";
import {
  canonical,
  identitySchema,
  templateAchievableMarks,
  templateSectionAchievableMarks,
  templateSchema,
  type ProfileTemplate,
  type TemplateIdentity,
  type SavedTemplateContext,
} from "../../../supabase/functions/_shared/profile-template";
import {
  prepareProfileSave,
  templateFromPreset,
  type BuilderProposal,
} from "../../../supabase/functions/_shared/profile-builder-service";
import { compareEvidenceVersions } from "../../../supabase/functions/_shared/profile-evidence";
import { writtenPracticeNotices } from "../../../supabase/functions/_shared/profile-written-assessment";
import {
  SOURCE_REGISTRY as PROFILE_SOURCE_REGISTRY,
  resolveRegisteredSource,
} from "../../../supabase/functions/_shared/profile-source-registry";
import { ExamlyApprovalBadge } from "./ExamlyApprovalBadge";
import { applyTopicEdit, addProfileTopic, editProfileTopic, removeProfileTopics,
  restoreProfileSourceTopics, restoreProfileTopicState } from "@/lib/profile-topic-edits";
import { isSectionReferenceTopic } from "../../../supabase/functions/_shared/profile-topic-sections";
import {
  builderInitialIdentity,
  builderCourses,
  builderSelectedCourse,
  builderPapers,
  builderNeedsTier,
  builderOffersTier,
  resolveBuilderChoice,
  builderAssessmentLabel,
  BUILDER_BOARDS,
  builderFindAssessment,
  builderAssessmentKind,
  builderBoardLabel,
  builderValidateComponentCode,
} from "@/lib/profile-builder-resolution";
import { ALL_LEVELS } from "@/lib/educational-levels";
import { classifySpecificationVersion } from "../../../supabase/functions/_shared/profile-version-context";
import { isSourceCoursePlaceholder, normaliseSourceIdentity } from "../../../supabase/functions/_shared/profile-builder-identity";

interface Props {
  open: boolean;
  onOpenChange: (value: boolean) => void;
  subjectName: string;
  examBoard?: string | null;
  educationalLevel?: string | null;
  onManual: () => void;
  onDelete?: (profileId: string, confirmationName: string) => Promise<boolean>;
  curriculumRegion?: string | null;
  courseId?: string | null;
  paperId?: string | null;
  assessmentTier?: string | null;
  outputLanguage?: string | null;
  initialMode?: ProfileTemplate["mode"];
  accountId?: string | null;
  initialProfile?: {
    id?: string;
    profile_name: string;
    profile_template?: unknown;
  };
  /** Explicit dependency injection for controlled tests; no browser-global bypass. */
  api?: BuilderApi;
}
const fieldClass =
  "min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-sm";
function Field({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block min-w-0 space-y-1.5">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
const normaliseComponentCode = (value: string) =>
  value.replace(/\s/g, "").toUpperCase();
const validManualCode = (value: string) =>
  /^[A-Z0-9][A-Z0-9/_.-]{1,47}$/.test(value) && /\d/.test(value);
const savedManualCode = (template: ProfileTemplate) => {
  const value = template.designDecisions
    .map((decision) => decision.match(
      /^User-entered component code: ([A-Z0-9/_.-]+) \(not verified from the source\)\.$/,
    )?.[1])
    .find(Boolean) ?? "";
  return validManualCode(value) ? value : "";
};
const uuid = () => crypto.randomUUID();
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
type AssessmentDraft = {
  jobId: string;
  selectedId: string;
  manual: boolean;
  heading: string;
  displayName: string | null;
  courseCode: string | null;
  paperCode: string | null;
  choices: NonNullable<SourceJobView["assessmentChoices"]>;
};
const emptyAssessmentDraft = (): AssessmentDraft => ({
  jobId: "", selectedId: "", manual: false, heading: "", displayName: null, courseCode: null, paperCode: null,
  choices: [],
});
const usesManualAssessment = (draft: AssessmentDraft) => draft.manual || draft.choices.length === 0;
const assessmentSelectionKey = (draft: AssessmentDraft) => canonical({
  assessment: usesManualAssessment(draft) ? draft.heading.trim() : draft.selectedId,
  courseCode: draft.courseCode?.trim() ?? "",
  paperCode: draft.paperCode?.trim() ?? "",
});
const proposalFromContext = (ctx: SavedTemplateContext): BuilderProposal => ({
  proposalVersion: 1,
  promptVersion: 1,
  template: ctx.template,
  origin: ctx.origin,
  evidence: ctx.evidence as BuilderProposal["evidence"],
  evidenceVersion: ctx.evidenceVersion,
  presetId: ctx.presetId,
  profileSettings: null,
});

export function ExamProfileBuilder({
  open,
  onOpenChange,
  subjectName,
  examBoard,
  educationalLevel,
  curriculumRegion,
  courseId,
  paperId,
  assessmentTier,
  outputLanguage,
  initialMode = "full_mock",
  accountId,
  onManual,
  onDelete,
  initialProfile,
  api = invokeProfileBuilder,
}: Props) {
  const [confirmDelete, setConfirmDelete] = useState(false);

  const catalogue = approvalCatalogue();
  const [step, setStep] = useState<"details" | "confirm" | "review">("details");
  const [uploadStep, setUploadStep] = useState<Exclude<AssessmentProfileStep, "review">>("syllabus");
  const [assessmentDraft, setAssessmentDraft] = useState(emptyAssessmentDraft);
  const [editingSourceCourse, setEditingSourceCourse] = useState(false);
  // Keep free-text inputs mounted as details become complete or incomplete.
  const [courseInputLocation, setCourseInputLocation] = useState<"inline" | "details">();
  const confirmedSelection = useRef("");
  const wizardHeading = useRef<string | null>(null);
  const [identity, setIdentity] = useState<TemplateIdentity>(() =>
    builderInitialIdentity({
      subject: subjectName,
      board: examBoard,
      level: educationalLevel,
      region: curriculumRegion,
      courseId,
      paperId,
      tier: assessmentTier, outputLanguage,
    }),
  );
  const [mode, setMode] = useState<ProfileTemplate["mode"]>(initialMode);
  const [changeKnown, setChangeKnown] = useState(false);
  const [editing, setEditing] = useState(false);
  const [presetId, setPresetId] = useState("");
  const [sourceId, setSourceId] = useState("");
  const [sourceUrl, setSourceUrl] = useState("");
  const [sourceChoice, setSourceChoice] = useState<
    "source" | "upload" | "unverified"
  >("source");
  const attachments = useBuilderAttachments({ accountId, subjectName });
  const uploads = attachments.files.map(({ contentType, base64 }) => ({
    contentType,
    base64,
  }));
  const attachmentIds = attachments.files.map((file) => file.id).join(":");
  const [discovery, setDiscovery] = useState<AssessmentDiscoveryResult | null>(
    null,
  );
  const [discoveryBusy, setDiscoveryBusy] = useState(false);
  const [discoveryError, setDiscoveryError] = useState("");
  const [assessmentId, setAssessmentId] = useState("");
  const [assessmentName, setAssessmentName] = useState("");
  const [manualAssessment, setManualAssessment] = useState(false);
  const [componentCode, setComponentCode] = useState("");
  const [codeEdited, setCodeEdited] = useState(false);
  const [confirmedManualCode, setConfirmedManualCode] = useState("");
  const [manualCodeDialogOpen, setManualCodeDialogOpen] = useState(false);
  const manualCodeAccepted = useRef(false);
  // Catalogue defaults describe the current course, not the edition of an
  // uploaded syllabus. Only a deliberate override pins an upload's version.
  const [versionExplicit, setVersionExplicit] = useState(false);
  const [restartOpen, setRestartOpen] = useState(false);
  const [sourceJob, setSourceJob] = useState<SourceJobView | null>(null);
  const [changingClarification, setChangingClarification] = useState(false);
  const [replacingSource, setReplacingSource] = useState(false);
  const [continuingClarification, setContinuingClarification] = useState(false);
  const clarificationPanel = useRef<HTMLDivElement>(null);
  const builderBody = useRef<HTMLDivElement>(null);
  const [pendingJobId, setPendingJobId] = useState<string | null>(null);
  const sourceRequest = useRef<{ payload: string; id: string } | null>(null);
  const [proposal, setProposal] = useState<BuilderProposal | null>(null);
  const [proposalId, setProposalId] = useState("");
  const [template, setTemplate] = useState<ProfileTemplate | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  useCreditActivity(busy);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reviewBaseline, setReviewBaseline] = useState<{ template: ProfileTemplate; name: string } | null>(null);
  const [topicUndo, setTopicUndo] = useState<ProfileTemplate[]>([]);
  const [discardOpen, setDiscardOpen] = useState(false);
  const closeAfterDiscard = useRef(false);
  const isAIReview = step === "review" && !!proposal &&
    ["source_backed_ai", "model_knowledge_ai"].includes(proposal.origin);
  const reviewDirty = !!(isAIReview && template && reviewBaseline &&
    (name !== reviewBaseline.name || canonical(template) !== canonical(reviewBaseline.template)));

  useEffect(() => {
    const panel = clarificationPanel.current,
      body = builderBody.current;
    if (
      !open ||
      busy ||
      !(
        sourceJob?.stage === "needs_details" ||
        (sourceJob?.stage === "failed" && sourceJob.validationIssues?.length)
      ) ||
      !panel ||
      !body
    )
      return;
    panel.focus({ preventScroll: true });
    const padding =
      Number.parseFloat(window.getComputedStyle(body).paddingTop) || 0;
    body.scrollTo?.({
      top: Math.max(
        0,
        body.scrollTop +
          panel.getBoundingClientRect().top -
          body.getBoundingClientRect().top -
          padding,
      ),
      behavior: "auto",
    });
  }, [
    open,
    busy,
    sourceJob?.jobId,
    sourceJob?.stage,
    sourceJob?.revision,
    sourceJob?.validationIssues?.length,
  ]);
  const previousAccount = useRef(accountId);
  const run = useRef(0),
    request = useRef<{ payload: string; id: string } | null>(null),
    duplicateId = useRef<string | null>(null);
  useEffect(() => {
    run.current++;
    setBusy(false);
    setError("");
    setNotice("");
    setReviewBaseline(null);
    setTopicUndo([]);
    setDiscardOpen(false);
    closeAfterDiscard.current = false;
    setEditing(false);
    setSourceJob(null);
    setChangingClarification(false);
    setReplacingSource(false);
    setContinuingClarification(false);
    setVersionExplicit(false);
    setUploadStep("syllabus");
    setAssessmentDraft(emptyAssessmentDraft());
    setEditingSourceCourse(false);
    setCourseInputLocation(undefined);
    confirmedSelection.current = "";
    wizardHeading.current = null;
    setPendingJobId(null);
    sourceRequest.current = null;
    request.current = null;
    duplicateId.current = null;
    if (previousAccount.current !== accountId) {
      previousAccount.current = accountId;
      setProposal(null);
      setProposalId("");
      setTemplate(null);
      setName("");
      setAssessmentId("");
      setAssessmentName("");
      setComponentCode("");
      setConfirmedManualCode("");
      setManualCodeDialogOpen(false);
      setManualAssessment(false);
      setSourceId("");
      setPresetId("");
      setIdentity(builderInitialIdentity({ subject: subjectName }));
      setStep("details");
      onOpenChange(false);
      return;
    }
    if (!open) return;
    setConfirmedManualCode("");
    setManualCodeDialogOpen(false);
    setSourceId("");
    const ctx = initialProfile?.profile_template as
      SavedTemplateContext | undefined;
    if (ctx?.version === 1 && ctx.resolved_by === "server") {
      setSourceChoice("source");
      setVersionExplicit(true);
      setProposal(proposalFromContext(ctx));
      setProposalId(ctx.proposalId ?? "");
      setTemplate(clone(ctx.template));
      setIdentity(ctx.template.identity);
      const selected = builderFindAssessment(
        ctx.template.identity,
        ctx.template.identity.component,
      );
      setAssessmentId(selected?.id ?? "");
      setAssessmentName(selected?.label ?? ctx.template.identity.component);
      const restoredCode = savedManualCode(ctx.template);
      setComponentCode(selected?.componentCode ?? restoredCode);
      setCodeEdited(!!restoredCode && !selected);
      setConfirmedManualCode(restoredCode);
      setManualAssessment(!selected);
      setMode(ctx.template.mode);
      setPresetId(ctx.presetId ?? "");
      setName(initialProfile!.profile_name);
      setReviewBaseline({ template: clone(ctx.template), name: initialProfile!.profile_name });
      setStep("review");
    } else {
      setIdentity(
        builderInitialIdentity({
          subject: subjectName,
          board: examBoard,
          level: educationalLevel,
          region: curriculumRegion,
          courseId,
          paperId,
          tier: assessmentTier, outputLanguage,
        }),
      );
      setMode(initialMode);
      setChangeKnown(false);
      setPresetId("");
      setProposal(null);
      setProposalId("");
      setTemplate(null);
      setName(initialProfile?.profile_name ?? "");
      const seed = builderInitialIdentity({
        subject: subjectName,
        board: examBoard,
        level: educationalLevel,
        region: curriculumRegion,
        courseId,
        paperId,
        tier: assessmentTier, outputLanguage,
      });
      const selected = builderFindAssessment(seed, seed.component);
      setAssessmentId(selected?.id ?? "");
      setAssessmentName(selected?.label ?? seed.component);
      setComponentCode(selected?.componentCode ?? "");
      setCodeEdited(false);
      setManualAssessment(!!seed.component && !selected);
      try {
        const resolved = resolveBuilderChoice(seed, initialMode);
        setIdentity(resolved.identity);
        setPresetId(resolved.presetId);
        setSourceId(resolved.sourceId);
        setSourceChoice(resolved.presetId || resolved.sourceId ? "source" : "upload");
        setStep(resolved.presetId || resolved.sourceId ? "confirm" : "details");
      } catch {
        setSourceChoice("upload");
        setStep("details");
      }
    }
    // Preserve source identity resolved from saved selections.
    if (ctx?.version === 1 && ctx.resolved_by === "server") setSourceId("");
    setSourceUrl("");

    return () => {
      run.current++;
    };
  }, [
    open,
    initialProfile,
    subjectName,
    examBoard,
    educationalLevel,
    curriculumRegion,
    courseId,
    paperId,
    assessmentTier, outputLanguage,
    initialMode,
    accountId,
  ]);
  useEffect(() => {
    const heading = builderBody.current?.querySelector<HTMLElement>("#source-wizard-heading");
    if (!open || sourceChoice !== "upload" || !heading) {
      wizardHeading.current = null;
      return;
    }
    if (wizardHeading.current === uploadStep) return;
    wizardHeading.current = uploadStep;
    heading.focus({ preventScroll: true });
    builderBody.current?.scrollTo?.({ top: 0, behavior: "auto" });
  }, [open, sourceChoice, uploadStep, step, sourceJob?.stage]);
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const generation = run.current;
    void readPendingBuilderJob(subjectName)
      .then((pending) => {
        if (!cancelled && generation === run.current)
          setPendingJobId(pending?.jobId ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, subjectName, accountId]);
  useEffect(() => {
    if (sourceChoice === "upload" && !sourceJob) {
      setDiscoveryBusy(false);
      return;
    }
    if (
      sourceJob?.guidedAssessment ||
      sourceJob?.stage === "ready" ||
      sourceJob?.stage === "complete" ||
      (sourceJob?.stage === "needs_details" && sourceJob.missingItems?.length)
    )
      return;
    if (!open || !attachments.files.length) {
      setDiscovery(null);
      setDiscoveryBusy(false);
      setDiscoveryError("");
      return;
    }
    let cancelled = false;
    const files = attachments.files;
    const recheck = files.some((file) => file.status === "needs_recheck");
    setDiscoveryBusy(true);
    setDiscoveryError("");
    attachments.setStatus("reading");
    void import("@/lib/inspect-profile-attachments")
      .then(({ inspectProfileAttachments }) =>
        inspectProfileAttachments(files, {
          country: identity.country,
          qualification: identity.qualification,
          organisation: identity.organisation,
          subject: subjectName,
          course:
            builderSelectedCourse(identity)?.specificationCode ??
            normaliseSourceIdentity(identity).course,
        }),
      )
      .then((result) => {
        if (cancelled) return;
        setDiscovery(result);
        attachments.setStatus(recheck ? "needs_recheck" : "attached");
      })
      .catch((error) => {
        if (cancelled) return;
        setDiscovery(null);
        setDiscoveryError(
          error instanceof Error
            ? error.message
            : "Could not read assessment names. Your files are still attached.",
        );
        attachments.setStatus("error");
      })
      .finally(() => {
        if (!cancelled) setDiscoveryBusy(false);
      });
    return () => {
      cancelled = true;
    };
    // File bytes are immutable; status-only updates must not repeat parsing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    open,
    accountId,
    subjectName,
    attachmentIds,
    identity.country,
    identity.qualification,
    identity.organisation,
    identity.course,
    sourceChoice,
  ]);
  // Restored files may finish local inspection after the receipt is resumed.
  // Bind its owned identity to one matching option when that result arrives.
  useEffect(() => {
    if (!sourceJob?.identity || !discovery || builderFindAssessment(sourceJob.identity, sourceJob.identity.component)) return;
    const matches = discovery.candidates.filter(candidate =>
      [candidate.componentCode, candidate.label, candidate.canonicalComponent].includes(sourceJob.identity!.component));
    if (matches.length !== 1) return;
    const selected = matches[0];
    setAssessmentId(selected.id);
    setAssessmentName(selected.label);
    setComponentCode(selected.componentCode ?? sourceJob.manualComponentCode?.value ?? "");
    setCodeEdited(!!sourceJob.manualComponentCode && !selected.componentCode);
    setConfirmedManualCode(sourceJob.manualComponentCode?.value ?? "");
    setManualAssessment(false);
  }, [discovery, sourceJob]);
  const closeImmediately = () => {
    run.current++;
    onOpenChange(false);
  };
  const close = () => {
    if (reviewDirty && !busy) { setDiscardOpen(true); return; }
    closeImmediately();
  };
  const invalidatePreview = () => {
    run.current++;
    setBusy(false);
    setProposal(null);
    setProposalId("");
    setTemplate(null);
    setEditing(false);
    setNotice("");
    attachments.markForRecheck();
    setSourceJob(null);
    setChangingClarification(false);
    setReplacingSource(false);
    setContinuingClarification(false);
    if (pendingJobId)
      void clearPendingBuilderJob(subjectName, pendingJobId).catch(() => {});
    setPendingJobId(null);
    sourceRequest.current = null;
    confirmedSelection.current = "";
    setAssessmentDraft(emptyAssessmentDraft());
    setUploadStep("syllabus");
  };
  const changeIdentity = (
    key: keyof TemplateIdentity,
    value: string | null,
  ) => {
    setError("");
    setConfirmedManualCode("");
    setManualCodeDialogOpen(false);
    if (key === "specificationVersion")
      setVersionExplicit(!!value?.trim());
    else if (["organisation", "qualification", "country", "course"].includes(key))
      setVersionExplicit(false);
    setSourceId("");
    invalidatePreview();
    if (["organisation", "qualification", "country", "course"].includes(key)) {
      setAssessmentId("");
      setAssessmentName("");
      setComponentCode("");
      setCodeEdited(false);
      setManualAssessment(false);
    }
    setIdentity((v) => {
      const oldPaper = builderFindAssessment(v, v.component);
      const next = { ...v, [key]: value };
      if (["sourceLanguage", "outputLanguage", "tierApplicability"].includes(key) && !value)
        delete next[key];
      if (["country", "organisation", "qualification", "tier", "course"].includes(key))
        delete next.tierApplicability;
      if (key === "tier" && oldPaper) next.component = oldPaper.id;
      if (["organisation", "qualification", "country"].includes(key)) {
        next.course = "";
        next.component = "";
        next.specificationVersion = "";
        next.tier = null;
      }
      if (key === "qualification") {
        const level = ALL_LEVELS.find(
          (l) =>
            l.id === value ||
            l.label === value ||
            Object.values(l.aliases).includes(value ?? ""),
        );
        next.stage =
          level && ["undergrad", "postgrad", "doctoral"].includes(level.id)
            ? "University"
            : level && !level.id.startsWith("level")
              ? "Other"
              : "Secondary";
        if (
          next.stage === "University" &&
          (BUILDER_BOARDS.some(
            (board) => board.toLowerCase() === next.organisation.toLowerCase(),
          ) ||
            next.organisation.toLowerCase() === "edexcel")
        )
          next.organisation = "";
      }
      if (key === "country") {
        next.educationSystem = value || "";
        const previous = curriculumId(v.country) ?? v.country.trim();
        const current = curriculumId(value) ?? value?.trim();
        if (previous && previous !== current && (curriculumRegion || initialProfile)) {
          next.qualification = "";
          next.organisation = "";
          next.stage = "Secondary";
          delete next.institution;
          delete next.module;
        }
      }
      if (key === "course") {
        next.component = "";
        next.specificationVersion = "";
        next.tier = null;
      }
      if (
        builderSelectedCourse(next)?.tierMode === "untiered"
      )
        next.tier = "not_tiered";
      // Changing level clears the tier; a tier already chosen for this subject
      // comes back when the new level still offers one.
      else if (
        key === "qualification" && !next.tier &&
        (assessmentTier === "foundation" || assessmentTier === "higher") &&
        builderOffersTier(next)
      )
        next.tier = assessmentTier;
      if ((key === "institution" || key === "module") && !value)
        delete next[key];
      return next;
    });
    setPresetId("");
  };
  const choosePreset = (id: string) => {
    setConfirmedManualCode("");
    invalidatePreview();
    setPresetId(id);
    setError("");
    if (!id) return;
    setVersionExplicit(false);
    const p = templateFromPreset(id);
    setIdentity(p.template.identity);
    const selected = builderFindAssessment(
      p.template.identity,
      p.template.identity.component,
    );
    setAssessmentId(selected?.id ?? "");
    setAssessmentName(selected?.label ?? p.template.identity.component);
    setComponentCode(selected?.componentCode ?? "");
    setCodeEdited(false);
    setManualAssessment(!selected);
    setMode(p.template.mode);
    setSourceId("");
    setSourceUrl("");

    setSourceChoice("source");
    if (!name.trim())
      setName(
        p.template.identity.subject + " · " + p.template.identity.component,
      );
  };
  const chooseSource = (id: string) => {
    setConfirmedManualCode("");
    invalidatePreview();
    setSourceId(id);
    setSourceChoice("source");
    setSourceUrl("");
    setPresetId("");

    setError("");
    if (id) {
      setVersionExplicit(false);
      const e = resolveRegisteredSource(id);
      setIdentity(e.identity);
      const selected = builderFindAssessment(e.identity, e.identity.component);
      setAssessmentId(selected?.id ?? "");
      setAssessmentName(selected?.label ?? e.identity.component);
      setComponentCode(selected?.componentCode ?? "");
      setCodeEdited(false);
      setManualAssessment(!selected);
    }
  };
  const readUpload = async (files?: FileList | File[]) => {
    const sourceFollowup =
      replacingSource ||
      (sourceJob?.stage === "needs_details" &&
        sourceJob.missingItems?.[0]?.field === "source");
    const changed = await attachments.selectFiles(files);
    if (!changed) return;
    setConfirmedManualCode("");
    invalidatePreview();
    setReplacingSource(sourceFollowup && !sourceJob?.guidedAssessment);
    setUploadStep("syllabus");
    setAssessmentDraft(emptyAssessmentDraft());
    setStep("details");
    setSourceChoice("upload");
    setSourceId("");
    setSourceUrl("");
    setError("");
  };
  const removeAttachment = (id: string) => {
    setConfirmedManualCode("");
    if (sourceChoice === "upload" && step !== "review") {
      invalidatePreview();
      setUploadStep("syllabus");
      setStep("details");
    }
    attachments.remove(id);
  };
  const clearAttachments = () => {
    setConfirmedManualCode("");
    if (sourceChoice === "upload" && step !== "review") {
      invalidatePreview();
      setUploadStep("syllabus");
      setStep("details");
    }
    attachments.clear();
  };
  const acceptJob = (job: SourceJobView) => {
    setSourceJob(job);
    setPendingJobId(job.jobId);
    setMode(job.mode);
    if (job.guidedAssessment) {
      setSourceChoice("upload");
      if (job.assessmentReview) {
        const choices = job.assessmentChoices ?? [];
        setAssessmentDraft(previous => {
          const current = previous.jobId === job.jobId ? previous : emptyAssessmentDraft();
          const selectable = choices.filter(choice => !choice.nonExamAssessment);
          const selectedId = selectable.some(choice => choice.id === current.selectedId)
            ? current.selectedId : job.suggestedAssessmentId ?? (selectable.length === 1 ? selectable[0].id : "");
          return { ...current, jobId: job.jobId, choices, selectedId };
        });
        setUploadStep("assessment");
        setEditingSourceCourse(false);
        attachments.setStatus("checked");
        setStep("details");
        return;
      }
      const reboundChoice = !usesManualAssessment(assessmentDraft) && job.confirmedAssessmentId &&
        job.confirmedAssessmentId !== assessmentDraft.selectedId;
      if (job.identity && job.assessmentConfirmed && (!assessmentDraft.jobId || reboundChoice)) {
        const choices = job.assessmentChoices ?? [];
        const selected = choices.find(choice => choice.id === job.confirmedAssessmentId) ?? choices.find(choice =>
          [choice.componentCode, choice.canonicalComponent, choice.label].includes(job.identity!.component));
        const resumed = {
          ...emptyAssessmentDraft(), jobId: job.jobId, choices,
          selectedId: selected?.id ?? "", manual: !selected, heading: job.identity.component,
          displayName: job.assessmentName ?? null, courseCode: job.manualCourseCode?.value ?? null,
          paperCode: job.manualComponentCode?.value ?? null,
        };
        setAssessmentDraft(resumed);
        confirmedSelection.current = assessmentSelectionKey(resumed);
      }
      setUploadStep(job.stage === "failed" && job.progress.total <= 1 ? "syllabus" : "read");
    }
    if (
      job.identity &&
      (job.stage === "failed" ||
        job.stage === "ready" ||
        (job.stage === "needs_details" && job.missingItems?.length))
    ) {
      setIdentity(job.identity);
      const selected = builderFindAssessment(
        job.identity,
        job.identity.component,
      );
      const discovered = discovery?.candidates.find(
        (candidate) =>
          candidate.componentCode === job.identity?.component ||
          candidate.label === job.identity?.component ||
          candidate.canonicalComponent === job.identity?.component,
      );
      setAssessmentId(selected?.id ?? discovered?.id ?? "");
      setAssessmentName(
        selected?.label ?? discovered?.label ?? job.identity.component,
      );
      setComponentCode(
        selected?.componentCode ?? discovered?.componentCode ?? job.manualComponentCode?.value ?? "",
      );
      setCodeEdited(!!job.manualComponentCode && !selected?.componentCode && !discovered?.componentCode);
      setConfirmedManualCode(job.manualComponentCode?.value ?? "");
      setManualAssessment(!selected && !discovered);
      setSourceChoice("upload");
    }
    if (job.stage === "ready" && job.identity) {
      attachments.setStatus("checked");
      setIdentity(job.identity);
      setStep("confirm");
    }
    if (job.stage === "complete" && job.proposal && job.proposalId) {
      const next = templateSchema.parse(job.proposal.template);
      prepareProfileSave(job.proposal, next);
      setProposal(job.proposal);
      setProposalId(job.proposalId);
      setTemplate(clone(next));
      setIdentity(next.identity);
      setStep("review");
      setEditing(false);
      const incomingName = name.trim() || job.assessmentName || builderAssessmentLabel(next.identity);
      setName(incomingName);
      setReviewBaseline({ template: clone(next), name: incomingName });
      setTopicUndo([]);
    }
    if (job.stage === "needs_details") {
      setChangingClarification(false);
      setStep("details");
      attachments.setStatus(job.missingItems?.length ? "checked" : "error");
    }
    if (job.stage === "failed") {
      attachments.setStatus("error");
      // The owned job panel already shows the failure and its details.
      setError("");
      setChangingClarification(false);
      setStep("details");
    }
  };
  const advanceJob = async (job: SourceJobView, generation: number) => {
    let current = job;
    for (let count = 0; count < 6; count++) {
      if (generation !== run.current) return;
      acceptJob(current);
      if (
        current.canAdvance === false ||
        !["reading", "identifying", "drafting"].includes(current.stage)
      )
        return;
      const response = await api({
        action: "advance_source",
        jobId: current.jobId,
      });
      if (generation !== run.current) return;
      if (!response.job)
        throw Error(
          "We could not retrieve the source-processing status. Use Resume to check the same request.",
        );
      current = response.job;
    }
    acceptJob(current);
    if (["reading", "identifying", "drafting"].includes(current.stage))
      setNotice(
        "Your source is still processing. Continue this request when you are ready.",
      );
  };
  const submitWizardAssessment = async (job: SourceJobView, draft: AssessmentDraft, generation: number) => {
    const assessment = usesManualAssessment(draft) ? draft.heading.trim() : draft.selectedId;
    if (typeof job.revision !== "number" || job.stage !== "needs_details" || !job.assessmentReview) return;
    const displayName = draft.displayName?.trim() ?? "";
    const courseCode = draft.courseCode?.trim() ?? "";
    const code = normaliseComponentCode(draft.paperCode ?? "");
    const result = await api({
      action: "answer_source",
      jobId: job.jobId,
      revision: job.revision,
      answers: { assessment },
      ...(displayName ? { assessmentName: displayName } : {}),
      ...(courseCode ? { courseCode } : {}),
      ...(code ? { manualComponentCode: { value: code, confirmed: true } } : {}),
    });
    if (generation !== run.current) return;
    if (!result.job) throw Error("No updated assessment was returned. Check progress for this request.");
    if (!result.job.assessmentReview) {
      confirmedSelection.current = assessmentSelectionKey(draft);
      if (displayName || !initialProfile?.id) setName(displayName);
      if (result.job.identity) setIdentity(result.job.identity);
    }
    acceptJob(result.job);
  };
  const prepareSource = async (resolvedIdentity: TemplateIdentity, reviewAssessment = false, previousChoice?: AssessmentDraft) => {
    setReplacingSource(false);
    const payload = {
      action: "prepare_source",
      identity: normaliseSourceIdentity(resolvedIdentity),
      ...(reviewAssessment ? { reviewAssessment: true } : selectedDocument ? { selectedAssessmentId: selectedDocument.id } : {}),
      ...(confirmedManualCode &&
      normaliseComponentCode(effectiveCode) === confirmedManualCode &&
      !selectedPaper?.componentCode && !selectedDocument?.componentCode
        ? { manualComponentCode: { value: confirmedManualCode, confirmed: true } }
        : {}),
      specificationVersionIntent:
        versionExplicit &&
        classifySpecificationVersion(resolvedIdentity.specificationVersion).kind === "explicit"
          ? "explicit"
          : "source",
      mode,
      uploads,
    };
    const signature = canonical(payload);
    if (!sourceRequest.current || sourceRequest.current.payload !== signature)
      sourceRequest.current = { payload: signature, id: uuid() };
    const jobId = sourceRequest.current.id;
    const generation = ++run.current;
    setBusy(true);
    setError("");
    setNotice("");
    attachments.setStatus("reading");
    setPendingJobId(jobId);
    await rememberPendingBuilderJob(subjectName, jobId).catch(() => {});
    if (generation !== run.current) return;
    try {
      const response = await api({ ...payload, requestId: jobId });
      if (generation !== run.current) return;
      if (!response.job)
        throw Error(
          "We could not retrieve the source-processing status. Use Resume to check the same request.",
        );
      setNotice("");
      if (reviewAssessment) {
        acceptJob(response.job);
        if (previousChoice && response.job.assessmentReview && !response.job.assessmentScopeConflict &&
          (usesManualAssessment(previousChoice) || response.job.assessmentChoices?.some(choice => choice.id === previousChoice.selectedId))) {
          const draft = { ...previousChoice, manual: usesManualAssessment(previousChoice), jobId: response.job.jobId, choices: response.job.assessmentChoices ?? [] };
          setAssessmentDraft(draft);
          await submitWizardAssessment(response.job, draft, generation);
        } else if (!response.job.guidedAssessment && response.job.stage === "identifying") {
          setUploadStep("read");
        }
      } else {
        await advanceJob(response.job, generation);
      }
    } catch (e) {
      if (generation === run.current)
        setError(
          e instanceof Error
            ? e.message
            : "Could not read this syllabus. Resume the same request to check its status.",
        );
    } finally {
      if (generation === run.current) setBusy(false);
    }
  };
  const resumeSource = async (advance = false) => {
    const jobId = sourceJob?.jobId ?? pendingJobId;
    if (!jobId) return;
    const generation = ++run.current;
    setBusy(true);
    setError("");
    try {
      const response = await api({ action: "source_status", jobId });
      if (generation !== run.current) return;
      if (!response.job)
        throw Error("No source-processing status was returned.");
      acceptJob(response.job);
      if (advance && response.job.canAdvance !== false)
        await advanceJob(response.job, generation);
    } catch (e) {
      if (generation === run.current)
        setError(
          e instanceof Error
            ? e.message
            : "Could not check this request. Try Resume again.",
        );
    } finally {
      if (generation === run.current) setBusy(false);
    }
  };
  const answerMissing = async (answers: Record<string, string>) => {
    if (
      sourceJob?.stage !== "needs_details" ||
      typeof sourceJob.revision !== "number"
    )
      return;
    const generation = ++run.current;
    setBusy(true);
    setError("");
    setNotice("");
    setContinuingClarification(true);
    try {
      const response = await api({
        action: "answer_source",
        jobId: sourceJob.jobId,
        revision: sourceJob.revision,
        answers,
      });
      if (generation !== run.current) return;
      if (!response.job)
        throw Error(
          "No updated source status was returned. Resume the same request to check its progress.",
        );
      if (response.job.guidedAssessment) acceptJob(response.job);
      else await advanceJob(response.job, generation);
    } catch (e) {
      if (generation === run.current)
        setError(
          e instanceof Error
            ? e.message
            : "Could not check this answer. Your files and completed reading are kept.",
        );
    } finally {
      if (generation === run.current) {
        setBusy(false);
        setContinuingClarification(false);
      }
    }
  };
  const confirmSource = async () => {
    if (!sourceJob?.identity || sourceJob.stage !== "ready") return;
    const generation = ++run.current;
    setBusy(true);
    setError("");
    try {
      const response = await api({
        action: "confirm_source",
        jobId: sourceJob.jobId,
        identity: sourceJob.identity,
        mode: sourceJob.mode,
      });
      if (generation !== run.current) return;
      if (!response.job)
        throw Error(
          "We could not confirm this source. Resume the same request to check its status.",
        );
      await advanceJob(response.job, generation);
    } catch (e) {
      if (generation === run.current)
        setError(
          e instanceof Error
            ? e.message
            : "Could not build this profile. Your saved profiles are unchanged.",
        );
    } finally {
      if (generation === run.current) setBusy(false);
    }
  };
  const checkWizardSource = () => {
    if (!uploads.length) { setError("Add a syllabus or assessment brief first."); return; }
    if (!sourceChoicesReady) { setError("Complete the course details before finding assessments."); return; }
    if (sourceJob?.assessmentReview) {
      if (!editingSourceCourse) { setUploadStep("assessment"); return; }
      invalidatePreview();
    }
    if (sourceJob?.guidedAssessment && ["identifying", "ready", "drafting", "complete"].includes(sourceJob.stage)) {
      setUploadStep("read");
      return;
    }
    setStep("details");
    void prepareSource({
      ...identity,
      component: selectedPaper?.id ?? (identity.component.trim() || "Not verified"),
    }, true);
  };
  const confirmWizardAssessment = async () => {
    if (!sourceJob || busy || sourceJob.assessmentScopeConflict) return;
    const { heading, selectedId } = assessmentDraft;
    const manual = usesManualAssessment(assessmentDraft);
    const displayName = assessmentDraft.displayName?.trim() ?? "";
    const paperCode = assessmentDraft.paperCode ?? "";
    const selected = assessmentDraft.choices.find(choice => choice.id === selectedId);
    if (selected?.nonExamAssessment) return;
    const assessment = manual ? heading.trim() : selected?.id;
    if (!assessment) { setError("Choose an assessment or enter the name shown in your source."); return; }
    const code = normaliseComponentCode(paperCode);
    if (code && (!validManualCode(code) || /[\u0000-\u001f\u007f]/.test(paperCode))) {
      setError("Enter an assessment code using letters, numbers, slashes or hyphens, or leave it blank.");
      return;
    }
    const selectionKey = assessmentSelectionKey(assessmentDraft);
    if (!sourceJob.assessmentReview) {
      if (selectionKey === confirmedSelection.current) {
        if (displayName || !initialProfile?.id) {
          setName(displayName || selected?.label || heading.trim() || builderAssessmentLabel(identity));
        }
        setError("");
        setUploadStep("read");
        return;
      }
      // A different assessment needs its own owned source scope. The file stays attached.
      if (!uploads.length) { setError("Attach the syllabus again to select a different assessment."); return; }
      sourceRequest.current = null;
      const nextComponent = selected?.canonicalComponent ?? selected?.componentCode ?? selected?.label ?? assessment;
      await prepareSource({ ...identity, component: nextComponent, module: undefined }, true, assessmentDraft);
      return;
    }
    if (typeof sourceJob.revision !== "number") return;
    const generation = ++run.current;
    setBusy(true);
    setError("");
    try {
      await submitWizardAssessment(sourceJob, assessmentDraft, generation);
    } catch (error) {
      if (generation === run.current) setError((error as Error).message);
    } finally {
      if (generation === run.current) setBusy(false);
    }
  };
  const identifyWizardAssessment = async () => {
    if (!sourceJob?.canIdentifyAssessment || typeof sourceJob.revision !== "number") return;
    const generation = ++run.current;
    setBusy(true);
    setError("");
    try {
      const result = await api({ action: "identify_source", jobId: sourceJob.jobId, revision: sourceJob.revision });
      if (generation !== run.current) return;
      if (!result.job) throw Error("Check progress to retrieve the assessment suggestions.");
      acceptJob(result.job);
    } catch (error) {
      if (generation === run.current) setError((error as Error).message);
    } finally {
      if (generation === run.current) setBusy(false);
    }
  };
  const readWizardAssessment = async () => {
    if (!sourceJob || busy) return;
    if (sourceJob.stage === "complete" && template && proposalId) { setStep("review"); return; }
    if (sourceJob.stage === "ready") { await confirmSource(); return; }
    if (sourceJob.canAdvance === false && !sourceJob.assessmentReview) { await resumeSource(); return; }
    const generation = ++run.current;
    setBusy(true);
    setError("");
    try {
      await advanceJob(sourceJob, generation);
    } catch (error) {
      if (generation === run.current) setError((error as Error).message);
    } finally {
      if (generation === run.current) setBusy(false);
    }
  };
  const build = async (regenerate = false, useCurrentSource = false) => {
    setError("");
    setNotice("");
    let parsedIdentity: TemplateIdentity;
    try {
      parsedIdentity = identitySchema.parse(identity);
    } catch {
      setError(
        "Check the course choices. Technical details can be reviewed in Advanced details.",
      );
      return;
    }
    const payload: Record<string, unknown> = {
      action: "propose",
      identity: parsedIdentity,
      mode,
    };
    if (regenerate && proposalId && !useCurrentSource) {
      payload.fromProposalId = proposalId;
      payload.unverified = proposal?.origin === "model_knowledge_ai";
    } else if (presetId) payload.presetId = presetId;
    else if (sourceChoice === "unverified") payload.unverified = true;
    else if (sourceChoice === "upload") {
      if (!uploads.length) {
        setError("Choose a syllabus document first.");
        return;
      }
      setStep("details");
      setError(
        "Your attached files need to be checked before building. Choose Read syllabus to continue.",
      );
      return;
    } else if (sourceId) payload.sourceId = sourceId;
    else if (sourceUrl.trim()) payload.sourceUrl = sourceUrl.trim();
    else {
      setError(
        mode === "full_mock"
          ? "Choose a registered source or upload a syllabus for your full paper profile."
          : "Choose a registered source, upload a syllabus, or explicitly choose general practice.",
      );
      return;
    }
    const signature = canonical(payload);
    if (regenerate || !request.current || request.current.payload !== signature)
      request.current = { payload: signature, id: uuid() };
    payload.requestId = request.current.id;
    const generation = ++run.current;
    setBusy(true);
    setSourceJob(null);
    if (presetId && !regenerate) {
      const local = templateFromPreset(presetId);
      setProposal(local);
      setTemplate(clone(local.template));
      setProposalId("");
      setStep("review");
      if (!name.trim())
        setName(builderAssessmentLabel(local.template.identity));
    }
    const pendingId = request.current.id;
    setPendingJobId(pendingId);
    await rememberPendingBuilderJob(subjectName, pendingId).catch(() => {});
    if (generation !== run.current) return;
    try {
      const result = await api(payload);
      if (generation !== run.current) return;
      if (!result.proposal || !result.proposalId)
        throw Error("The builder returned no saved proposal.");
      const t = templateSchema.parse(result.proposal.template);
      prepareProfileSave(result.proposal, t); // Structural/evidence review only; server repeats it.
      setProposal(result.proposal);
      setProposalId(result.proposalId);
      setTemplate(clone(t));
      setStep("review");
      setEditing(false);
      const incomingName = name.trim() ? name : builderAssessmentLabel(t.identity);
      setName(incomingName);
      setReviewBaseline({ template: clone(t), name: incomingName });
      setTopicUndo([]);
    } catch (e) {
      if (generation === run.current)
        setError(
          e instanceof Error ? e.message : "Could not build this profile.",
        );
    } finally {
      if (generation === run.current) setBusy(false);
    }
  };
  const edit = (fn: (value: ProfileTemplate) => void) => {
    if (!template) return;
    const value = clone(template);
    fn(value);
    if (isAIReview && reviewBaseline?.template.mode === "full_mock" && proposal) {
      value.mode = "full_mock";
      try { prepareProfileSave(proposal, value); } catch { value.mode = "custom"; }
    }
    setTemplate(value);
    setError("");
  };
  let validation = "";
  let practiceDefaults: string[] = [];
  let approval: ApprovalResult | null = proposal
    ? { status: "not_approved", entry: null }
    : null;
  if (proposal && template) {
    try {
      approval = prepareProfileSave(proposal, template).approval;
      if (template.mode === "full_mock" && proposal.evidence)
        practiceDefaults = writtenPracticeNotices(proposal.evidence);
    } catch (e) {
      validation = isAIReview ? profileReviewError(e) : e instanceof Error ? e.message : "Invalid template.";
    }
  }
  const restore = () => {
    if (!proposal?.presetId) return;
    try {
      const p = templateFromPreset(proposal.presetId);
      setTemplate(clone(p.template));
      setError("");
      setNotice("Approved settings restored. Save to keep them.");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const save = async () => {
    if (!proposal || !template || validation || !name.trim() || busy) return;
    if (!proposalId) {
      setError(
        "This older built profile has no proposal receipt. Build a fresh reviewed proposal before saving.",
      );
      return;
    }
    const generation = ++run.current;
    setBusy(true);
    setError("");
    try {
      const result = await api({
        action: "save",
        proposalId,
        profileName: name.trim(),
        subjectName,
        ...(initialProfile?.id ? { profileId: initialProfile.id } : {}),
        template,
      });
      if (generation !== run.current) return;
      if (!result.profile) throw Error("Save was not confirmed.");
      window.dispatchEvent(new Event("examly-profiles-updated"));
      const savedReceipt = sourceJob?.jobId ?? pendingJobId ?? proposalId;
      if (savedReceipt)
        void clearPendingBuilderJob(subjectName, savedReceipt).catch(() => {});
      closeImmediately();
    } catch (e) {
      if (generation === run.current) setError((e as Error).message);
    } finally {
      if (generation === run.current) setBusy(false);
    }
  };
  const duplicate = async () => {
    if (!initialProfile?.id || busy) return;
    const generation = ++run.current;
    setBusy(true);
    setError("");
    duplicateId.current ??= uuid();
    try {
      const result = await api({
        action: "duplicate",
        requestId: duplicateId.current,
        profileId: initialProfile.id,
        profileName: (name.trim() || initialProfile.profile_name) + " copy",
      });
      if (generation !== run.current) return;
      if (!result.profile) throw Error("Copy was not confirmed.");
      window.dispatchEvent(new Event("examly-profiles-updated"));
      setNotice(
        "Saved a copy of the stored profile. Unsaved edits were not copied.",
      );
    } catch (e) {
      if (generation === run.current) setError((e as Error).message);
    } finally {
      if (generation === run.current) setBusy(false);
    }
  };
  const evidence = proposal?.evidence;
  let updateSource: string | null = null;
  if (evidence?.documents.some((d) => d.authority === "official_registered")) {
    const registered = PROFILE_SOURCE_REGISTRY.find(
      (s) =>
        s.evidence.identity.course === evidence.identity.course &&
        s.evidence.identity.component === evidence.identity.component,
    );
    if (registered) {
      try {
        const current = resolveRegisteredSource(registered.id);
        if (compareEvidenceVersions(evidence, current).changed)
          updateSource = registered.id;
      } catch {
        /* No automatic changes to saved evidence. */
      }
    }
  }
  const courses = builderCourses(identity),
    selectedCourse = builderSelectedCourse(identity),
    papers = builderPapers(identity);
  const needsTier = builderNeedsTier(identity);
  const selectedPaper = builderFindAssessment(
    identity,
    assessmentId || identity.component,
  );
  const selectedDocument = discovery?.candidates.find(
    (candidate) => candidate.id === assessmentId,
  );
  const assessmentKind = papers.length
    ? builderAssessmentKind(identity)
    : selectedDocument
      ? selectedDocument.kind[0].toUpperCase() + selectedDocument.kind.slice(1)
      : "Assessment";
  const chooseAssessment = (value: string, preserveModule = false) => {
    if (!value || (value !== "__manual" && !papers.some(paper => paper.id === value) &&
      !discovery?.candidates.some(candidate => candidate.id === value))) return;
    setConfirmedManualCode("");
    setManualCodeDialogOpen(false);
    invalidatePreview();
    setError("");
    if (value === "__manual") {
      setManualAssessment(true);
      setAssessmentId("");
      setAssessmentName("");
      setComponentCode("");
      setCodeEdited(false);
      setIdentity((previous) => ({ ...previous, component: "" }));
      return;
    }
    const known = papers.find((paper) => paper.id === value);
    const found = discovery?.candidates.find(
      (candidate) => candidate.id === value,
    );
    setManualAssessment(false);
    setAssessmentId(value);
    setAssessmentName(known?.label ?? found?.label ?? "");
    setComponentCode(known?.componentCode ?? found?.componentCode ?? "");
    setCodeEdited(false);
    setIdentity((previous) => ({
      ...previous,
      ...(found?.courseCode && found.courseCodeReference && isSourceCoursePlaceholder(previous)
        ? { course: found.courseCode } : {}),
      component: known?.id ?? found?.canonicalComponent ?? found?.componentCode ?? found?.label ?? "",
      module: preserveModule ? previous.module : undefined,
    }));
  };
  const chooseSourceRecoveryAssessment = (value: string) => {
    const choice = sourceJob?.assessmentChoices?.find(
      (candidate) => candidate.id === value,
    );
    if (!choice) return;
    const discovered = discovery?.candidates.find(
      (candidate) =>
        candidate.id === choice.id ||
        (choice.componentCode
          ? candidate.componentCode === choice.componentCode
          : candidate.label === choice.label),
    );
    let known = builderFindAssessment(
      identity,
      choice.componentCode || choice.label,
    );
    if (!known && choice.componentCode) {
      const matchingOptions = papers.filter((paper) =>
        paper.requiredOptions?.some(
          (option) =>
            (option.id === identity.module ||
              option.label === identity.module) &&
            option.componentCodes.some(
              (code) =>
                code.replace(/\s/g, "").toLowerCase() ===
                choice.componentCode?.replace(/\s/g, "").toLowerCase(),
            ),
        ),
      );
      if (matchingOptions.length === 1) known = matchingOptions[0];
    }
    if (!known && !choice.componentCode) {
      for (const alias of discovered?.aliases ?? []) {
        known = builderFindAssessment(identity, alias);
        if (known) break;
      }
      const numbered = choice.label.match(/^(Paper|Unit|Component)\s+\d+\b/i);
      if (!known && numbered?.[1].toLowerCase() === choice.kind)
        known = builderFindAssessment(identity, numbered[0]);
    }
    if (papers.length && !known) {
      setError(
        "This assessment does not match your selected course. Check the course or source document.",
      );
      return;
    }
    if (known) {
      chooseAssessment(known.id, selectedPaper?.id === known.id);
    } else {
      const candidate = discovered ?? {
        ...choice,
        canonicalComponent: choice.componentCode ?? choice.label,
        aliases: [
          choice.label,
          ...(choice.componentCode ? [choice.componentCode] : []),
        ],
        references: [],
      };
      invalidatePreview();
      setDiscovery((previous) => ({
        version: ASSESSMENT_DISCOVERY_VERSION,
        candidates: [
          ...(previous?.candidates ?? []).filter(
            (item) => item.id !== candidate.id,
          ),
          candidate,
        ],
        warnings: previous?.warnings ?? [],
        ambiguous: previous?.ambiguous ?? false,
        needsManualEntry: false,
      }));
      setManualAssessment(false);
      setAssessmentId(candidate.id);
      setAssessmentName(candidate.label);
      setComponentCode(candidate.componentCode ?? "");
      setCodeEdited(false);
      setConfirmedManualCode("");
      setIdentity((previous) => ({
        ...previous,
        component: candidate.canonicalComponent ?? candidate.componentCode ?? candidate.label,
        module:
          previous.component === (candidate.canonicalComponent ?? candidate.componentCode ?? candidate.label)
            ? previous.module
            : undefined,
      }));
      setError("");
    }
    setSourceChoice("upload");
    setStep("details");
  };
  const effectiveCode = codeEdited
    ? componentCode
    : (selectedPaper?.componentCode ??
      selectedDocument?.componentCode ??
      componentCode);
  const enteredCode = normaliseComponentCode(effectiveCode);
  const manualCodeAllowed = sourceChoice === "upload" && attachments.files.length > 0 &&
    !selectedPaper && !selectedDocument?.componentCode &&
    (!!selectedDocument || manualAssessment);
  const codeError = /[\u0000-\u001f\u007f]/.test(effectiveCode)
    ? "Enter the component code without line breaks or control characters."
    : enteredCode
    ? selectedPaper
      ? builderValidateComponentCode(identity, selectedPaper.id, effectiveCode)
      : selectedDocument?.componentCode && enteredCode !== normaliseComponentCode(selectedDocument.componentCode)
        ? "This code does not match the selected assessment in your source. Choose the matching assessment or restore its code."
        : !selectedDocument && !manualAssessment
          ? "Choose the assessment before changing its technical code."
          : !selectedPaper && !selectedDocument?.componentCode && !manualCodeAllowed
            ? "Attach a syllabus to save a manual component reference."
          : manualCodeAllowed && !validManualCode(enteredCode)
            ? "Enter a component code using letters, numbers, slashes or hyphens."
            : manualCodeAllowed && enteredCode !== confirmedManualCode
              ? "Confirm this manually entered code before continuing."
              : null
    : null;
  const confirmationLabel = builderAssessmentLabel({
    ...identity,
    component: selectedPaper?.id ?? (assessmentName || identity.component),
  });
  const sourceChoicesReady =
    !!identity.qualification &&
    !!identity.country &&
    !!identity.organisation &&
    (editingSourceCourse || courses.length <= 1 || !!selectedCourse);

  let resolution: ReturnType<typeof resolveBuilderChoice> | null = null;
  try {
    resolution = resolveBuilderChoice(identity, mode);
  } catch {
    /* Missing choices stay visible. */
  }
  const exactPreset = resolution?.presetId || presetId;
  const exactSource = resolution?.sourceId || sourceId;
  const needEvidence = !exactPreset && !exactSource;
  const reviewChoice = () => {
    try {
      if (attachments.busy || discoveryBusy)
        throw Error(
          "Wait for your attached files to finish reading before continuing.",
        );
      if (!identity.qualification.trim())
        throw Error("Choose your educational level.");
      if (!identity.organisation.trim())
        throw Error(
          identity.stage === "University"
            ? "Which institution runs your course?"
            : "Which exam board do you study?",
        );
      if (courses.length > 1 && !selectedCourse)
        throw Error(
          "Choose which course you study; we won’t guess between course variants.",
        );
      if (!identity.country.trim())
        throw Error("Which country or education system is your course in?");
      if (codeError) throw Error(codeError);
      if (
        !papers.length &&
        !selectedDocument &&
        !manualAssessment &&
        !sourceJob
      )
        throw Error(
          "Choose an assessment found in your syllabus, or explicitly enter a name manually.",
        );
      if (manualAssessment && !assessmentName.trim())
        throw Error("Enter the assessment name from your syllabus.");
      if (
        sourceJob?.stage === "ready" &&
        sourceJob.identity &&
        canonical(sourceJob.identity) === canonical(identity) &&
        sourceJob.mode === mode
      ) {
        setError("");
        setStep("confirm");
        return;
      }
      const requested = {
        ...identity,
        component: selectedPaper?.id ?? identity.component,
      };
      const resolved = resolveBuilderChoice(requested, mode);
      const hasEvidence =
        resolved.presetId ||
        resolved.sourceId ||
        sourceId ||
        sourceUrl.trim() ||
        (sourceChoice === "upload" && uploads.length);
      if (!hasEvidence && sourceChoice !== "unverified")
        throw Error(
          "Add your syllabus or assessment brief so we can identify this assessment.",
        );
      if (
        !resolved.presetId &&
        sourceChoice === "unverified" &&
        mode === "full_mock"
      )
        throw Error(
          "Add your syllabus or assessment brief to build a full paper profile.",
        );
      if (!resolved.presetId && sourceChoice === "upload") {
        void prepareSource({
          ...resolved.identity,
          // A date hint belongs to this request's source context. It must not
          // become an exact catalogue version or be lost on source resolution.
          specificationVersion:
            classifySpecificationVersion(identity.specificationVersion).kind ===
            "timeline"
              ? identity.specificationVersion
              : resolved.identity.specificationVersion,
        });
        return;
      }
      setIdentity(resolved.identity);
      setPresetId(resolved.presetId);
      if (resolved.presetId) setSourceChoice("source");
      setSourceId(resolved.sourceId || sourceId);
      setError("");
      setStep("confirm");
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const select = (
    value: string,
    onChange: (v: string) => void,
    options: [string, string][],
    label: string,
    disablePlaceholder = false,
  ) => (
    <select
      aria-label={label}
      className={fieldClass}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    >
      {options.map(([id, text]) => (
        <option key={id} value={id} disabled={disablePlaceholder && !id}>
          {text}
        </option>
      ))}
    </select>
  );
  const courseFields = (showAll: boolean) => (
    <>
      {(!identity.qualification ||
        !educationalLevel ||
        showAll) && (
        <Field label="Educational level">
          {identity.country && curriculumId(identity.country) !== "GB" ? (
            <Input aria-label="Educational level" maxLength={180}
              value={identity.qualification} placeholder="Qualification or level"
              onChange={event => changeIdentity("qualification", event.target.value)} />
          ) : select(
            identity.qualification,
            (v) => changeIdentity("qualification", v),
            [
              ["", "Choose your level"],
              ["GCSE", "GCSE"],
              ["A-level", "A Level"],
              ...(identity.qualification && !["A-level", "GCSE"].includes(identity.qualification) &&
                !ALL_LEVELS.some(l => l.label === identity.qualification)
                  ? [[identity.qualification, identity.qualification] as [string, string]] : []),
              ...ALL_LEVELS.filter(
                (l) =>
                  !["level2", "level3", "other"].includes(l.id),
              ).map((l) => [l.label, l.label] as [string, string]),
            ],
            "Educational level",
          )}
        </Field>
      )}
      {(!identity.country || !curriculumRegion || showAll) && (
        <Field label="Country or education system">
          <Input
            aria-label="Country or education system"
            value={identity.country}
            onChange={(e) =>
              changeIdentity("country", e.target.value)
            }
            placeholder="e.g. UK, US, IB"
          />
        </Field>
      )}
      {(!identity.organisation || !examBoard || showAll) && (
        <Field
          label={
            identity.stage === "University"
              ? "Institution"
              : "Exam board"
          }
        >
          {identity.stage === "University" ||
          curriculumId(identity.country) !== "GB" ? (
            <Input
              aria-label="Institution or exam board"
              value={identity.organisation}
              onChange={(e) =>
                changeIdentity("organisation", e.target.value)
              }
              placeholder="Your institution or awarding organisation"
            />
          ) : (
            select(
              identity.organisation,
              (v) => changeIdentity("organisation", v),
              [
                ["", "Choose your board"],
                ...Array.from(
                  new Set([
                    ...BUILDER_BOARDS,
                    ...(identity.organisation
                      ? [identity.organisation]
                      : []),
                  ]),
                ).map((b) => [b, b] as [string, string]),
              ],
              "Exam board",
            )
          )}
        </Field>
      )}
      {courses.length > 1 &&
        (!selectedCourse || !courseId || showAll) && (
          <Field label="Which course do you study?">
            {select(
              selectedCourse?.id ?? "",
              (v) =>
                changeIdentity(
                  "course",
                  courses.find((c) => c.id === v)
                    ?.specificationCode ?? v,
                ),
              [
                ["", "Choose your course"],
                ...courses.map(
                  (c) =>
                    [
                      c.id,
                      c.label.replace(
                        /\s*\((?:7402|1BI0|J247|J257)\)/g,
                        "",
                      ),
                    ] as [string, string],
                ),
              ],
              "Course variant",
            )}
          </Field>
        )}
    </>
  );
  const tierField = builderOffersTier(identity) && (
    <Field label="Tier">
      {select(identity.tier ?? "", value => changeIdentity("tier", value || null), [
        ["", "Resolve from syllabus"], ["foundation", "Foundation"], ["higher", "Higher"],
      ], "Tier")}
    </Field>
  );
  const missingItems =
    sourceJob?.stage === "needs_details" &&
    !sourceJob.assessmentReview &&
    !sourceJob.assessmentUnsupported &&
    typeof sourceJob.revision === "number"
      ? (sourceJob.missingItems ?? [])
      : [];
  const focusedFollowup =
    !changingClarification && (missingItems.length > 0 || replacingSource);
  const hideKnownForm = focusedFollowup || continuingClarification;
  const focusedSource =
    focusedFollowup && (replacingSource || missingItems[0]?.field === "source");
  const summaryIdentity = sourceJob?.identity ?? identity;
  const clarificationItems = replacingSource
    ? [
        {
          field: "source",
          question: "Choose a readable specification or assessment brief.",
        },
      ]
    : missingItems;
  const legacyRunning =
    sourceJob?.canAdvance === false && sourceJob.stage === "drafting";
  const unfinishedSource =
    step !== "review" &&
    !!(sourceJob || pendingJobId) &&
    (sourceJob?.stage !== "ready" || !!error);
  const blockingSource =
    step !== "review" &&
    (sourceJob?.stage === "failed" ||
      (sourceJob?.stage === "needs_details" && !sourceJob.assessmentReview && !sourceJob.assessmentUnsupported) ||
      (!!error && !!(sourceJob || pendingJobId)));
  const topicSource = proposal?.evidence?.facts.topics ?? null;
  const safeTopicMode = (next: ProfileTemplate) => {
    if (next.mode === "full_mock" && proposal) {
      try { prepareProfileSave(proposal, next); } catch { next.mode = "custom"; }
    }
    return next;
  };
  const changeTopics = (change: (current: ProfileTemplate) => ProfileTemplate) => {
    if (!template || busy) return;
    try {
      const next = safeTopicMode(change(template));
      if (canonical(next) === canonical(template)) return;
      setTopicUndo(previous => [...previous.slice(-9), clone(template)]);
      setTemplate(next);
      setError("");
    } catch (error) { setError(error instanceof Error ? error.message : "Could not update this subtopic."); }
  };
  const undoTopics = () => {
    const previous = topicUndo.at(-1);
    if (!template || !previous || busy) return;
    setTemplate(safeTopicMode(restoreProfileTopicState(template, previous)));
    setTopicUndo(history => history.slice(0, -1));
    setError("");
  };
  const restoreSourceTopics = () => changeTopics(current => {
    if (!topicSource || !reviewBaseline) return current;
    const restored = restoreProfileSourceTopics(current, topicSource, reviewBaseline.template);
    if (reviewBaseline.template.mode === "full_mock") restored.mode = "full_mock";
    return restored;
  });
  const discardReview = () => {
    if (!reviewBaseline || busy) return;
    setTemplate(clone(reviewBaseline.template));
    setName(reviewBaseline.name);
    setTopicUndo([]);
    setError("");
  };
  const questionNumber = (sectionIndex: number, groupIndex: number) =>
    (template?.sections.slice(0, sectionIndex).reduce((sum, section) => sum + section.groups.length, 0) ?? 0) + groupIndex + 1;
  const choiceTemplate = template?.sections.some(section =>
    section.answerCount !== undefined && section.answerCount < section.groups.length);
  const layoutMarks = choiceTemplate && template ? templateAchievableMarks(template) : null;
  const paperStructure = template ? (
                    <fieldset disabled={busy || (!isAIReview && !editing)} className="space-y-5">
                      <Field label="Calculator">
                        {select(
                          template.calculator,
                          (v) =>
                            edit((t) => {
                              t.calculator = v as ProfileTemplate["calculator"];
                            }),
                          [
                            ["allowed", "Allowed"],
                            ["not_allowed", "Not allowed"],
                            ["unknown", "Unknown"],
                          ],
                          "Calculator",
                        )}
                      </Field>
                      <section className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h2 className="font-serif text-lg">
                            Paper structure
                          </h2>
                          <span className="text-xs text-muted-foreground">
                            Examly layout choices
                          </span>
                        </div>
                        {template.sections.map((section, si) => (
                          <div key={section.id} className="space-y-2">
                            <h3 className="text-sm font-semibold">
                              {section.title}
                            </h3>
                            {section.answerCount !== undefined && section.answerCount < section.groups.length && (
                              <p className="text-xs text-muted-foreground">
                                Answer {section.answerCount} of {section.groups.length} questions
                                {templateSectionAchievableMarks(section) !== null && ` · ${templateSectionAchievableMarks(section)} marks`}
                              </p>
                            )}
                            {section.groups.map((group, gi) => (
                              <details
                                key={group.id}
                                className="rounded-lg border border-border bg-card"
                              >
                                <summary className="min-h-11 cursor-pointer px-3 py-3 text-sm">
                                  Question {questionNumber(si, gi)} · {group.parts.length}{" "}
                                  {group.parts.length === 1 ? "part" : "parts"}{" "}
                                  ·{" "}
                                  {group.parts.reduce((n, p) => n + p.marks, 0)}{" "}
                                  marks
                                </summary>
                                <div className="space-y-3 border-t border-border p-3">
                                  {group.parts.map((part, pi) => (
                                    <div
                                      key={part.id}
                                      className="space-y-2 rounded-md bg-muted/30 p-3"
                                    >
                                      <div className="flex items-center justify-between">
                                        <span className="text-xs font-semibold">
                                          Part {String.fromCharCode(97 + pi)}
                                        </span>
                                        {group.parts.length > 1 && (
                                          <Button
                                            size="sm"
                                            variant="ghost"
                                            aria-label={`Remove part ${questionNumber(si, gi)}${String.fromCharCode(97 + pi)}`}
                                            onClick={() =>
                                              edit((t) => {
                                                t.sections[si].groups[
                                                  gi
                                                ].parts.splice(pi, 1);
                                              })
                                            }
                                          >
                                            Remove
                                          </Button>
                                        )}
                                      </div>
                                      <div className="grid gap-2 sm:grid-cols-2">
                                        <Field label="Topic">
                                          {select(
                                            part.topic,
                                            (v) =>
                                              edit((t) => {
                                                t.sections[si].groups[gi].parts[
                                                  pi
                                                ].topic = v;
                                              }),
                                            template.topics.map((t) => [t, profileTopicLabel(template, t)]),
                                            `Topic ${questionNumber(si, gi)}${String.fromCharCode(97 + pi)}`,
                                          )}
                                        </Field>
                                        <Field label="Marks">
                                          <Input
                                            aria-label={`Marks ${questionNumber(si, gi)}${String.fromCharCode(97 + pi)}`}
                                            type="number"
                                            min={1}
                                            max={30}
                                            value={part.marks}
                                            onChange={(e) =>
                                              edit((t) => {
                                                t.sections[si].groups[gi].parts[
                                                  pi
                                                ].marks = Number(
                                                  e.target.value,
                                                );
                                              })
                                            }
                                          />
                                        </Field>
                                        <Field label="Response">
                                          {select(
                                            part.mcqStyle ?? part.response,
                                            (v) =>
                                              edit((t) => {
                                                const target = t.sections[si].groups[gi].parts[pi];
                                                if (v === "true_false") {
                                                  target.response = "mcq_single";
                                                  target.mcqStyle = "true_false";
                                                } else {
                                                  target.response = v as typeof part.response;
                                                  delete target.mcqStyle;
                                                }
                                              }),
                                            [
                                              ["mcq_single", "Tick one box"],
                                              ["true_false", "True or false"],
                                              ["short_answer", "Short answer"],
                                              [
                                                "long_form",
                                                "Extended response",
                                              ],
                                            ],
                                            `Response ${questionNumber(si, gi)}${String.fromCharCode(97 + pi)}`,
                                          )}
                                        </Field>
                                        <Field label="Resource">
                                          {select(
                                            part.resource,
                                            (v) =>
                                              edit((t) => {
                                                t.sections[si].groups[gi].parts[
                                                  pi
                                                ].resource =
                                                  v as typeof part.resource;
                                              }),
                                            [
                                              ["none", "No resource"],
                                              ["data_table", "Data table"],
                                              ["graph", "Graph"],
                                              [
                                                "diagram",
                                                "Reviewed diagram (adapter required)",
                                              ],
                                              [
                                                "passage",
                                                "Reviewed passage (adapter required)",
                                              ],
                                            ],
                                            `Resource ${questionNumber(si, gi)}${String.fromCharCode(97 + pi)}`,
                                          )}
                                        </Field>
                                      </div>
                                    </div>
                                  ))}
                                  <div className="flex flex-wrap gap-2">
                                    <Button
                                      variant="outline"
                                      size="sm"
                                      disabled={group.parts.length >= 10}
                                      onClick={() =>
                                        edit((t) => {
                                          t.sections[si].groups[gi].parts.push({
                                            id: uuid(),
                                            topic: t.topics[0],
                                            marks: 1,
                                            response: "short_answer",
                                            demand: "AO1",
                                            resource: "none",
                                          });
                                        })
                                      }
                                    >
                                      Add part
                                    </Button>
                                    {section.groups.length > 1 && (
                                      <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() =>
                                          edit((t) => {
                                            t.sections[si].groups.splice(gi, 1);
                                          })
                                        }
                                      >
                                        Remove question
                                      </Button>
                                    )}
                                  </div>
                                </div>
                              </details>
                            ))}
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() =>
                                edit((t) => {
                                  t.sections[si].groups.push({
                                    id: uuid(),
                                    parts: [
                                      {
                                        id: uuid(),
                                        topic: t.topics[0],
                                        marks: 1,
                                        response: "short_answer",
                                        demand: "AO1",
                                        resource: "none",
                                      },
                                    ],
                                  });
                                })
                              }
                            >
                              Add question
                            </Button>
                          </div>
                        ))}
                      </section>
                    </fieldset>
  ) : null;
  const aiSettings = template ? <div className="space-y-5">
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Profile name"><Input aria-label="Profile name" value={name} maxLength={120}
        disabled={busy} onChange={event => { setName(event.target.value); setError(""); }} /></Field>
      <Field label="Time limit (minutes)"><Input aria-label="Time limit (minutes)" type="number" min={1} max={360}
        disabled={busy} value={template.durationMinutes} onChange={event => edit(next => { next.durationMinutes = Number(event.target.value); })} /></Field>
      <Field label="Total marks"><Input aria-label="Total marks" type="number" min={1} max={300}
        disabled={busy} value={template.marks} onChange={event => edit(next => { next.marks = Number(event.target.value); })} /></Field>
      <div className="py-1 text-xs leading-relaxed text-muted-foreground">
        {choiceTemplate ? (layoutMarks === null
          ? "Give the alternatives in each choice section equal marks to calculate the paper total."
          : `Students can earn ${layoutMarks} marks by answering the required number of questions.`)
          : <>Question parts currently total {template.sections.flatMap(section => section.groups.flatMap(group => group.parts)).reduce((sum, part) => sum + part.marks, 0)} marks.
            Change their marks in the layout below to match a new total.</>}
      </div>
    </div>
    {template.mode === "custom" && <p className="text-xs leading-relaxed text-muted-foreground">This is a customised profile. Its settings and topic coverage may differ from the full paper.</p>}
    <details className="rounded-md border border-border p-4"><summary className="min-h-11 cursor-pointer content-center text-sm font-medium">Question layout & advanced settings</summary>
      <div className="mt-3 space-y-5">{paperStructure}
        {!!template.designDecisions.length && <div className="space-y-2 text-xs leading-relaxed text-muted-foreground"><h4 className="font-medium text-foreground">Layout choices</h4><ul className="list-disc space-y-1 pl-4">{template.designDecisions.map((decision, index) => <li key={index}>{decision}</li>)}</ul></div>}
      </div>
    </details>
  </div> : null;
  const aiSource = template && proposal ? <AIProfileSource template={template} evidence={proposal.evidence}
    status={<ExamlyApprovalBadge approval={approval!} origin={proposal.origin} />}
    actions={<>
      {updateSource && <div className="rounded-lg bg-warning-light p-3 text-xs leading-relaxed">
        <p>A newer registered source is available. Your saved profile is unchanged.</p>
        <Button type="button" size="sm" variant="outline" className="mt-2" disabled={busy || reviewDirty} onClick={() => {
          const current = resolveRegisteredSource(updateSource!);
          setIdentity(current.identity); setSourceId(updateSource!); setSourceChoice("source");
          setPresetId(""); setStep("details");
          setNotice("Review the new source details, then build a separate proposal.");
        }}>Compare / use current source</Button>
      </div>}
      <BuilderAttachments files={attachments.files} busy={attachments.busy} error={attachments.readError}
        active={sourceChoice === "upload"} showPicker={false} disabled={busy}
        onSelect={readUpload} onRemove={removeAttachment} onClear={clearAttachments} />
      <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => setRestartOpen(true)}>Read syllabus again for topic detail</Button>
      <p className="text-xs leading-relaxed text-muted-foreground">Reading again lets you choose the source before starting a new build. Your saved profiles stay unchanged until you save.</p>
      <details className="pt-2"><summary className="min-h-11 cursor-pointer content-center text-xs font-medium">More profile actions</summary>
        <CreditQuote action="profile_creation" />
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="button" size="sm" variant="outline" disabled={busy || reviewDirty} onClick={() => void build(true)}>Regenerate draft</Button>
          <Button type="button" size="sm" variant="outline" disabled={busy || reviewDirty} onClick={() => { invalidatePreview(); setChangeKnown(true); setStep("details"); }}>Change assessment</Button>
          {initialProfile?.id && <Button type="button" size="sm" variant="outline" disabled={busy || reviewDirty} onClick={() => void duplicate()}>Duplicate saved profile</Button>}
          {initialProfile?.id && onDelete && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmDelete(true)}>Delete profile</Button>}
        </div>
        {reviewDirty && <p className="mt-2 text-xs text-muted-foreground">Save or discard your edits before changing or regenerating this assessment.</p>}
      </details>
    </>} /> : null;
  const changeSourceDetails = () => {
    // Opening the form keeps the receipt and completed work. An actual edit
    // invalidates the preview; merely looking must never start another request.
    setChangingClarification(!sourceJob?.guidedAssessment || focusedFollowup);
    setReplacingSource(false);
    setChangeKnown(true);
    setUploadStep("syllabus");
    setStep("details");
  };
  const buildRecovery = blockingSource && (
    <div className="flex flex-wrap gap-2" aria-label="Build recovery">
      <Button type="button" size="sm" variant="outline" disabled={busy}
        onClick={changeSourceDetails}>Change details or documents</Button>
      <Button type="button" size="sm" variant="outline" disabled={busy}
        onClick={() => setRestartOpen(true)}>Start new build</Button>
      {(error || sourceJob?.stage === "failed") && sourceJob &&
        (!sourceJob.guidedAssessment || sourceJob.stage === "failed") &&
        !["reading", "identifying", "drafting"].includes(sourceJob.stage) && (
          <Button type="button" size="sm" variant="outline" disabled={busy}
            onClick={() => void resumeSource()}>Check progress</Button>
        )}
    </div>
  );
  const uploadWizard = sourceChoice === "upload" &&
    (!sourceJob || !!sourceJob.guidedAssessment || uploadStep !== "syllabus");
  const showUploadStep = uploadWizard && step !== "review" && !focusedFollowup && !changingClarification;
  const wizardAssessment = assessmentDraft.choices.find(choice => choice.id === assessmentDraft.selectedId);
  const showAssessmentInput = usesManualAssessment(assessmentDraft);
  const wizardAssessmentLabel = assessmentDraft.displayName?.trim() || wizardAssessment?.label ||
    (showAssessmentInput && assessmentDraft.heading.trim()) ||
    (identity.component !== "Not verified" && builderAssessmentLabel(identity)) || "";
  const editSourceCourse = () => {
    setError("");
    setEditingSourceCourse(true);
    setUploadStep("syllabus");
  };
  const selectWizardAssessment = (id: string) => {
    setError("");
    setAssessmentDraft(previous => ({
      ...previous,
      selectedId: id,
      manual: false,
      heading: "",
      displayName: null,
      courseCode: null,
      paperCode: null,
    }));
  };
  const assessmentField = (key: "heading" | "displayName" | "courseCode" | "paperCode", value: string) => {
    setAssessmentDraft(previous => ({ ...previous, [key]: value }));
    setError("");
  };
  const goBackInWizard = () => {
    setError("");
    if (sourceJob?.assessmentScopeConflict) editSourceCourse();
    else if (uploadStep === "assessment") setUploadStep("syllabus");
    else if (assessmentDraft.jobId === sourceJob?.jobId) setUploadStep("assessment");
    else setUploadStep("syllabus");
  };
  const returnToUploadStep = (next: AssessmentProfileStep) => {
    if (next === "review" || busy || reviewDirty) return;
    setError("");
    setStep("details");
    setUploadStep(next);
  };
  const pendingIdentityCheck = !!sourceJob?.assessmentReview && sourceJob.stage === "identifying";
  const wizardAction = uploadStep === "syllabus"
    ? { label: sourceJob?.guidedAssessment && sourceJob.stage !== "failed" && !editingSourceCourse ? "Continue" : "Find assessments", run: checkWizardSource,
        disabled: !uploads.length || attachments.busy || !sourceChoicesReady || (!!pendingJobId && !sourceJob) || sourceJob?.stage === "failed" }
    : uploadStep === "assessment"
      ? sourceJob?.assessmentScopeConflict ? { label: "Edit course details", run: editSourceCourse, disabled: false }
      : pendingIdentityCheck ? { label: "Continue identification", run: () => resumeSource(true), disabled: false }
      : { label: "Confirm assessment", run: confirmWizardAssessment,
          disabled: !sourceJob || !(showAssessmentInput ? assessmentDraft.heading.trim() : wizardAssessment) }
      : sourceJob?.assessmentUnsupported ? { label: "Choose another assessment", run: () => returnToUploadStep("assessment"), disabled: false }
      : error && sourceJob && sourceJob.stage !== "failed" ? { label: "Check progress", run: () => resumeSource(), disabled: false }
      : { label: sourceJob?.stage === "ready" || sourceJob?.stage === "complete" ? "Review profile" : sourceJob?.canAdvance === false && sourceJob.stage !== "failed" ? "Check progress" :
          sourceJob?.stage === "drafting" ? "Continue preparing profile" : "Read assessment",
          run: readWizardAssessment, disabled: !sourceJob || sourceJob.stage === "failed" || sourceJob.stage === "needs_details" };
  const inlineCourseInputs = courseInputLocation ? courseInputLocation === "inline" : !sourceChoicesReady;
  const wizardPanel = showUploadStep && (
    <AssessmentProfileWizard step={uploadStep} disabled={busy}
      onStepChange={returnToUploadStep}
      summary={<AssessmentProfileSummary rows={[
        { label: "Qualification", value: identity.qualification || "Choose your level" },
        { label: "Course", value: [subjectName, builderBoardLabel(identity.organisation)].filter(Boolean).join(" · ") },
        ...(uploadStep !== "syllabus" && wizardAssessmentLabel ? [{ label: "Assessment", value: wizardAssessmentLabel }] : []),
        ...(attachments.files.length ? [{ label: "Source", value: attachments.files.length === 1 ? attachments.files[0].name : `${attachments.files.length} files attached` }] : []),
      ]} />}>
      <div className="min-w-0 space-y-4 rounded-xl border border-border bg-card p-4 sm:p-6">
        {uploadStep === "syllabus" ? <>
          <AssessmentProfileStepHeading id="source-wizard-heading" title="Add your syllabus"
            description="Choose a syllabus or assessment brief so we can find the assessments it covers." />
          <BuilderAttachments files={attachments.files} busy={attachments.busy} error={attachments.readError}
            active showPicker disabled={busy} onSelect={readUpload} onRemove={removeAttachment} onClear={clearAttachments} />
          {editingSourceCourse ? <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
            {courseFields(true)}
            <Field label="Course / specification code">
              <Input value={isSourceCoursePlaceholder(identity) ? "" : identity.course} maxLength={48}
                placeholder={selectedCourse?.specificationCode ?? "Resolve from your syllabus"}
                onChange={event => changeIdentity("course", event.target.value)} />
            </Field>
          </fieldset> : inlineCourseInputs && <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2"
            onChangeCapture={() => setCourseInputLocation("inline")}>{courseFields(courseInputLocation === "inline")}</fieldset>}
          <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
            <LanguageField label="Source language" value={identity.sourceLanguage}
              onChange={tag => changeIdentity("sourceLanguage", tag)} />
            <LanguageField label="Exam and feedback language" value={identity.outputLanguage}
              onChange={tag => changeIdentity("outputLanguage", tag)} />
            {canDeclareNoTier(identity) && (
              <label className="flex items-start gap-2 text-sm sm:col-span-2">
                <input type="checkbox" className="mt-1" checked={identity.tierApplicability === "not_applicable"}
                  onChange={event => changeIdentity("tierApplicability", event.target.checked ? "not_applicable" : null)} />
                This assessment has no tier system. Leave unchecked if you’re unsure.
              </label>
            )}
            {/^(gb|uk|united kingdom)$/i.test(identity.country) &&
              [identity.sourceLanguage, identity.outputLanguage].some(tag => tag && !/^en(?:-|$)/i.test(tag)) &&
              <p className="text-sm text-muted-foreground sm:col-span-2">Upload your assessment source for this language. Built-in UK profiles are in English.</p>}
          </fieldset>
          <AssessmentProfileOptionalDetails title={editingSourceCourse ? "Other course details" : "Edit course details"}>
            <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2"
              onChangeCapture={() => { if (!inlineCourseInputs) setCourseInputLocation("details"); }}>
              {!inlineCourseInputs && !editingSourceCourse && courseFields(true)}
              {tierField}
              <Field label="Specification edition (optional)">
                <Input value={versionExplicit ? identity.specificationVersion : ""} maxLength={180}
                  placeholder="Resolve from your syllabus" onChange={event => changeIdentity("specificationVersion", event.target.value)} />
              </Field>
            </fieldset>
          </AssessmentProfileOptionalDetails>
          {!sourceJob && !pendingJobId && (
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <Button type="button" variant="link" size="sm" className="h-auto px-0 py-1" onClick={() => {
                setSourceChoice("source");
                setError("");
              }}>Use course settings or a reviewed source</Button>
              {mode !== "full_mock" && <Button type="button" variant="link" size="sm" className="h-auto px-0 py-1" onClick={() => {
                setSourceChoice("unverified");
                setError("");
              }}>General practice without a syllabus</Button>}
            </div>
          )}
        </> : uploadStep === "assessment" ? <>
          <AssessmentProfileStepHeading id="source-wizard-heading" title="Which assessment are you taking?"
            description={sourceJob?.assessmentScopeConflict
              ? "Check your course settings against the attached syllabus."
              : assessmentDraft.choices.length
                ? "Choose the assessment you want to build from your source."
                : "We couldn’t find an assessment heading automatically. Enter it exactly as it appears in your source."} />
          {sourceJob?.assessmentScopeConflict ? <p role="alert" className="rounded-md border border-danger-border bg-danger-muted p-3 text-sm">
            {sourceJob.needs?.[0] ?? "The attached syllabus could not be matched to these course settings."}
          </p> : <>
            {assessmentDraft.choices.length > 0 && <AssessmentProfileChoices
              options={assessmentDraft.choices.map(choice => ({
                id: choice.id, label: choice.label, code: choice.componentCode, group: choice.parentComponent,
                disabled: choice.nonExamAssessment, detail: choice.nonExamAssessment ? "Coursework" : undefined,
              }))}
              selectedId={showAssessmentInput ? "" : assessmentDraft.selectedId} onSelect={selectWizardAssessment} disabled={busy} />}
            {assessmentDraft.choices.length > 0 && !showAssessmentInput && (
              <Button type="button" variant="link" size="sm" className="h-auto px-0 py-1" disabled={busy} onClick={() => {
                setError("");
                setAssessmentDraft(previous => ({ ...previous, manual: true, selectedId: "", displayName: null, courseCode: null, paperCode: null }));
              }}>Enter an assessment name</Button>
            )}
            {showAssessmentInput && <Field label="Assessment name (manual)">
              <Input value={assessmentDraft.heading} maxLength={180} disabled={busy} placeholder="Assessment heading in your syllabus"
                onChange={event => assessmentField("heading", event.target.value)} />
            </Field>}
            <AssessmentProfileOptionalDetails>
              <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2"><Field label="Assessment display name">
                  <Input value={assessmentDraft.displayName ?? wizardAssessment?.label.slice(0, 120) ?? assessmentDraft.heading.slice(0, 120)}
                    maxLength={120} placeholder="Use the assessment heading"
                    onChange={event => assessmentField("displayName", event.target.value)} />
                </Field></div>
                <Field label="Course / specification code">
                  <Input value={assessmentDraft.courseCode ?? wizardAssessment?.courseCode ?? selectedCourse?.specificationCode ?? ""}
                    maxLength={48} placeholder="Optional"
                    onChange={event => assessmentField("courseCode", event.target.value)} />
                </Field>
                <Field label="Paper / component code">
                  <Input value={assessmentDraft.paperCode ?? wizardAssessment?.componentCode ?? ""} maxLength={48} placeholder="Optional"
                    onChange={event => assessmentField("paperCode", event.target.value)} />
                </Field>
              </fieldset>
              <p className="text-xs text-muted-foreground">Leave a code blank if you’re unsure or it doesn’t apply.</p>
            </AssessmentProfileOptionalDetails>
            {sourceJob?.canIdentifyAssessment && <Button type="button" variant="outline" size="sm" disabled={busy}
              onClick={() => void identifyWizardAssessment()}>Find assessment with AI</Button>}
            {sourceJob?.assessmentReview && !pendingIdentityCheck && assessmentDraft.choices.length === 0 && <Button type="button" variant="link" size="sm"
              className="h-auto px-0 py-1" disabled={busy} onClick={editSourceCourse}>Edit course details</Button>}
            {error && sourceJob && !pendingIdentityCheck && <Button type="button" variant="outline" size="sm" disabled={busy}
              onClick={() => void resumeSource()}>Check progress</Button>}
            {sourceJob?.needs?.map(need => <p key={need} className="text-xs text-muted-foreground">{need}</p>)}
          </>}
        </> : <>
          <AssessmentProfileStepHeading id="source-wizard-heading" title="Read the selected assessment"
            description="Check the pages for marks, duration, question formats and topic coverage." />
          <AssessmentProfileReadScope assessment={wizardAssessmentLabel || "Selected assessment"}
            source={attachments.files.length === 1 ? attachments.files[0].name : undefined} />
          {sourceJob?.assessmentFacts && <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {[
              { label: "Total marks", value: sourceJob.assessmentFacts.marks ?? "Unconfirmed" },
              { label: "Duration", value: sourceJob.assessmentFacts.durationMinutes === null ? "Unconfirmed" : `${sourceJob.assessmentFacts.durationMinutes} minutes` },
              { label: "Topics found", value: sourceJob.assessmentFacts.topicCount },
            ].map(({ label, value }) => <div key={label} className="rounded-md border border-border bg-muted/30 p-2.5">
              <dt className="text-xs text-muted-foreground">{label}</dt><dd className="mt-1 text-sm font-semibold">{value}</dd>
            </div>)}
          </dl>}
          {sourceJob?.assessmentUnsupported && <div className="space-y-2 rounded-md border border-border bg-muted/30 p-3 text-sm">
            <p role="status">This assessment asks students to choose questions. Examly needs a source that clearly specifies how many are offered, how many students answer, and their marks.</p>
            <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void resumeSource()}>Check progress</Button>
          </div>}
          {sourceJob && (["ready", "failed"].includes(sourceJob.stage) || sourceJob.assessmentUnsupported) && <BuilderEvidenceDetails job={sourceJob} />}
        </>}
        {sourceJob?.stage === "failed" && <div className="space-y-2">
          <p role="alert" className="text-sm font-medium">{sourceJob.message}</p>
          {sourceJob.needs?.map(need => <p key={need} className="text-sm text-muted-foreground">{need}</p>)}
          {uploadStep !== "read" && <BuilderEvidenceDetails job={sourceJob} />}
          {buildRecovery}
        </div>}
      </div>
    </AssessmentProfileWizard>
  );
  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(v) => {
          if (!v && !restartOpen && !manualCodeDialogOpen && !discardOpen) close();
        }}
      >
        <DialogContent
          hideCloseButton
          onInteractOutside={(event) => {
            if (restartOpen || manualCodeDialogOpen || discardOpen) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (restartOpen || manualCodeDialogOpen || discardOpen) event.preventDefault();
          }}
          onEscapeKeyDown={(event) => {
            if (manualCodeDialogOpen) {
              event.preventDefault();
              setComponentCode(confirmedManualCode);
              setCodeEdited(!!confirmedManualCode);
              setManualCodeDialogOpen(false);
            } else if (discardOpen) {
              event.preventDefault();
              setDiscardOpen(false);
            } else if (restartOpen) {
              event.preventDefault();
              setRestartOpen(false);
            }
          }}
          className={isAIReview
            ? "profile-builder left-0 top-0 flex h-[100dvh] max-h-[100dvh] w-full max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-border bg-card p-0 text-foreground sm:left-1/2 sm:top-1/2 sm:h-[90dvh] sm:max-h-[850px] sm:w-[calc(100%_-_2rem)] sm:max-w-[1040px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-lg"
            : `profile-builder flex max-h-[90dvh] w-[calc(100%_-_1.5rem)] flex-col gap-0 overflow-hidden rounded-2xl border-border bg-card p-0 text-foreground ${uploadWizard ? "sm:max-w-[880px]" : "sm:max-w-2xl"}`}
        >
          <DialogHeader className={isAIReview ? "sr-only" : "shrink-0 border-b border-border px-5 py-5 text-left sm:px-6"}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <DialogDescription className="mb-1 text-xs">
                  {subjectName}
                </DialogDescription>
                <DialogTitle className="font-serif text-[25px] leading-tight">
                  Build your exam profile
                </DialogTitle>
              </div>
              {!isAIReview && <Button
                variant="ghost"
                size="icon"
                aria-label="Close profile builder"
                onClick={close}
              >
                <X className="h-4 w-4" />
              </Button>}
            </div>
          </DialogHeader>
          <div
            ref={builderBody}
            className={isAIReview ? "flex min-h-0 flex-1 flex-col overflow-hidden" : "min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6"}
            aria-busy={busy}
          >
            {isAIReview && uploadWizard && <AssessmentProfileWizardRail step="review" className="px-5 pt-4 sm:px-7"
              onStepChange={returnToUploadStep} disabled={busy || reviewDirty} />}
            {uploadWizard && !showUploadStep && !isAIReview && step !== "review" && <AssessmentProfileWizardRail step={uploadStep} />}
            {error && (
              <p
                role="alert"
                className="shrink-0 rounded-md border border-danger-border bg-danger-muted p-3 text-sm"
              >
                {error}
              </p>
            )}
            {isAIReview && validation && <p role="alert" className="shrink-0 border-b border-danger-border bg-danger-muted px-4 py-2.5 text-xs leading-relaxed">{validation}</p>}
            {error && step === "review" && !proposalId && (
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void (pendingJobId ? resumeSource() : build())}
              >
                {pendingJobId ? "Check progress" : "Retry preparing profile"}
              </Button>
            )}
            {busy && (
              <p
                role="status"
                className="flex items-center gap-2 rounded-xl bg-muted/50 p-3 text-sm text-muted-foreground"
              >
                <LoaderCircle
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none"
                />
                {step === "review" && proposalId
                  ? "Saving your profile…"
                  : presetId
                    ? "Preparing your approved profile…"
                    : continuingClarification
                      ? "Checking your answer…"
                      : sourceChoice === "unverified"
                        ? "Building your unverified practice draft…"
                        : showUploadStep && uploadStep === "syllabus"
                          ? "Finding assessments in your syllabus…"
                          : showUploadStep && uploadStep === "assessment"
                            ? "Checking the assessment details…"
                            : showUploadStep && sourceJob?.stage !== "ready" && sourceJob?.stage !== "drafting"
                              ? "Reading the selected assessment…"
                          : "Building your source-backed draft…"}
              </p>
            )}
            {pendingJobId && !sourceJob && !busy && step !== "review" && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 p-3">
                <p className="text-sm">
                  You have an unfinished syllabus request.
                </p>
                <div className="flex gap-2">
                  {!blockingSource && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => setRestartOpen(true)}
                    >
                      Start again
                    </Button>
                  )}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void resumeSource()}
                  >
                    Resume request
                  </Button>
                </div>
              </div>
            )}
            {sourceJob && step !== "review" && !focusedFollowup && !showUploadStep && (
              <div
                ref={clarificationPanel}
                tabIndex={
                  ["needs_details", "failed"].includes(sourceJob.stage)
                    ? -1
                    : undefined
                }
                role={
                  ["needs_details", "failed"].includes(sourceJob.stage)
                    ? "group"
                    : undefined
                }
                aria-label={
                  ["needs_details", "failed"].includes(sourceJob.stage)
                    ? "Assessment clarification"
                    : undefined
                }
                className="space-y-2 rounded-xl border border-border bg-muted/35 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                aria-live="polite"
              >
                <p className="text-sm font-medium">
                  {sourceJob.assessmentChoices?.length
                    ? (sourceJob.needs?.[0] ??
                      "Which assessment in this source are you preparing for?")
                    : sourceJob.message}
                </p>
                {sourceJob.progress.total > 0 &&
                  sourceJob.stage !== "needs_details" && (
                    <progress
                      className="h-1.5 w-full accent-primary"
                      aria-label="Syllabus processing progress"
                      max={sourceJob.progress.total}
                      value={sourceJob.progress.completed}
                    />
                  )}
                {sourceJob.assessmentChoices?.length ? (
                  <Field label="Assessment found in your source">
                    {select(
                      "",
                      chooseSourceRecoveryAssessment,
                      [
                        ["", "Choose an assessment"],
                        ...sourceJob.assessmentChoices.map(
                          (choice) =>
                            [choice.id, choice.label] as [string, string],
                        ),
                      ],
                      "Assessment found in your source",
                    )}
                  </Field>
                ) : sourceJob.needs?.length ? (
                  <ul className="space-y-1 text-sm text-muted-foreground">
                    {sourceJob.needs.map((need) => (
                      <li key={need}>{need}</li>
                    ))}
                  </ul>
                ) : null}
                {sourceJob.stage === "failed" && buildRecovery}
                <BuilderEvidenceDetails job={sourceJob} />
                {!busy &&
                  ["reading", "identifying", "drafting"].includes(
                    sourceJob.stage,
                  ) && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void resumeSource(sourceJob.canAdvance !== false)
                      }
                    >
                      {sourceJob.canAdvance === false
                        ? "Check progress"
                        : "Continue processing"}
                    </Button>
                  )}
              </div>
            )}
            {notice && (
              <p role="status" className="rounded-md bg-muted p-3 text-sm">
                {notice}
              </p>
            )}
            {focusedFollowup && (
              <div
                ref={clarificationPanel}
                tabIndex={-1}
                role="group"
                aria-label="Assessment clarification"
                className="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                <BuilderFollowupQuestions
                  key={sourceJob?.jobId ?? "replacement-source"}
                  jobId={sourceJob?.jobId ?? "replacement-source"}
                  items={clarificationItems}
                  summary={[
                    {
                      label: "Subject",
                      value:
                        builderCourses(summaryIdentity).length > 1
                          ? (builderSelectedCourse(summaryIdentity)?.label ??
                            summaryIdentity.subject)
                          : summaryIdentity.subject,
                    },
                    { label: "Level", value: summaryIdentity.qualification },
                    ...(summaryIdentity.sourceLanguage ? [{ label: "Source language", value: languageLabel(summaryIdentity.sourceLanguage) }] : []),
                    ...(summaryIdentity.outputLanguage ? [{ label: "Exam language", value: languageLabel(summaryIdentity.outputLanguage) }] : []),
                    {
                      label: "Exam board",
                      value: builderBoardLabel(summaryIdentity.organisation),
                    },
                    {
                      label: "Assessment",
                      value:
                        builderFindAssessment(
                          summaryIdentity,
                          summaryIdentity.component,
                        )?.label ?? summaryIdentity.component,
                    },
                    {
                      label: "Tier",
                      value:
                        summaryIdentity.tierApplicability === "not_applicable"
                          ? "Not applicable"
                          : summaryIdentity.tier === "not_tiered"
                          ? "Untiered"
                          : summaryIdentity.tier === "higher"
                            ? "Higher"
                            : summaryIdentity.tier === "foundation"
                              ? "Foundation"
                              : "",
                    },
                    {
                      label: "Practice",
                      value:
                        mode === "full_mock"
                          ? "Full mock"
                          : mode === "short_practice"
                            ? "Short practice"
                            : "Custom assessment",
                    },
                  ]}
                  busy={busy}
                  onAnswer={(answers) => void answerMissing(answers)}
                  onChange={changeSourceDetails}
                  sourcePicker={
                    focusedSource ? (
                      <div className="space-y-3">
                        <BuilderAttachments
                          files={attachments.files}
                          busy={attachments.busy}
                          error={attachments.readError}
                          active
                          showPicker
                          disabled={busy}
                          onSelect={readUpload}
                          onRemove={removeAttachment}
                          onClear={clearAttachments}
                        />
                        <Button
                          type="button"
                          disabled={
                            busy ||
                            attachments.busy ||
                            discoveryBusy ||
                            !uploads.length ||
                            !replacingSource
                          }
                          onClick={() => void prepareSource(identity, !!sourceJob?.guidedAssessment)}
                        >
                          Read syllabus
                        </Button>
                      </div>
                    ) : undefined
                  }
                />
                {sourceJob && <BuilderEvidenceDetails job={sourceJob} />}
              </div>
            )}
            {(!showUploadStep || sourceJob?.stage !== "failed") && (sourceJob?.stage !== "failed" || focusedFollowup) && buildRecovery}
            {!focusedSource && !isAIReview && !showUploadStep && (
              <BuilderAttachments
                files={attachments.files}
                busy={attachments.busy}
                error={attachments.readError}
                active={sourceChoice === "upload" && !exactPreset}
                showPicker={
                  !hideKnownForm &&
                  step === "details" &&
                  sourceChoice === "upload"
                }
                disabled={busy || hideKnownForm}
                onSelect={readUpload}
                onRemove={removeAttachment}
                onClear={clearAttachments}
              />
            )}
            {!showUploadStep && !hideKnownForm &&
              attachments.files.length > 0 &&
              sourceChoice !== "upload" &&
              !exactPreset &&
              step === "details" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    invalidatePreview();
                    setSourceChoice("upload");
                    setConfirmedManualCode("");
                    setSourceId("");
                    setSourceUrl("");
                    setError("");
                  }}
                >
                  Use attached files
                </Button>
              )}
            {!showUploadStep && !focusedFollowup && discoveryBusy && (
              <p role="status" className="text-sm text-muted-foreground">
                Finding assessment names in your attached files…
              </p>
            )}
            {!showUploadStep && !focusedFollowup && discoveryError && (
              <p role="alert" className="text-sm text-destructive">
                {discoveryError} Your files are still attached.
              </p>
            )}
            {!showUploadStep && !focusedFollowup &&
            discovery?.warnings.length &&
            !sourceJob?.assessmentConfirmed &&
            !(sourceJob?.identity && ["ready", "complete"].includes(sourceJob.stage)) &&
            step === "details" ? (
              <p className="text-xs text-muted-foreground">
                {discovery.warnings[0]}
              </p>
            ) : null}
            {wizardPanel}
            {showUploadStep || legacyRunning || hideKnownForm ? null : step === "details" ? (
              <fieldset disabled={busy} className="min-w-0 space-y-5">
                {changingClarification && missingItems.length > 0 && (
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    onClick={() => setChangingClarification(false)}
                  >
                    Back to question
                  </Button>
                )}
                <p className="text-sm text-muted-foreground">
                  {identity.qualification
                    ? `Using your saved ${identity.qualification} settings`
                    : "We’ll use your subject and saved Settings."}
                  {identity.country
                    ? ` · ${identity.country === "GB" ? "UK" : identity.country}`
                    : ""}
                  . Just fill in the missing choices.
                </p>
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-muted/40 p-3 text-sm">
                  <span>
                    {builderBoardLabel(identity.organisation) ||
                      "Exam board not selected"}{" "}
                    · {subjectName}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setChangeKnown(!changeKnown)}
                  >
                    {changeKnown ? "Hide saved details" : "Change details"}
                  </Button>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  {courseFields(changeKnown)}
                  <Field label={assessmentKind}>
                    {select(
                      manualAssessment
                        ? "__manual"
                        : (selectedPaper?.id ?? assessmentId),
                      chooseAssessment,
                      [
                        [
                          "",
                          papers.length
                            ? `Choose your ${assessmentKind.toLowerCase()}`
                            : discoveryBusy
                              ? "Reading assessment names…"
                              : "Choose an assessment from your syllabus",
                        ],
                        ...papers.map(
                          (paper) =>
                            [paper.id, paper.label] as [string, string],
                        ),
                        ...(!papers.length
                          ? (discovery?.candidates ?? []).map(
                              (candidate) =>
                                [candidate.id, candidate.label] as [
                                  string,
                                  string,
                                ],
                            )
                          : []),
                        ...(!papers.length
                          ? [
                              [
                                "__manual",
                                "Enter an assessment name manually",
                              ] as [string, string],
                            ]
                          : []),
                      ],
                      assessmentKind,
                      true,
                    )}
                    {!papers.length &&
                      !discovery?.candidates.length &&
                      !discoveryBusy &&
                      !manualAssessment && (
                        <p className="text-xs text-muted-foreground">
                          Attach your syllabus below to find its assessment
                          names. This uses no AI credits.
                        </p>
                      )}
                    {manualAssessment && (
                      <Input
                        aria-label="Assessment name (manual)"
                        value={assessmentName}
                        placeholder="Name shown on your syllabus"
                        onChange={(event) => {
                          invalidatePreview();
                          setAssessmentName(event.target.value);
                          setConfirmedManualCode("");
                          setIdentity((previous) => ({
                            ...previous,
                            component: event.target.value,
                          }));
                        }}
                      />
                    )}
                    {manualAssessment && (
                      <p className="text-xs text-muted-foreground">
                        Entered manually. The source will still be checked
                        before a profile can be built.
                      </p>
                    )}
                  </Field>
                  {!!selectedPaper?.requiredOptions?.length && (
                    <Field label="Paper option">
                      {select(
                        selectedPaper.requiredOptions.find(
                          (option) =>
                            option.id === identity.module ||
                            option.label === identity.module,
                        )?.id ?? "",
                        (value) => changeIdentity("module", value || null),
                        [
                          ["", "Choose your option"],
                          ...selectedPaper.requiredOptions.map(
                            (option) =>
                              [option.id, option.label] as [string, string],
                          ),
                        ],
                        "Paper option",
                      )}
                    </Field>
                  )}
                  {needsTier &&
                    (!identity.tier || !assessmentTier || changeKnown) && (
                      <Field label="Tier">
                        {select(
                          identity.tier ?? "",
                          (v) => changeIdentity("tier", v || null),
                          [
                            ["", "Choose your tier"],
                            ["foundation", "Foundation"],
                            ["higher", "Higher"],
                          ],
                          "Tier",
                        )}
                      </Field>
                    )}
                </div>
                {mode === "full_mock" && (
                  <p className="text-sm text-muted-foreground">
                    <span className="font-medium text-foreground">Full paper profile.</span>{" "}
                    Choose quiz topics and length later.
                  </p>
                )}
                {sourceChoicesReady && needEvidence && (
                  <section className="space-y-3 border-t border-border pt-4">
                    <h2 className="text-base font-semibold">
                      {sourceChoice === "upload" && uploads.length
                        ? "Assessment source"
                        : "We need a source for this course"}
                    </h2>
                    <p className="text-sm text-muted-foreground">
                      {sourceChoice === "upload" && uploads.length
                        ? sourceJob?.stage === "needs_details"
                          ? "Your files are still attached. Check the assessment details above."
                          : "Your files are attached and ready to check."
                        : "Upload your full specification or assessment brief. We’ll find the relevant assessment details for you."}
                    </p>
                    {!(sourceChoice === "upload" && uploads.length) && (
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant={
                            sourceChoice === "upload" ? "default" : "outline"
                          }
                          onClick={() => {
                            invalidatePreview();
                            setSourceChoice("upload");
                            setConfirmedManualCode("");
                            setError("");
                          }}
                        >
                          Upload syllabus
                        </Button>
                      </div>
                    )}
                    {mode !== "full_mock" && (
                      <details className="text-sm">
                        <summary className="cursor-pointer text-xs text-muted-foreground">
                          Other options
                        </summary>
                        <div className="mt-3">
                          {" "}
                          <Button
                            type="button"
                            size="sm"
                            variant={
                              sourceChoice === "unverified"
                                ? "default"
                                : "outline"
                            }
                            onClick={() => {
                              invalidatePreview();
                              setSourceChoice("unverified");
                              setConfirmedManualCode("");
                              setError("");
                            }}
                          >
                            General practice without a syllabus
                          </Button>
                        </div>
                      </details>
                    )}
                    {sourceChoice === "unverified" && (
                      <p className="rounded-md bg-warning-light p-3 text-sm">
                        Create an unverified general-practice draft. It may not
                        match your real assessment; full mock is unavailable
                        without evidence.
                      </p>
                    )}
                  </section>
                )}
                {resolution?.presetId && (
                  <p className="text-sm text-muted-foreground">
                    An exact Examly-approved preset is available. No AI call is
                    needed.
                  </p>
                )}
                {resolution?.sourceId && (
                  <p className="text-sm text-muted-foreground">
                    We found a reviewed official source. We’ll use it to build
                    an editable AI draft.
                  </p>
                )}
                <details className="rounded-md border border-border p-3">
                  <summary className="min-h-6 cursor-pointer text-sm font-medium">
                    Advanced details
                  </summary>
                  <div className="mt-4 space-y-4">
                    <p className="text-xs text-muted-foreground">
                      Optional technical overrides. Changing these can remove
                      preset approval or require additional evidence.
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Document limits: 240 pages and 600,000 extracted text
                      characters per file. Documents that cannot be read need a
                      readable alternative.
                    </p>
                    <div className="grid gap-3 sm:grid-cols-2">
                      {(
                        [
                          ["educationSystem", "Education system"],
                          ["qualification", "Qualification"],
                          ["course", "Course / specification code"],
                          [
                            "specificationVersion",
                            "Specification version / teaching dates (optional)",
                          ],
                        ] as const
                      ).map(([key, label]) => (
                        <Field key={key} label={label}>
                          <Input
                            aria-label={label}
                            value={String(
                              key === "specificationVersion" && !versionExplicit
                                ? ""
                                : (identity[key] ?? ""),
                            )}
                            onChange={(e) =>
                              changeIdentity(key, e.target.value)
                            }
                            placeholder={
                              key === "specificationVersion"
                                ? "Leave blank to resolve from your source"
                                : undefined
                            }
                            aria-describedby={
                              key === "specificationVersion"
                                ? "builder-version-context-hint"
                                : undefined
                            }
                          />
                          {key === "specificationVersion" && (
                            <p
                              id="builder-version-context-hint"
                              className="text-xs text-muted-foreground"
                            >
                              Leave blank to use the edition in your uploaded
                              syllabus. Enter a version only to require that
                              exact edition; teaching dates are context.
                            </p>
                          )}
                        </Field>
                      ))}
                      <Field label="Paper / component code">
                        <Input
                          aria-label="Paper / component code"
                          value={effectiveCode}
                          placeholder="Resolved from your assessment"
                          onChange={(event) => {
                            invalidatePreview();
                            setComponentCode(event.target.value);
                            setCodeEdited(true);
                            setError("");
                          }}
                        />
                        {codeError && (
                          <p role="alert" className="text-xs text-destructive">
                            {codeError}
                          </p>
                        )}
                        {manualCodeAllowed && enteredCode &&
                          validManualCode(enteredCode) && !/[\u0000-\u001f\u007f]/.test(effectiveCode) && enteredCode !== confirmedManualCode && (
                          <Button type="button" size="sm" variant="outline" onClick={() => {
                            manualCodeAccepted.current = false;
                            setManualCodeDialogOpen(true);
                          }}>
                            Confirm code
                          </Button>
                        )}
                        {manualCodeAllowed && enteredCode && enteredCode === confirmedManualCode && (
                          <p className="text-xs text-muted-foreground">
                            User-entered code. Your syllabus will still determine the assessment details.
                          </p>
                        )}
                      </Field>
                      <Field label="Education stage">
                        {select(
                          identity.stage,
                          (v) => changeIdentity("stage", v),
                          [
                            ["Secondary", "School / sixth form"],
                            ["University", "University / college"],
                            ["Other", "Other course"],
                          ],
                          "Education stage",
                        )}
                      </Field>
                    </div>
                    {!selectedCourse && (
                        <Field label="Assessment tier">
                          {select(
                            identity.tier ?? "",
                            (v) => changeIdentity("tier", v || null),
                            [
                              ["", "Unknown"],
                              ["not_tiered", "Not tiered"],
                              ["foundation", "Foundation"],
                              ["higher", "Higher"],
                            ],
                            "Assessment tier",
                          )}
                        </Field>
                      )}
                    <Field label="Approved preset">
                      {select(
                        presetId,
                        choosePreset,
                        [
                          ["", "Resolve from my choices"],
                          ...catalogue
                            .filter((e) =>
                              e.mode === mode && builderCourses(identity).some(
                                (c) => c.id === e.course,
                              ),
                            )
                            .map(
                              (e) =>
                                [
                                  e.id,
                                  `${e.component} · ${e.tier} · ${e.mode === "full_mock" ? "Full mock" : "Short practice"}`,
                                ] as [string, string],
                            ),
                        ],
                        "Approved preset",
                      )}
                    </Field>
                    {!exactPreset && (
                      <>
                        <Field label="Registered source">
                          {select(
                            sourceId,
                            chooseSource,
                            [
                              ["", "Resolve from my choices"],
                              ...PROFILE_SOURCE_REGISTRY.filter((s) => {
                                const id = s.evidence.identity;
                                const same = (a?: string, b?: string) =>
                                  !b ||
                                  (a ?? "").toLowerCase() === b.toLowerCase();
                                // Only offer sources for the chosen subject,
                                // qualification and course (never GCSE for A-level).
                                return (
                                  same(id.subject, subjectName) &&
                                  same(
                                    id.qualification,
                                    identity.qualification,
                                  ) &&
                                  (!identity.course ||
                                    !/^\w*\d/.test(identity.course) ||
                                    same(id.course, identity.course))
                                );
                              }).map((s) => {
                                const id = s.evidence.identity;
                                const tier =
                                  id.tier && id.tier !== "not_tiered"
                                    ? ` · ${id.tier[0].toUpperCase()}${id.tier.slice(1)}`
                                    : "";
                                return [
                                  s.id,
                                  `${s.evidence.documents[0].title} · ${id.component}${tier}`,
                                ] as [string, string];
                              }),
                            ],
                            "Registered source",
                          )}
                        </Field>
                        <Field label="Registered official specification URL">
                          <Input
                            aria-label="Official specification URL"
                            type="url"
                            value={sourceUrl}
                            onChange={(e) => {
                              invalidatePreview();
                              setSourceUrl(e.target.value);
                              setConfirmedManualCode("");
                              setSourceId("");
                              setSourceChoice("source");
                            }}
                            placeholder="https://…"
                          />
                        </Field>
                        <p className="text-xs text-muted-foreground">
                          Only reviewed registered URLs resolve automatically.
                          Upload a syllabus for a new source; model knowledge is
                          never a silent fallback.
                        </p>
                      </>
                    )}
                  </div>
                </details>
              </fieldset>
            ) : step === "confirm" ? (
              <div className="space-y-4 py-3">
                <h2 className="text-xl font-semibold leading-snug">
                  We’ll build {confirmationLabel}.
                </h2>
                <p className="text-sm text-muted-foreground">
                  {mode === "full_mock"
                    ? "Full mock"
                    : mode === "short_practice"
                      ? "Short practice"
                      : "Custom assessment"}
                  {educationalLevel
                    ? ` using your saved level: ${identity.qualification}`
                    : ""}
                  . You can edit the completed profile before saving.
                </p>
                {presetId ? (
                  <p className="text-sm">
                    Your exact Examly-approved preset loads instantly, with no
                    AI call.
                  </p>
                ) : sourceJob?.stage === "ready" ? (
                  <div className="space-y-2 text-sm">
                    <p>
                      We found this assessment in your syllabus. The AI draft will
                      follow its supported rules.
                    </p>
                    {classifySpecificationVersion(identity.specificationVersion)
                      .kind === "explicit" && (
                      <p className="text-xs text-muted-foreground">
                        Syllabus edition: {identity.specificationVersion}
                      </p>
                    )}
                  </div>
                ) : sourceId ? (
                  <p className="text-sm">
                    The AI draft will use the reviewed official source for this
                    course.
                  </p>
                ) : sourceChoice === "unverified" ? (
                  <p className="rounded-md bg-warning-light p-3 text-sm">
                    Unverified general practice. This is not an approved preset
                    or an authentic full mock.
                  </p>
                ) : (
                  <p className="text-sm">
                    The AI draft needs your syllabus or a reviewed source.
                    Choose one in Change details before building.
                  </p>
                )}
              </div>
            ) : isAIReview && template && proposal ? (
              <AIProfileReview template={template} evidence={proposal.evidence} name={name} focusHeadingOnMount={uploadWizard}
                practiceDefaults={practiceDefaults}
                onNameChange={value => { setName(value); setError(""); }} onClose={close}
                disabled={busy || !proposalId} settings={aiSettings} source={aiSource}
                onRenameTopic={(topic, label, notes) => changeTopics(current => editProfileTopic(current, topic, label, notes))}
                onRemoveTopics={topics => changeTopics(current => removeProfileTopics(current, topics, topicSource))}
                onAddTopic={(label, notes) => changeTopics(current => {
                  const added = addProfileTopic(current, label, topicSource);
                  return notes ? editProfileTopic(added, label.trim(), label.trim(), notes) : added;
                })}
                onRestoreTopics={restoreSourceTopics} onUndo={undoTopics} canUndo={topicUndo.length > 0} />
            ) : template && proposal ? (
              <fieldset disabled={busy || !proposalId} className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <ExamlyApprovalBadge
                    approval={approval!}
                    origin={proposal.origin}
                  />
                  {proposal.presetId && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={restore}
                      disabled={busy}
                    >
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                      Restore approved settings
                    </Button>
                  )}
                </div>
                <div className="rounded-2xl border border-border bg-background/45 p-4 sm:p-5">
                  <div className="mb-4 flex flex-col items-start gap-3 sm:flex-row sm:justify-between">
                    <div className="min-w-0">
                      <p className="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                        <CheckCircle2
                          aria-hidden="true"
                          className="h-3.5 w-3.5"
                        />
                        {proposalId
                          ? "Your profile is ready"
                          : "Preparing your profile"}
                      </p>
                      <h2 className="break-words font-serif text-xl font-semibold leading-snug">
                        {name || builderAssessmentLabel(template.identity)}
                      </h2>
                      {!!name.trim() &&
                        name.trim() !==
                          builderAssessmentLabel(template.identity) && (
                          <p className="mt-1 text-sm text-muted-foreground">
                            {builderAssessmentLabel(template.identity)}
                          </p>
                        )}
                      <span className="mt-2 inline-flex rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground">
                        {template.mode === "full_mock"
                          ? "Full mock"
                          : template.mode === "short_practice"
                            ? "Short practice"
                            : "Custom assessment"}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="self-start sm:shrink-0"
                      aria-pressed={editing}
                      onClick={() => setEditing(!editing)}
                    >
                      <Pencil
                        aria-hidden="true"
                        className="mr-1.5 h-3.5 w-3.5"
                      />
                      {editing ? "Done editing" : "Edit profile"}
                    </Button>
                  </div>
                  <dl className="grid grid-cols-3 divide-x divide-border rounded-xl bg-muted/55 py-3">
                    <div className="px-2 text-center">
                      <dt className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
                        <FileText aria-hidden="true" className="h-3 w-3" />
                        Parts
                      </dt>
                      <dd className="mt-1 text-lg font-semibold">
                        <strong>
                          {
                            template.sections.flatMap((section) =>
                              section.groups.flatMap((group) => group.parts),
                            ).length
                          }
                        </strong>
                      </dd>
                    </div>
                    <div className="px-2 text-center">
                      <dt className="text-[11px] text-muted-foreground">
                        Marks
                      </dt>
                      <dd className="mt-1 text-lg font-semibold">
                        <strong>{template.marks}</strong>
                      </dd>
                    </div>
                    <div className="px-2 text-center">
                      <dt className="flex items-center justify-center gap-1 text-[11px] text-muted-foreground">
                        <Clock3 aria-hidden="true" className="h-3 w-3" />
                        Minutes
                      </dt>
                      <dd className="mt-1 text-lg font-semibold">
                        <strong>{template.durationMinutes}</strong>
                      </dd>
                    </div>
                  </dl>
                  <p className="mb-2 mt-4 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                    <BookOpen aria-hidden="true" className="h-3.5 w-3.5" />
                    {template.topics.length} topics
                  </p>
                  <ProfileTopicList
                    topics={template.topics}
                    addedTopics={template.addedTopics}
                    details={proposal.evidence?.topicDetails}
                    documents={proposal.evidence?.documents}
                    showSourceHint={proposal.origin === "source_backed_ai"}
                  />
                  {template.topics.some(isSectionReferenceTopic) && (
                    <p className="w-full text-xs text-destructive">
                      Some topics are only section numbers. Edit the topics
                      and type the real topic names so exams can target them.
                    </p>
                  )}
                  {proposal.origin === "source_backed_ai" && !proposal.evidence?.topicDetails?.length && (
                    <Button type="button" size="sm" variant="outline" className="mt-3"
                      disabled={busy} onClick={() => setRestartOpen(true)}>
                      Read syllabus again for topic detail
                    </Button>
                  )}
                </div>
                {editing && (
                  <div className="space-y-4 rounded-xl border border-border p-4">
                    <Field label="Profile name">
                      <Input
                        aria-label="Profile name"
                        maxLength={120}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="h-11"
                      />
                    </Field>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Total marks">
                        <Input
                          aria-label="Total marks"
                          type="number"
                          min={1}
                          max={300}
                          value={template.marks}
                          onChange={(e) =>
                            edit((t) => {
                              t.marks = Number(e.target.value);
                            })
                          }
                        />
                      </Field>
                      <Field label="Time limit (minutes)">
                        <Input
                          aria-label="Time limit (minutes)"
                          type="number"
                          min={1}
                          max={360}
                          value={template.durationMinutes}
                          onChange={(e) =>
                            edit((t) => {
                              t.durationMinutes = Number(e.target.value);
                            })
                          }
                        />
                      </Field>
                    </div>
                    <Field label="Topics — one per line">
                      <textarea
                        aria-label="Topics — one per line"
                        className={`${fieldClass} min-h-24`}
                        defaultValue={template.topics.join("\n")}
                        onChange={(e) => {
                          const lines = e.target.value.split("\n");
                          // Uncontrolled box keeps blank lines while typing.
                          if (!template) return;
                          setTemplate(
                            applyTopicEdit(
                              template,
                              lines,
                              proposal?.evidence?.facts.topics ?? null,
                            ),
                          );
                          setError("");
                        }}
                      />
                      <p className="mt-1 text-xs text-muted-foreground">
                        Add anything the reader missed, or remove topics that
                        are wrong. Topics you add are marked “Added by you”.
                      </p>
                    </Field>
                  </div>
                )}
                <details className="rounded-md border border-border p-3">
                  <summary className="cursor-pointer text-sm font-medium">
                    Advanced details
                  </summary>
                  <div className="mt-4 space-y-5">
                    <p className="break-words text-xs text-muted-foreground">
                      {template.identity.qualification} ·{" "}
                      {template.identity.course} · {template.identity.component}{" "}
                      · {template.identity.specificationVersion}
                    </p>
                    {template.identity.sourceLanguage && <p>Source language · {languageLabel(template.identity.sourceLanguage)}</p>}
                    {template.identity.outputLanguage && <p>Exam language · {languageLabel(template.identity.outputLanguage)}</p>}
                    {template.identity.tierApplicability === "not_applicable" && <p>Tier · Not applicable</p>}
                    {!editing && (
                      <p className="text-xs text-muted-foreground">
                        Choose Edit profile to adjust these settings.
                      </p>
                    )}
                    {paperStructure}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        invalidatePreview();
                        setChangeKnown(true);
                        setStep("details");
                      }}
                    >
                      Change assessment
                    </Button>
                    {template.warnings.length > 0 && (
                      <ul className="space-y-1 text-xs text-muted-foreground">
                        {template.warnings.map((w, i) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    )}
                    {evidence && (
                      <details className="rounded-lg border border-border p-3">
                        <summary className="cursor-pointer text-sm">
                          Sources & unresolved details
                        </summary>
                        <div className="mt-3 space-y-3 text-xs">
                          {evidence.documents.map((d) => (
                            <div key={d.id}>
                              <p className="font-medium">
                                {d.url ? (
                                  <a
                                    className="underline"
                                    href={d.url}
                                    target="_blank"
                                    rel="noreferrer"
                                  >
                                    {d.title}
                                  </a>
                                ) : (
                                  d.title
                                )}{" "}
                                · {d.version}
                              </p>
                              <p className="text-muted-foreground">
                                {d.authority === "official_registered"
                                  ? "Reviewed official source"
                                  : "User-supplied course evidence"}{" "}
                                · {d.state}
                              </p>
                              {evidence.claims
                                .filter((c) => c.documentId === d.id)
                                .map((c, i) => (
                                  <p key={i} className="mt-1">
                                    {c.field} — p.{" "}
                                    {
                                      d.locations.find(
                                        (l) => l.id === c.locationId,
                                      )?.page
                                    }
                                    ,{" "}
                                    {
                                      d.locations.find(
                                        (l) => l.id === c.locationId,
                                      )?.section
                                    }
                                    : {c.quote} ({c.rule})
                                  </p>
                                ))}
                            </div>
                          ))}
                          {[...evidence.unresolved, ...evidence.conflicts].map(
                            (w, i) => (
                              <p key={i}>{w}</p>
                            ),
                          )}
                        </div>
                      </details>
                    )}
                  </div>
                </details>
                {validation && (
                  <p
                    role="alert"
                    className="shrink-0 rounded-md border border-danger-border bg-danger-muted p-3 text-sm"
                  >
                    {validation}
                  </p>
                )}
                {updateSource && (
                  <div className="rounded-md bg-warning-light p-3 text-sm">
                    <p>
                      A newer registered source is available. Your saved profile
                      is unchanged.
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy}
                      onClick={() => {
                        const current = resolveRegisteredSource(updateSource);
                        setIdentity(current.identity);
                        setSourceId(updateSource);
                        setSourceChoice("source");
                        setPresetId("");
                        setStep("details");
                        setNotice(
                          "Review the new source details, then build a separate proposal.",
                        );
                      }}
                    >
                      Compare / use current source
                    </Button>
                  </div>
                )}
                {proposal.origin !== "catalogue" && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      void build(true);
                    }}
                  >
                    <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                    Regenerate draft
                  </Button>
                )}
                {initialProfile?.id && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => {
                      void duplicate();
                    }}
                  >
                    <Copy className="mr-1.5 h-3.5 w-3.5" />
                    Duplicate saved profile
                  </Button>
                )}
                {initialProfile?.id && onDelete && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    className="text-destructive hover:text-destructive"
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                    Delete profile
                  </Button>
                )}

              </fieldset>
            ) : null}
          </div>
          {!isAIReview && !presetId && (showUploadStep || step !== "review" || proposal?.origin !== "catalogue") && (
            <CreditQuote action="profile_creation" className="shrink-0 px-5 py-2 sm:px-6" />
          )}
          {isAIReview ? <DialogFooter className="shrink-0 flex-row items-center justify-between gap-2 border-t border-border bg-card px-5 py-3 sm:px-7 sm:py-4 sm:space-x-0">
            <p role="status" className="min-w-0 text-[10px] text-muted-foreground sm:text-xs">{busy ? "Saving…" : reviewDirty ? "Unsaved changes" : initialProfile?.id ? "All changes saved" : "Ready to save"}</p>
            <div className="flex shrink-0 gap-2">
              <Button type="button" variant="ghost" className="min-h-11 rounded-md px-3 text-xs font-normal" disabled={busy || !reviewDirty} onClick={discardReview}>Discard changes</Button>
              <Button type="button" className="min-h-11 rounded-md px-3 text-xs" disabled={busy || !!validation || !name.trim() || !proposalId || (!!initialProfile?.id && !reviewDirty)} onClick={() => void save()}>{busy ? "Saving…" : initialProfile?.id ? "Save changes" : "Save profile"}</Button>
            </div>
          </DialogFooter> : showUploadStep ? (
            <DialogFooter className="shrink-0 flex-row items-center justify-between gap-2 border-t border-border px-5 py-3 sm:space-x-0 sm:px-6">
              <Button type="button" variant="ghost" disabled={busy} onClick={() => {
                if (uploadStep !== "syllabus") goBackInWizard();
                else if (sourceJob || pendingJobId) close();
                else { run.current++; onManual(); }
              }}>{uploadStep !== "syllabus" ? "Back" : sourceJob || pendingJobId ? "Close" : "Manual editor"}</Button>
              <Button type="button" disabled={busy || wizardAction.disabled} onClick={() => void wizardAction.run()}>
                {wizardAction.label}
              </Button>
            </DialogFooter>
          ) : (
          <DialogFooter className="flex-row items-center justify-between gap-2 border-t border-border px-5 py-4 [&>button]:min-w-0 [&>button]:flex-1 [&>button]:px-2 sm:space-x-0 sm:px-6 sm:[&>button]:flex-none sm:[&>button]:px-4">
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                if (unfinishedSource || focusedFollowup || legacyRunning) {
                  close();
                } else if (step === "review") {
                  const discardedReceipt =
                    sourceJob?.jobId ?? pendingJobId ?? proposalId;
                  if (discardedReceipt)
                    void clearPendingBuilderJob(
                      subjectName,
                      discardedReceipt,
                    ).catch(() => {});
                  close();
                } else if (step === "confirm") {
                  setChangeKnown(true);
                  setStep("details");
                } else {
                  run.current++;
                  onManual();
                }
              }}
            >
              {unfinishedSource || legacyRunning || focusedFollowup
                ? "Close"
                : step === "details"
                  ? "Manual editor"
                  : step === "review"
                    ? "Cancel"
                    : "Change details"}
            </Button>
            {legacyRunning || hideKnownForm ||
            (unfinishedSource && step !== "details") ? null : step === "details" ? (
              <Button
                disabled={
                  busy ||
                  attachments.busy ||
                  discoveryBusy ||
                  unfinishedSource
                }
                onClick={reviewChoice}
              >
                {sourceChoice === "upload" && uploads.length
                  ? "Read syllabus"
                  : "Continue"}
              </Button>
            ) : step === "confirm" ? (
              <Button
                disabled={
                  busy ||
                  attachments.busy ||
                  discoveryBusy ||
                  !!codeError ||
                  (!sourceJob?.identity &&
                    !presetId &&
                    !sourceId &&
                    !sourceUrl.trim() &&
                    !(sourceChoice === "upload" && uploads.length) &&
                    sourceChoice !== "unverified") ||
                  (!presetId &&
                    sourceChoice === "unverified" &&
                    mode === "full_mock")
                }
                onClick={() =>
                  void (sourceJob?.stage === "ready"
                    ? confirmSource()
                    : build())
                }
              >
                {busy ? "Building…" : "Yes, build it"}
                <Sparkles className="ml-1.5 h-4 w-4" />
              </Button>
            ) : (
              <Button
                disabled={busy || !!validation || !name.trim() || !proposalId}
                onClick={() => void save()}
              >
                {busy
                  ? proposalId
                    ? "Saving…"
                    : "Preparing…"
                  : "Save profile"}
              </Button>
            )}
          </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
                <NamedDeleteDialog open={confirmDelete} onOpenChange={setConfirmDelete} kind="profile" name={initialProfile?.profile_name || ""} onConfirm={name => initialProfile?.id && onDelete ? onDelete(initialProfile.id, name) : Promise.resolve(false)} onDeleted={() => onOpenChange(false)} />
      <AlertDialog open={discardOpen} onOpenChange={setDiscardOpen}>
        <AlertDialogContent onCloseAutoFocus={event => {
          if (!closeAfterDiscard.current) return;
          // Let the nested modal release its focus/pointer lock before closing
          // its parent. Closing both layers together can leave the page locked.
          event.preventDefault();
          closeAfterDiscard.current = false;
          closeImmediately();
        }}><AlertDialogHeader><AlertDialogTitle>Discard unsaved changes?</AlertDialogTitle>
          <AlertDialogDescription>Your saved profile will stay unchanged. Your edits in this window will be discarded.</AlertDialogDescription>
        </AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Keep editing</AlertDialogCancel>
          <AlertDialogAction onClick={() => { closeAfterDiscard.current = true; setDiscardOpen(false); }}>Discard and close</AlertDialogAction>
        </AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={manualCodeDialogOpen} onOpenChange={(value) => {
        if (!value && !manualCodeAccepted.current) {
          setComponentCode(confirmedManualCode);
          setCodeEdited(!!confirmedManualCode);
        }
        setManualCodeDialogOpen(value);
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Use this component code?</AlertDialogTitle>
            <AlertDialogDescription>
              Save {enteredCode} as your reference for {assessmentName || identity.component}. This code has not been verified from your syllabus and will not change the selected assessment.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              manualCodeAccepted.current = true;
              setComponentCode(enteredCode);
              setCodeEdited(true);
              setConfirmedManualCode(enteredCode);
              setError("");
            }}>
              Use code
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={restartOpen} onOpenChange={setRestartOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Start a new build?</AlertDialogTitle>
            <AlertDialogDescription>
              {reviewDirty && "Your unsaved profile edits will be discarded. "}
              Your saved profiles, attached files and assessment choices will
              stay. Only the current build request will be cleared. A fresh
              build may use AI. Starting again opens the setup so you can review your choices.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep current build</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                invalidatePreview();
                request.current = null;
                setError("");
                setChangeKnown(true);
                setStep("details");
                setRestartOpen(false);
              }}
            >
              Start again
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
