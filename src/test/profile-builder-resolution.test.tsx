import "./qa-launch";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  cleanup,
  within,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { ExamProfileModal } from "@/components/stats/ExamProfileModal";
import {
  ownerEvidence,
  pearsonTemplate,
  templateFixture,
  syllabus,
} from "../../supabase/tests/profile-builder-fixtures";
import { ExamProfileBuilder } from "@/components/profiles/ExamProfileBuilder";
import {
  builderInitialIdentity,
  builderCourses,
  resolveBuilderChoice,
} from "@/lib/profile-builder-resolution";
import { templateFromPreset } from "../../supabase/functions/_shared/profile-builder-service";
import { proposeProfile } from "../../supabase/functions/_shared/profile-builder-service";
import type { BuilderApi } from "@/lib/profile-builder-client";
import { evidenceFingerprint } from "../../supabase/functions/_shared/profile-evidence";
import { checksum, identitySchema, type ProfileTemplate } from "../../supabase/functions/_shared/profile-template";
import { discloseWrittenResponseDefaults, writtenPracticeNotices } from "../../supabase/functions/_shared/profile-written-assessment";
import { resolveRegisteredSource } from "../../supabase/functions/_shared/profile-source-registry";

const localInspection = vi.hoisted(() => ({ inspect: vi.fn() }));
vi.mock("@/lib/inspect-profile-attachments", () => ({
  inspectProfileAttachments: localInspection.inspect,
}));
beforeEach(() => {
  localInspection.inspect.mockReset().mockResolvedValue({
    version: 1,
    candidates: [
      {
        id: "doc-final",
        label: "Final assessment",
        kind: "assessment",
        aliases: ["Final assessment"],
        references: [
          {
            documentId: "source",
            checksum: "a".repeat(64),
            page: 1,
            quote: "Final assessment",
          },
        ],
      },
    ],
    warnings: [],
    needsManualEntry: false,
    ambiguous: false,
  });
});
const pending = vi.hoisted(() => ({
  read: vi.fn(
    async (_subject: string): Promise<{ jobId: string } | null> => null,
  ),
  remember: vi.fn(async (_subject: string, _jobId: string) => {}),
  clear: vi.fn(async (_subject: string, _jobId?: string) => {}),
}));
vi.mock("@/lib/profile-builder-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/profile-builder-client")>()),
  readPendingBuilderJob: pending.read,
  rememberPendingBuilderJob: pending.remember,
  clearPendingBuilderJob: pending.clear,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { functions: { invoke: vi.fn() } },
}));
vi.mock("@/hooks/useUserPreferences", () => ({
  useUserPreferences: () => ({
    preferences: {
      preferred_educational_level: "level2",
      preferred_exam_board: "AQA",
      curriculum_region: "GB",
    },
  }),
}));
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
const base = {
  open: true,
  onOpenChange: vi.fn(),
  onManual: vi.fn(),
  subjectName: "Biology",
  educationalLevel: "level3",
  examBoard: "OCR",
  curriculumRegion: "GB",
};
const ocr = {
  ...base,
  courseId: "ocr_alevel_biology_a_h420",
  paperId: "paper_3",
};
const confirm = () =>
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
const build = () =>
  fireEvent.click(screen.getByRole("button", { name: "Yes, build it" }));

const enterManualAssessment = (value: string) => {
  fireEvent.change(screen.getByLabelText("Assessment"), {
    target: { value: "__manual" },
  });
  fireEvent.change(screen.getByLabelText("Assessment name (manual)"), {
    target: { value },
  });
};
const openCourseSettings = () =>
  fireEvent.click(screen.getByRole("button", { name: "Use course settings or a reviewed source" }));

const openUpload = () => {
  const button = screen.queryByRole("button", { name: "Upload syllabus" });
  if (button) fireEvent.click(button);
};

const findAssessments = async () => {
  const button = await screen.findByRole("button", { name: "Find assessments" });
  await waitFor(() => expect(button).toBeEnabled());
  fireEvent.click(button);
};
it("GCSE Physics reuses saved level and asks for board, paper and tier without technical inputs", () => {
  render(
    <ExamProfileBuilder
      {...base}
      subjectName="Physics"
      educationalLevel="level2"
      examBoard={null}
      api={vi.fn()}
    />,
  );
  openCourseSettings();
  expect(screen.getByLabelText("Exam board")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Exam board"), {
    target: { value: "AQA" },
  });
  expect(screen.getByLabelText("Paper")).toBeInTheDocument();
  expect(screen.getByLabelText("Tier")).toBeInTheDocument();
  expect(screen.queryByLabelText("Educational level")).not.toBeInTheDocument();
  expect(
    screen.getByLabelText("Course / specification code").closest("details"),
  ).not.toHaveAttribute("open");
  expect(
    screen
      .getByLabelText("Specification version / teaching dates (optional)")
      .closest("details"),
  ).not.toHaveAttribute("open");
});
it("a complete saved OCR Paper 3 choice opens one confirmation and makes no request beforehand", () => {
  const api = vi.fn();
  render(<ExamProfileBuilder {...ocr} api={api} />);
  expect(screen.getByRole("button", { name: "Yes, build it" })).toBeEnabled();
  expect(
    screen.getByRole("heading", {
      name: /OCR A-level Biology A.*Paper 3.*Unified biology/,
    }),
  ).toBeInTheDocument();
  expect(api).not.toHaveBeenCalled();
  expect(screen.queryByLabelText("Tier")).not.toBeInTheDocument();
});
it("approved preview is immediate but cannot save until the authoritative receipt arrives", async () => {
  let resolve: (v: any) => void;
  const api = vi.fn(
    (_input: Record<string, unknown>) =>
      new Promise<any>((r) => {
        resolve = r;
      }),
  );
  render(<ExamProfileBuilder {...ocr} initialMode="full_mock" api={api} />);
  build();
  expect(
    screen.getByRole("img", { name: "Examly-approved preset" }),
  ).toBeInTheDocument();
  expect(screen.getByText("70", { selector: "strong" })).toBeInTheDocument();
  expect(screen.getByText("90", { selector: "strong" })).toBeInTheDocument();
  expect(screen.queryByLabelText("Total marks")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Preparing…" })).toBeDisabled();
  await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
  const input = api.mock.calls[0][0];
  resolve!({
    proposal: templateFromPreset(String(input.presetId)),
    proposalId: crypto.randomUUID(),
  });
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "Save profile" })).toBeEnabled(),
  );
});
it("the exact OCR preset uses the existing server resolver without a model call or reservation", async () => {
  const choice = resolveBuilderChoice(
    builderInitialIdentity({
      subject: "Biology",
      board: "OCR",
      level: "level3",
      region: "GB",
      courseId: ocr.courseId,
      paperId: "paper_3",
    }),
    "short_practice",
  );
  const model = vi.fn(),
    reserve = vi.fn();
  const result = await proposeProfile(
    "synthetic-owner",
    {
      action: "propose",
      requestId: crypto.randomUUID(),
      identity: choice.identity,
      mode: "short_practice",
      presetId: choice.presetId,
      unverified: false,
    },
    {
      claim: async () => ({ state: "claimed" }),
      finish: async () => {},
      model,
      reserve,
      beginCall: vi.fn(),
      usage: vi.fn(),
      parsePdf: vi.fn(),
    },
  );
  expect(result.origin).toBe("catalogue");
  expect(result.template.marks).toBe(20);
  expect(model).not.toHaveBeenCalled();
  expect(reserve).not.toHaveBeenCalled();
});
it("ambiguous Edexcel Biology asks A versus B and never guesses", () => {
  const api = vi.fn();
  render(
    <ExamProfileBuilder {...base} examBoard="Pearson Edexcel" api={api} />,
  );
  openCourseSettings();
  expect(screen.getByLabelText("Course variant")).toHaveValue("");
  expect(
    screen.getByRole("option", { name: /Biology A \(Salters-Nuffield\)/ }),
  ).toBeInTheDocument();
  expect(
    within(screen.getByLabelText("Course variant")).getByRole("option", {
      name: /Biology B/,
    }),
  ).toBeInTheDocument();
  confirm();
  expect(screen.getByRole("alert")).toHaveTextContent(/won’t guess/);
  expect(api).not.toHaveBeenCalled();
});
it("explicit Biology A stays separate from Biology B and has no tier control", () => {
  render(
    <ExamProfileBuilder {...base} examBoard="Pearson Edexcel" api={vi.fn()} />,
  );
  openCourseSettings();
  fireEvent.change(screen.getByLabelText("Course variant"), {
    target: { value: "pearson_edexcel_alevel_biology_a_9bn0" },
  });
  enterManualAssessment("Paper 1");
  expect(screen.queryByLabelText("Tier")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Course / specification code")).toHaveValue(
    "9BN0",
  );
  expect(screen.getByText(/We need a source/)).toBeInTheDocument();
  confirm();
  expect(
    screen.queryByRole("button", { name: "Yes, build it" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("alert")).toHaveTextContent(/Add your syllabus/);
});
it("Biology B resolves its reviewed source, code and version without technical typing", () => {
  render(
    <ExamProfileBuilder {...base} examBoard="Pearson Edexcel" api={vi.fn()} />,
  );
  openCourseSettings();
  fireEvent.change(screen.getByLabelText("Course variant"), {
    target: { value: "pearson_edexcel_alevel_biology_b_9bi0" },
  });
  fireEvent.change(screen.getByLabelText("Paper"), {
    target: { value: "9bi0_01" },
  });
  confirm();
  expect(
    screen.getByText(/reviewed official source for this course/),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Yes, build it" })).toBeEnabled();
  expect(
    screen.queryByRole("img", { name: "Examly-approved preset" }),
  ).not.toBeInTheDocument();
});
it("international age bands do not become UK qualifications or approved presets", () => {
  for (const region of ["US", "IN", "IB"]) {
    const i = builderInitialIdentity({
      subject: "Biology",
      board: "OCR",
      level: "level3",
      region,
    });
    expect(i.qualification).not.toBe("A-level");
    expect(builderCourses(i)).toHaveLength(0);
  }
});
it("unsupported university identity needs human names, not invented technical codes", () => {
  const i = builderInitialIdentity({
    subject: "Biology",
    board: "Example University",
    level: "undergrad",
    region: "US",
  });
  const r = resolveBuilderChoice(
    { ...i, component: "Final assessment" },
    "short_practice",
  );
  expect(identitySchema.safeParse(r.identity).success).toBe(true);
  expect(r.identity.course).toBe("College (4-year) Biology");
  expect(r.identity.specificationVersion).toBe("Not verified");
  expect(r.presetId).toBe("");
  expect(r.sourceId).toBe("");
});
it("Change details returns to human choices and retains the full-paper default without an API request", () => {
  const api = vi.fn();
  render(<ExamProfileBuilder {...ocr} api={api} />);
  fireEvent.click(screen.getByRole("button", { name: "Change details" }));
  expect(screen.queryByLabelText("Assessment mode")).not.toBeInTheDocument();
  expect(screen.getByText("Full paper profile.")).toBeVisible();
  confirm();
  expect(screen.getByText(/Full mock using your saved/)).toBeInTheDocument();
  expect(api).not.toHaveBeenCalled();
});
it("advanced specification override cannot silently retain the approved preset", () => {
  const i = builderInitialIdentity({
    subject: "Biology",
    board: "OCR",
    level: "level3",
    region: "GB",
    courseId: ocr.courseId,
    paperId: "paper_3",
  });
  const r = resolveBuilderChoice(
    { ...i, specificationVersion: "different-cohort" },
    "short_practice",
  );
  expect(r.presetId).toBe("");
  expect(r.sourceId).toBe("");
  expect(r.identity.specificationVersion).toBe("different-cohort");
});
it("clear teaching and first-exam dates do not block an otherwise exact approved course", () => {
  const i = builderInitialIdentity({
    subject: "Biology",
    board: "OCR",
    level: "level3",
    region: "GB",
    courseId: ocr.courseId,
    paperId: "paper_3",
  });
  const normal = resolveBuilderChoice(i, "short_practice");
  const hinted = resolveBuilderChoice(
    { ...i, specificationVersion: "First teaching 2015, first exams 2017" },
    "short_practice",
  );
  expect(hinted.presetId).toBe(normal.presetId);
  expect(hinted.identity).toEqual(normal.identity);
  expect(hinted.presetId).not.toBe("");
});
it("saved board and tier stay visible in the summary and can be changed deliberately", () => {
  render(
    <ExamProfileBuilder
      {...base}
      subjectName="Physics"
      educationalLevel="level2"
      examBoard="AQA"
      assessmentTier="higher"
      api={vi.fn()}
    />,
  );
  openCourseSettings();
  expect(screen.queryByLabelText("Exam board")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Change details" }));
  expect(screen.getByLabelText("Exam board")).toHaveValue("AQA");
  expect(screen.getByLabelText("Tier")).toHaveValue("higher");
});

it("the existing editor passes saved Settings level, region and board into the builder", () => {
  render(
    <ExamProfileModal
      open
      onOpenChange={vi.fn()}
      subjectName="Physics"
      subjectColor="#2c4d9f"
      availableTopics={[]}
      onSave={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Build profile for me" }));
  const summary = screen.getByRole("complementary", { name: "Build summary" });
  expect(within(summary).getByText("GCSE")).toBeVisible();
  expect(within(summary).getByText("Physics · AQA")).toBeVisible();
  expect(screen.getByLabelText("Educational level")).not.toBeVisible();
});
it("an uploaded university syllabus discovers identity before confirmation and shows a simple editable preview", async () => {
  const calls: any[] = [];
  const discovered = {
    ...templateFixture().identity,
    country: "US",
    educationSystem: "US",
    stage: "University",
    qualification: "College (4-year)",
    organisation: "Example University",
    course: "BIO101",
    component: "Final assessment",
    specificationVersion: "2026",
    tier: "not_tiered" as const,
  };
  const template = templateFixture();
  template.identity = discovered;
  template.mode = "full_mock";
  const evidence = await ownerEvidence();
  evidence.identity = discovered;
  const proposal = {
    proposalVersion: 1 as const,
    promptVersion: 1 as const,
    origin: "source_backed_ai" as const,
    template,
    evidence,
    evidenceVersion: await evidenceFingerprint(evidence),
    presetId: null,
    profileSettings: null,
  };
  let stage: "needs_details" | "identifying" | "ready" | "drafting" | "complete" = "needs_details";
  let jobId = "";
  const job = () => ({
    jobId,
    stage,
    revision: 1,
    guidedAssessment: true as const,
    identity: discovered,
    mode: "full_mock" as const,
    progress: { completed: stage === "identifying" ? 0 : 1, total: 2 },
    message: "Source processing",
    ...(stage === "needs_details" ? {
      assessmentReview: true as const,
      assessmentChoices: [{ id: "doc-final", kind: "assessment" as const, label: "Final assessment" }],
      suggestedAssessmentId: "doc-final",
    } : {}),
    ...(stage === "complete" ? { proposalId: jobId, proposal } : {}),
  });
  const api: BuilderApi = async (input) => {
    calls.push(input);
    if (input.action === "prepare_source") {
      jobId = String(input.requestId);
      return { job: job() };
    }
    if (input.action === "answer_source") {
      expect(input).toMatchObject({ jobId, answers: { assessment: "doc-final" } });
      stage = "identifying";
      return { job: job() };
    }
    if (input.action === "advance_source") {
      stage = stage === "identifying" ? "ready" : "complete";
      return { job: job() };
    }
    if (input.action === "confirm_source") {
      expect(input.identity).toEqual(discovered);
      stage = "drafting";
      return { job: job() };
    }
    if (input.action === "save")
      return { profile: { id: crypto.randomUUID() } };
    throw Error("Unexpected request");
  };
  render(
    <ExamProfileBuilder
      {...base}
      curriculumRegion="US"
      educationalLevel="undergrad"
      examBoard="Example University"
      api={api}
    />,
  );

  openUpload();
  expect(
    screen.queryByLabelText("Does everyone sit the same assessment?"),
  ).not.toBeInTheDocument();
  const bytes = new TextEncoder().encode(syllabus);
  fireEvent.change(screen.getByLabelText("Syllabus or assessment brief"), {
    target: {
      files: [
        {
          name: "brief.txt",
          type: "text/plain",
          size: bytes.length,
          arrayBuffer: async () => bytes.buffer,
        },
      ],
    },
  });
  await findAssessments();
  fireEvent.click(await screen.findByRole("radio", { name: "Final assessment" }));
  expect(calls.map(call => call.action)).toEqual(["prepare_source"]);
  fireEvent.click(screen.getByRole("button", { name: "Confirm assessment" }));
  const read = await screen.findByRole("button", { name: "Read assessment" });
  expect(calls.map(call => call.action)).toEqual(["prepare_source", "answer_source"]);
  fireEvent.click(read);
  const review = await screen.findByRole("button", { name: "Review profile" });
  expect(calls.map((call) => call.action)).toEqual([
    "prepare_source",
    "answer_source",
    "advance_source",
  ]);
  expect(calls[0].mode).toBe("full_mock");
  expect(calls[0].identity.specificationVersion).toBe("Not verified");
  expect(calls[0].uploads).toHaveLength(1);
  expect(Object.keys(calls[0].uploads[0]).sort()).toEqual([
    "base64",
    "contentType",
  ]);
  fireEvent.click(review);
  await screen.findByRole("region", { name: "AI exam profile editor" });
  fireEvent.click(screen.getByRole("tab", { name: "Syllabus & source" }));
  expect(screen.getByText("Source-backed AI draft")).toBeVisible();
  expect(
    screen.queryByRole("img", { name: "Examly-approved preset" }),
  ).not.toBeInTheDocument();
  // Removing the local copy after a checked draft must not destroy its server receipt.
  fireEvent.click(screen.getByRole("button", { name: "Remove brief.txt" }));
  expect(screen.getByRole("button", { name: "Save profile" })).toBeEnabled();
  expect(screen.queryByLabelText("Profile name")).not.toBeInTheDocument();
  expect(
    screen.queryByLabelText("Time limit (minutes)"),
  ).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("tab", { name: "Exam settings" }));
  fireEvent.change(screen.getByLabelText("Profile name"), {
    target: { value: "My university revision" },
  });
  fireEvent.change(screen.getByLabelText("Time limit (minutes)"), {
    target: { value: "31" },
  });
  expect(screen.getByRole("button", { name: "Save profile" })).toBeEnabled();
  expect(screen.getByText("Custom assessment", { selector: "span" })).toBeVisible();
  fireEvent.change(screen.getByLabelText("Time limit (minutes)"), {
    target: { value: "30" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
  await waitFor(() =>
    expect(calls.at(-1).profileName).toBe("My university revision"),
  );
  expect(calls.at(-1).template.durationMinutes).toBe(30);
  expect(calls.at(-1).template.mode).toBe("full_mock");
});

it("changing an assessment removes the previous preview before a new build", async () => {
  const api: BuilderApi = async (input) => ({
    proposalId: crypto.randomUUID(),
    proposal: templateFromPreset(String(input.presetId)),
  });
  render(<ExamProfileBuilder {...ocr} api={api} />);
  build();
  await screen.findByRole("button", { name: "Edit profile" });
  fireEvent.click(screen.getByRole("button", { name: "Change assessment" }));
  expect(
    screen.queryByRole("button", { name: "Save profile" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Edit profile" }),
  ).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Paper"), {
    target: { value: "paper_2" },
  });
  confirm();
  expect(screen.getByRole("heading", { name: /Paper 2/ })).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Save profile" }),
  ).not.toBeInTheDocument();
});

it("changing a saved board reveals cleared course and paper choices", () => {
  render(<ExamProfileBuilder {...ocr} api={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Change details" }));
  fireEvent.change(screen.getByLabelText("Exam board"), {
    target: { value: "Pearson Edexcel" },
  });
  expect(screen.getByLabelText("Course variant")).toHaveValue("");
  expect(screen.getByLabelText("Assessment")).toHaveValue("");
  confirm();
  expect(screen.getByRole("alert")).toHaveTextContent(/course variants/);
});

it("switching the level to university updates the institution flow without Advanced", () => {
  render(<ExamProfileBuilder {...ocr} api={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: "Change details" }));
  fireEvent.change(screen.getByLabelText("Educational level"), {
    target: { value: "Undergraduate / Bachelor's" },
  });
  expect(screen.getByLabelText("Institution or exam board")).toHaveValue("");
  expect(screen.getByLabelText("Assessment")).toBeInTheDocument();
  expect(screen.queryByLabelText("Tier")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Education stage")).toHaveValue("University");
});

it("switching accounts clears a prepared preview and closes the builder", async () => {
  const closed = vi.fn();
  const api: BuilderApi = async (input) => ({
    proposalId: crypto.randomUUID(),
    proposal: templateFromPreset(String(input.presetId)),
  });
  const view = render(
    <ExamProfileBuilder
      {...ocr}
      accountId="owner-one"
      onOpenChange={closed}
      api={api}
    />,
  );
  build();
  await screen.findByRole("button", { name: "Edit profile" });
  view.rerender(
    <ExamProfileBuilder
      {...ocr}
      accountId="owner-two"
      onOpenChange={closed}
      api={api}
    />,
  );
  expect(closed).toHaveBeenCalledWith(false);
  expect(
    screen.queryByRole("button", { name: "Save profile" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("img", { name: "Examly-approved preset" }),
  ).not.toBeInTheDocument();
});

it("rejects oversized bundles before creating a source job", async () => {
  const api = vi.fn();
  render(
    <ExamProfileBuilder
      {...base}
      educationalLevel="undergrad"
      curriculumRegion="US"
      examBoard="Example University"
      api={api}
    />,
  );

  openUpload();
  const arrayBuffer = vi.fn();
  fireEvent.change(screen.getByLabelText("Syllabus or assessment brief"), {
    target: {
      files: [
        {
          name: "large.pdf",
          type: "application/pdf",
          size: 3_000_001,
          arrayBuffer,
        },
      ],
    },
  });
  expect(screen.getByRole("alert")).toHaveTextContent(
    /3 MB each and 6 MB together/,
  );
  expect(arrayBuffer).not.toHaveBeenCalled();
  expect(api).not.toHaveBeenCalled();
});

it("resuming a saved source request checks status without starting paid processing", async () => {
  const jobId = crypto.randomUUID();
  pending.read.mockResolvedValueOnce({ jobId });
  const identity = templateFixture().identity;
  const api = vi.fn(async (input: Record<string, unknown>) => {
    expect(input).toEqual({ action: "source_status", jobId });
    return {
      job: {
        jobId,
        stage: "identifying" as const,
        identity,
        mode: "short_practice" as const,
        progress: { completed: 0, total: 2 },
        message: "Finding assessment rules",
      },
    };
  });
  render(
    <ExamProfileBuilder
      {...base}
      educationalLevel="undergrad"
      curriculumRegion="US"
      examBoard="Example University"
      api={api}
    />,
  );
  await screen.findByRole("button", { name: "Resume request" });
  expect(api).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Resume request" }));
  await screen.findByRole("button", { name: "Continue processing" });
  expect(api).toHaveBeenCalledTimes(1);
});

it("cancelling Start again keeps the builder and its unfinished request open", async () => {
  pending.read.mockResolvedValueOnce({ jobId: crypto.randomUUID() });
  const onOpenChange = vi.fn();
  const api = vi.fn();
  render(
    <ExamProfileBuilder
      {...base}
      onOpenChange={onOpenChange}
      educationalLevel="undergrad"
      curriculumRegion="US"
      examBoard="Example University"
      api={api}
    />,
  );
  await screen.findByRole("button", { name: "Resume request" });
  fireEvent.click(screen.getByRole("button", { name: "Start again" }));
  const confirmation = screen.getByRole("alertdialog");
  fireEvent.pointerDown(
    within(confirmation).getByRole("button", { name: "Keep current build" }),
  );
  fireEvent.click(
    within(confirmation).getByRole("button", { name: "Keep current build" }),
  );
  await waitFor(() =>
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
  );
  expect(screen.getByRole("button", { name: "Resume request" })).toBeVisible();
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(pending.clear).not.toHaveBeenCalled();
  expect(api).not.toHaveBeenCalled();
});

it("Escape dismisses Start again without closing or clearing the current build", async () => {
  pending.read.mockResolvedValueOnce({ jobId: crypto.randomUUID() });
  const onOpenChange = vi.fn();
  const api = vi.fn();
  render(<ExamProfileBuilder {...base} onOpenChange={onOpenChange}
    educationalLevel="undergrad" curriculumRegion="US" examBoard="Example University" api={api} />);
  await screen.findByRole("button", { name: "Resume request" });
  fireEvent.click(screen.getByRole("button", { name: "Start again" }));
  expect(screen.getByRole("alertdialog")).toBeVisible();
  fireEvent.keyDown(document, { key: "Escape", code: "Escape" });
  await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
  expect(screen.getByRole("button", { name: "Resume request" })).toBeVisible();
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(pending.clear).not.toHaveBeenCalled();
  expect(api).not.toHaveBeenCalled();
});

it("a lost source-preparation response keeps the same receipt for a free status check", async () => {
  const calls: any[] = [];
  const api: BuilderApi = async (input) => {
    calls.push(input);
    if (input.action === "prepare_source")
      throw Error("Connection interrupted");
    return {
      job: {
        jobId: String(input.jobId),
        stage: "identifying",
        identity: templateFixture().identity,
        mode: "full_mock",
        progress: { completed: 0, total: 2 },
        message: "Finding assessment rules",
      },
    };
  };
  render(
    <ExamProfileBuilder
      {...base}
      educationalLevel="undergrad"
      curriculumRegion="US"
      examBoard="Example University"
      api={api}
    />,
  );

  openUpload();
  const bytes = new TextEncoder().encode(syllabus);
  fireEvent.change(screen.getByLabelText("Syllabus or assessment brief"), {
    target: {
      files: [
        {
          name: "brief.txt",
          type: "text/plain",
          size: bytes.length,
          arrayBuffer: async () => bytes.buffer,
        },
      ],
    },
  });
  await findAssessments();
  await screen.findByText("Connection interrupted");
  expect(pending.remember).toHaveBeenCalledWith("Biology", calls[0].requestId);
  fireEvent.click(screen.getByRole("button", { name: "Resume request" }));
  await screen.findByRole("button", { name: "Continue processing" });
  expect(calls).toHaveLength(2);
  expect(calls[1]).toEqual({
    action: "source_status",
    jobId: calls[0].requestId,
  });
  expect(pending.clear).not.toHaveBeenCalled();
});

it("a registered AI draft can close and resume its completed receipt without another proposal", async () => {
  const evidence = resolveRegisteredSource("pearson-9bi0-01-issue4");
  const proposal = {
    proposalVersion: 1 as const,
    promptVersion: 1 as const,
    origin: "source_backed_ai" as const,
    template: pearsonTemplate("full_mock"),
    evidence,
    evidenceVersion: await evidenceFingerprint(evidence),
    presetId: null,
    profileSettings: null,
  };
  const calls: any[] = [];
  let resolveProposal: ((value: any) => void) | undefined;
  let receipt = "";
  const api: BuilderApi = async (input) => {
    calls.push(input);
    if (input.action === "propose") {
      receipt = String(input.requestId);
      return new Promise((resolve) => {
        resolveProposal = resolve;
      });
    }
    if (input.action === "source_status")
      return {
        job: {
          jobId: receipt,
          stage: "complete",
          mode: "full_mock",
          identity: proposal.template.identity,
          progress: { completed: 1, total: 1 },
          message: "Your profile is ready",
          proposalId: receipt,
          proposal,
          canAdvance: false,
        },
      };
    if (input.action === "save")
      return { profile: { id: crypto.randomUUID() } };
    throw Error("No paid stage may be repeated");
  };
  const props = {
    ...base,
    examBoard: "Pearson Edexcel",
    courseId: "pearson_edexcel_alevel_biology_b_9bi0",
    paperId: "9bi0_01",
    initialMode: "full_mock" as const,
    api,
  };
  const view = render(<ExamProfileBuilder {...props} />);
  build();
  await waitFor(() => expect(resolveProposal).toBeTypeOf("function"));
  expect(pending.remember).toHaveBeenCalledWith("Biology", receipt);
  fireEvent.click(
    screen.getByRole("button", { name: "Close profile builder" }),
  );
  view.rerender(<ExamProfileBuilder {...props} open={false} />);
  resolveProposal!({ proposalId: receipt, proposal });
  await Promise.resolve();
  expect(pending.clear).not.toHaveBeenCalled();
  pending.read.mockResolvedValueOnce({ jobId: receipt });
  view.rerender(<ExamProfileBuilder {...props} initialMode="short_practice" />);
  await screen.findByRole("button", { name: "Resume request" });
  fireEvent.click(screen.getByRole("button", { name: "Resume request" }));
  await screen.findByRole("region", { name: "AI exam profile editor" });
  fireEvent.click(screen.getByRole("tab", { name: "Syllabus & source" }));
  expect(calls.map((call) => call.action)).toEqual([
    "propose",
    "source_status",
  ]);
  expect(screen.getByText("Source-backed AI draft")).toBeInTheDocument();
  expect(
    screen.getByText("Full mock", { selector: "span" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Save profile" })).toBeEnabled();
  expect(pending.clear).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
  await waitFor(() =>
    expect(pending.clear).toHaveBeenCalledWith("Biology", receipt),
  );
  expect(calls.at(-1).template.mode).toBe("full_mock");
});

it("a running legacy receipt offers free progress checks and cannot advance a new source stage", async () => {
  const jobId = crypto.randomUUID();
  pending.read.mockResolvedValueOnce({ jobId });
  const api = vi.fn(async (input: Record<string, unknown>) => {
    expect(input).toEqual({ action: "source_status", jobId });
    return {
      job: {
        jobId,
        stage: "drafting" as const,
        mode: "short_practice" as const,
        progress: { completed: 0, total: 1 },
        message: "Your profile is still being prepared",
        canAdvance: false,
      },
    };
  });
  render(<ExamProfileBuilder {...ocr} api={api} />);
  await screen.findByRole("button", { name: "Resume request" });
  fireEvent.click(screen.getByRole("button", { name: "Resume request" }));
  await screen.findByRole("button", { name: "Check progress" });
  expect(
    screen.queryByRole("button", { name: "Continue processing" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Yes, build it" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Close" })).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Check progress" }));
  await waitFor(() => expect(api).toHaveBeenCalledTimes(2));
  expect(pending.clear).not.toHaveBeenCalled();
});

it("keeps the selected A-level Physics paper visible when its separate Advanced code is invalid", async () => {
  pending.read.mockResolvedValue(null);
  const api = vi.fn();
  render(
    <ExamProfileBuilder
      {...base}
      subjectName="Physics"
      examBoard="aqa"
      api={api}
    />,
  );
  openCourseSettings();
  expect(screen.getByText("AQA · Physics")).toBeVisible();
  expect(screen.getByText(/Using your saved A-level settings/)).toBeVisible();
  const paper = screen.getByLabelText("Paper");
  fireEvent.change(paper, { target: { value: "paper_1" } });
  expect(paper).toBeVisible();
  expect(
    within(paper).getByRole("option", { name: "Paper 1" }),
  ).toBeInTheDocument();
  const code = screen.getByLabelText("Paper / component code");
  expect(code).toHaveValue("7408/1");
  fireEvent.change(code, { target: { value: "7408/2" } });
  expect(paper).toHaveValue("paper_1");
  confirm();
  expect(
    screen
      .getAllByRole("alert")
      .some((node) => /does not match Paper 1/.test(node.textContent || "")),
  ).toBe(true);
  expect(api).not.toHaveBeenCalled();
  fireEvent.change(code, { target: { value: "7408/1" } });
  expect(paper).toHaveValue("paper_1");
  expect(paper).toBeVisible();
});

it("retains visible source files after cancelled or invalid replacement and after choosing a source URL", async () => {
  pending.read.mockResolvedValue(null);
  const api = vi.fn();
  render(
    <ExamProfileBuilder
      {...base}
      curriculumRegion="US"
      educationalLevel="undergrad"
      examBoard="Example University"
      api={api}
    />,
  );
  openUpload();
  const input = screen.getByLabelText("Syllabus or assessment brief");
  const bytes = new TextEncoder().encode(syllabus);
  const file = {
    name: "retained-brief.txt",
    type: "text/plain",
    size: bytes.length,
    arrayBuffer: async () => bytes.buffer,
  };
  fireEvent.change(input, { target: { files: [file] } });
  expect(within(await screen.findByRole("list", { name: "Attached source files" })).getByText("retained-brief.txt")).toBeVisible();
  const inspected = localInspection.inspect.mock.calls.length;
  fireEvent.change(input, { target: { files: [] } });
  expect(within(screen.getByRole("list", { name: "Attached source files" })).getByText("retained-brief.txt")).toBeVisible();
  fireEvent.change(input, {
    target: {
      files: [
        {
          name: "oversize.pdf",
          type: "application/pdf",
          size: 3_000_001,
          arrayBuffer: vi.fn(),
        },
      ],
    },
  });
  expect(within(screen.getByRole("list", { name: "Attached source files" })).getByText("retained-brief.txt")).toBeVisible();
  expect(screen.getByText(/Your attached files are unchanged/)).toBeVisible();
  expect(screen.queryByLabelText("Assessment mode")).not.toBeInTheDocument();
  openCourseSettings();
  expect(screen.getByText("Full paper profile.")).toBeVisible();
  fireEvent.change(screen.getByLabelText("Official specification URL"), {
    target: { value: "https://example.edu/brief.pdf" },
  });
  expect(within(screen.getByRole("list", { name: "Attached source files" })).getByText("retained-brief.txt")).toBeVisible();
  expect(screen.getByText("Not used for this build")).toBeVisible();
  expect(localInspection.inspect).toHaveBeenCalledTimes(inspected);
  expect(api).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", { name: "Remove retained-brief.txt" }),
  );
  expect(screen.queryByText("retained-brief.txt")).not.toBeInTheDocument();
});

it("requires the Physics Paper 3 option before a source request can start", () => {
  pending.read.mockResolvedValue(null);
  const api = vi.fn();
  render(
    <ExamProfileBuilder
      {...base}
      subjectName="Physics"
      examBoard="AQA"
      api={api}
    />,
  );
  openCourseSettings();
  fireEvent.change(screen.getByLabelText("Paper"), {
    target: { value: "paper_3" },
  });
  expect(screen.getByLabelText("Paper option")).toBeVisible();
  expect(screen.getByLabelText("Paper")).toHaveValue("paper_3");
  confirm();
  expect(screen.getByRole("alert")).toHaveTextContent(
    /Choose the optional topic/,
  );
  expect(api).not.toHaveBeenCalled();
});

it.each([
  { override: null, intent: "source", expected: "Not verified" },
  { override: "Version 1.4 July 2026", intent: "explicit", expected: "Version 1.4 July 2026" },
  { override: "", intent: "source", expected: "Not verified" },
  { override: "First teaching 2015, first exams 2017", intent: "source", expected: "First teaching 2015, first exams 2017" },
])("distinguishes the catalogue edition from a deliberate upload override ($intent / $override)", async ({ override, intent, expected }) => {
  pending.read.mockResolvedValue(null);
  const calls: Record<string, any>[] = [];
  const api: BuilderApi = async (input) => {
    calls.push(input);
    return {
      job: {
        jobId: String(input.requestId),
        stage: "ready",
        mode: "full_mock",
        identity: {
          ...identitySchema.parse(input.identity),
          specificationVersion: "Version 1.3 1 June 2017",
        },
        progress: { completed: 1, total: 1 },
        message: "Ready to confirm.",
      },
    };
  };
  render(<ExamProfileBuilder {...base} subjectName="Physics" examBoard="AQA" api={api} />);
  openCourseSettings();
  fireEvent.change(screen.getByLabelText("Paper"), { target: { value: "paper_1" } });
  const version = screen.getByLabelText("Specification version / teaching dates (optional)");
  expect(version).toHaveValue("");
  if (override !== null) {
    // Clearing a former explicit override restores detection from the source.
    fireEvent.change(version, { target: { value: "Version 1.4 July 2026" } });
    fireEvent.change(version, { target: { value: override } });
  }
  expect(screen.queryByLabelText("Assessment mode")).not.toBeInTheDocument();
  openUpload();
  const bytes = new TextEncoder().encode("A-level Physics 7408 specification\nVersion 1.3 1 June 2017\nPaper 1 7408/1");
  fireEvent.change(screen.getByLabelText("Syllabus or assessment brief"), {
    target: { files: [{ name: "physics-2017.txt", type: "text/plain", size: bytes.length, arrayBuffer: async () => bytes.buffer }] },
  });
  expect(within(await screen.findByRole("list", { name: "Attached source files" })).getByText("physics-2017.txt")).toBeVisible();
  await findAssessments();
  await screen.findByRole("button", { name: "Yes, build it" });
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ action: "prepare_source", specificationVersionIntent: intent, identity: { specificationVersion: expected } });
  expect(screen.getByText("Syllabus edition: Version 1.3 1 June 2017")).toBeVisible();
});

it("keeps the upload, date context and mode while a targeted source choice corrects the paper before an explicit retry", async () => {
  pending.read.mockResolvedValue(null);
  const dates = "First teaching 2015, first exams 2017";
  const calls: Record<string, any>[] = [];
  const api: BuilderApi = async (input) => {
    calls.push(input);
    expect(input.action).toBe("prepare_source");
    return {
      job: {
        jobId: String(input.requestId),
        stage: calls.length === 1 ? "needs_details" : "ready",
        mode: "full_mock",
        identity: {
          ...identitySchema.parse(input.identity),
          specificationVersion: "v1.4-july-2026",
        },
        progress: { completed: 0, total: 1 },
        message: "We need a little more assessment information.",
        ...(calls.length === 1
          ? {
              needs: ["Which assessment in this source are you preparing for?"],
              assessmentChoices: [
                {
                  id: "wrong-course",
                  label: "Paper 2",
                  kind: "paper",
                  componentCode: "7407/2",
                },
                {
                  id: "source-paper-two",
                  label: "Paper 2",
                  kind: "paper",
                  componentCode: "7408/2",
                },
              ],
            }
          : {}),
      },
    };
  };
  render(
    <ExamProfileBuilder
      {...base}
      subjectName="Physics"
      examBoard="aqa"
      api={api}
    />,
  );
  openCourseSettings();
  fireEvent.change(screen.getByLabelText("Paper"), {
    target: { value: "paper_1" },
  });
  expect(screen.queryByLabelText("Assessment mode")).not.toBeInTheDocument();
  expect(screen.getByText("Full paper profile.")).toBeVisible();
  fireEvent.change(
    screen.getByLabelText("Specification version / teaching dates (optional)"),
    { target: { value: dates } },
  );
  openUpload();
  const bytes = new TextEncoder().encode(
    "A-level\nPaper 2\n7408/2\n85 marks\nTime allowed 2 hours",
  );
  fireEvent.change(screen.getByLabelText("Syllabus or assessment brief"), {
    target: {
      files: [
        {
          name: "physics-spec.txt",
          type: "text/plain",
          size: bytes.length,
          arrayBuffer: async () => bytes.buffer,
        },
      ],
    },
  });
  expect(within(await screen.findByRole("list", { name: "Attached source files" })).getByText("physics-spec.txt")).toBeVisible();
  await findAssessments();
  const recovery = await screen.findByLabelText(
    "Assessment found in your source",
  );
  expect(
    screen.queryByText("We need a little more assessment information."),
  ).not.toBeInTheDocument();
  expect(
    screen.getAllByText(
      "Which assessment in this source are you preparing for?",
    ),
  ).toHaveLength(1);
  expect(calls).toHaveLength(1);
  expect(calls[0].identity).toMatchObject({
    qualification: "A-level",
    organisation: "AQA",
    course: "7408",
    component: "paper_1",
    specificationVersion: dates,
  });
  fireEvent.change(recovery, { target: { value: "wrong-course" } });
  expect(screen.getByRole("alert")).toHaveTextContent(
    /does not match your selected course/,
  );
  expect(screen.getByLabelText("Paper")).toHaveValue("paper_1");
  expect(calls).toHaveLength(1);
  expect(screen.getByRole("button", { name: "Read syllabus" })).toBeDisabled();
  await waitFor(() =>
    expect(
      screen.getByRole("group", { name: "Assessment clarification" }),
    ).toHaveFocus(),
  );
  expect(
    screen.queryByText("We need a source for this course"),
  ).not.toBeInTheDocument();
  fireEvent.change(recovery, { target: { value: "source-paper-two" } });
  expect(
    screen.queryByLabelText("Assessment found in your source"),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("heading", { name: "Add your syllabus" })).toBeVisible();
  expect(screen.queryByLabelText("Assessment mode")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Specification edition (optional)")).toHaveValue(dates);
  expect(within(screen.getByRole("list", { name: "Attached source files" })).getByText("physics-spec.txt")).toBeVisible();
  expect(calls).toHaveLength(1);
  expect(pending.clear).toHaveBeenCalledWith("Physics", calls[0].requestId);
  await findAssessments();
  await screen.findByRole("button", { name: "Yes, build it" });
  expect(calls).toHaveLength(2);
  expect(calls[1].identity).toMatchObject({
    component: "paper_2",
    specificationVersion: dates,
  });
  expect(calls[1].mode).toBe("full_mock");
  expect(calls[1].uploads).toEqual(calls[0].uploads);
  expect(calls[1].requestId).not.toBe(calls[0].requestId);
});

it("a named option source choice preserves Astrophysics and cannot silently switch to another option", async () => {
  pending.read.mockResolvedValue(null);
  const calls: Record<string, any>[] = [];
  const api: BuilderApi = async (input) => {
    calls.push(input);
    if (calls.length > 1)
      return {
        job: {
          jobId: String(input.requestId),
          stage: "ready",
          mode: "full_mock",
          identity: identitySchema.parse(input.identity),
          progress: { completed: 1, total: 2 },
          message: "Ready to confirm.",
        },
      };
    return {
      job: {
        jobId: String(input.requestId),
        stage: "needs_details",
        mode: "full_mock",
        identity: identitySchema.parse(input.identity),
        progress: { completed: 0, total: 1 },
        message: "We need a little more assessment information.",
        needs: ["Which assessment in this source are you preparing for?"],
        assessmentChoices: [
          {
            id: "medical",
            label: "Medical physics",
            kind: "component",
            componentCode: "7408/3BB",
          },
          {
            id: "astro",
            label: "Astrophysics",
            kind: "component",
            componentCode: "7408/3BA",
          },
        ],
      },
    };
  };
  render(
    <ExamProfileBuilder
      {...base}
      subjectName="Physics"
      examBoard="AQA"
      api={api}
    />,
  );
  openCourseSettings();
  fireEvent.change(screen.getByLabelText("Paper"), {
    target: { value: "paper_3" },
  });
  fireEvent.change(screen.getByLabelText("Paper option"), {
    target: { value: "astrophysics" },
  });
  openUpload();
  const bytes = new TextEncoder().encode(
    "A-level\nComponent: Astrophysics\n7408/3BA\n35 marks",
  );
  fireEvent.change(screen.getByLabelText("Syllabus or assessment brief"), {
    target: {
      files: [
        {
          name: "astro.txt",
          type: "text/plain",
          size: bytes.length,
          arrayBuffer: async () => bytes.buffer,
        },
      ],
    },
  });
  expect(within(await screen.findByRole("list", { name: "Attached source files" })).getByText("astro.txt")).toBeVisible();
  await findAssessments();
  const recovery = await screen.findByLabelText(
    "Assessment found in your source",
  );
  expect(calls[0].identity.module).toBe("astrophysics");
  fireEvent.change(recovery, { target: { value: "medical" } });
  expect(screen.getByRole("alert")).toHaveTextContent(
    /does not match your selected course/,
  );
  expect(screen.getByLabelText("Paper option")).toHaveValue("astrophysics");
  expect(calls).toHaveLength(1);
  fireEvent.change(recovery, { target: { value: "astro" } });
  expect(screen.getByRole("heading", { name: "Add your syllabus" })).toBeVisible();
  expect(within(screen.getByRole("list", { name: "Attached source files" })).getByText("astro.txt")).toBeVisible();
  expect(calls).toHaveLength(1);
  await findAssessments();
  await screen.findByRole("button", { name: "Yes, build it" });
  expect(calls).toHaveLength(2);
  expect(calls[1].identity).toMatchObject({
    component: "paper_3",
    module: "astrophysics",
  });
  fireEvent.click(screen.getByRole("button", { name: "Change details" }));
  expect(screen.getByLabelText("Paper option")).toHaveValue("astrophysics");
});

it("shows one missing question, retains the upload and read, and continues the same server job", async () => {
  pending.read.mockResolvedValue(null);
  const calls: Record<string, any>[] = [];
  let receipt = "",
    savedIdentity: ReturnType<typeof identitySchema.parse>;
  const missing = [
    {
      field: "assessment" as const,
      question: "Which assessment in your source should we use?",
      choices: [{ value: "document-paper-2", label: "Paper 2" }],
    },
    {
      field: "source_pages" as const,
      question: "Which PDF pages describe this assessment?",
    },
  ];
  const api: BuilderApi = async (input) => {
    calls.push(input);
    if (input.action === "prepare_source") {
      receipt = String(input.requestId);
      savedIdentity = identitySchema.parse(input.identity);
      return {
        job: {
          jobId: receipt,
          stage: "needs_details",
          revision: 7,
          identity: savedIdentity,
          mode: "full_mock",
          progress: { completed: 0, total: 1 },
          message: "One detail is missing.",
          missingItems: missing,
        },
      };
    }
    expect(input.action).toBe("answer_source");
    expect(input.jobId).toBe(receipt);
    expect(input).not.toHaveProperty("uploads");
    if (calls.length === 2) {
      expect(input.revision).toBe(7);
      expect(input.answers).toEqual({ assessment: "document-paper-2" });
      savedIdentity = { ...savedIdentity, component: "7408/2" };
      return {
        job: {
          jobId: receipt,
          stage: "needs_details",
          revision: 8,
          identity: savedIdentity,
          mode: "full_mock",
          progress: { completed: 0, total: 1 },
          message: "One detail is missing.",
          missingItems: [missing[1]],
        },
      };
    }
    expect(input.revision).toBe(8);
    expect(input.answers).toEqual({ source_pages: "9-10" });
    return {
      job: {
        jobId: receipt,
        stage: "ready",
        revision: 9,
        identity: savedIdentity,
        mode: "full_mock",
        progress: { completed: 1, total: 2 },
        message: "Ready to confirm.",
      },
    };
  };
  render(
    <ExamProfileBuilder
      {...base}
      subjectName="Physics"
      examBoard="AQA"
      api={api}
    />,
  );
  openCourseSettings();
  fireEvent.change(screen.getByLabelText("Paper"), {
    target: { value: "paper_1" },
  });
  openUpload();
  const bytes = new TextEncoder().encode(
    "A-level\nPaper 2\n7408/2\n85 marks\n2 hours",
  );
  fireEvent.change(screen.getByLabelText("Syllabus or assessment brief"), {
    target: {
      files: [
        {
          name: "combined-spec.txt",
          type: "text/plain",
          size: bytes.length,
          arrayBuffer: async () => bytes.buffer,
        },
      ],
    },
  });
  expect(within(await screen.findByRole("list", { name: "Attached source files" })).getByText("combined-spec.txt")).toBeVisible();
  await findAssessments();
  const question = await screen.findByLabelText(missing[0].question);
  const inspections = localInspection.inspect.mock.calls.length;
  expect(screen.getAllByRole("combobox")).toHaveLength(1);
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.queryByLabelText(missing[1].question)).not.toBeInTheDocument();
  expect(
    screen.queryByLabelText("Paper / component code"),
  ).not.toBeInTheDocument();
  expect(screen.queryByLabelText("Assessment mode")).not.toBeInTheDocument();
  expect(
    screen.queryByLabelText("Syllabus or assessment brief"),
  ).not.toBeInTheDocument();
  expect(screen.getByText("combined-spec.txt")).toBeVisible();
  expect(
    screen.getByRole("button", { name: "Remove combined-spec.txt" }),
  ).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Change" }));
  expect(screen.getByLabelText("Paper")).toHaveValue("paper_1");
  fireEvent.click(screen.getByRole("button", { name: "Back to question" }));
  expect(calls).toHaveLength(1);
  expect(pending.clear).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText(missing[0].question), {
    target: { value: "document-paper-2" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  const pages = await screen.findByLabelText(missing[1].question);
  expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  expect(screen.getAllByRole("textbox")).toHaveLength(1);
  expect(screen.getByText("combined-spec.txt")).toBeVisible();
  fireEvent.change(pages, { target: { value: "9-10" } });
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  await screen.findByRole("button", { name: "Yes, build it" });
  expect(
    screen.getByRole("heading", { name: /We’ll build.*Paper 2/ }),
  ).toBeVisible();
  expect(calls.map((call) => call.action)).toEqual([
    "prepare_source",
    "answer_source",
    "answer_source",
  ]);
  expect(localInspection.inspect).toHaveBeenCalledTimes(inspections);
  expect(pending.clear).not.toHaveBeenCalled();
  expect(screen.getByText("combined-spec.txt")).toBeVisible();
});

async function assessmentReviewFixture(options: {
  code?: string;
  courseCode?: string;
  secondPaper?: boolean;
  identifiableByAi?: boolean;
  failedRead?: boolean;
} = {}) {
  pending.read.mockResolvedValue(null);
  const assessment = {
    id: "source-business-paper-1",
    label: "Paper 1 — Marketing, people and global businesses",
    canonicalComponent: options.code ?? "Paper 1",
    ...(options.code ? { componentCode: options.code } : {}),
    ...(options.courseCode ? { courseCode: options.courseCode } : {}),
    kind: "paper" as const,
  };
  const secondPaper = {
    id: "source-business-paper-2",
    label: "Paper 2 — Business activities, decisions and strategy",
    canonicalComponent: "9BS0/02",
    componentCode: "9BS0/02",
    courseCode: "9BS0",
    kind: "paper" as const,
  };
  const choices = options.secondPaper ? [assessment, secondPaper] : [assessment];
  const calls: Record<string, any>[] = [];
  let receipt = "";
  let selectedIdentity: ReturnType<typeof identitySchema.parse>;
  const api: BuilderApi = async input => {
    calls.push(input);
    const common = {
      jobId: receipt, mode: "full_mock" as const, guidedAssessment: true as const,
      progress: { completed: 0, total: 2 }, message: "Check the assessment details.",
    };
    if (input.action === "prepare_source") {
      receipt = String(input.requestId);
      selectedIdentity = identitySchema.parse(input.identity);
      return { job: {
        ...common, jobId: receipt, identity: selectedIdentity, stage: "needs_details",
        revision: 1, assessmentReview: true,
        ...(options.identifiableByAi
          ? { assessmentChoices: [], canIdentifyAssessment: true as const }
          : { assessmentChoices: choices }),
      } };
    }
    expect(input.jobId).toBe(receipt);
    if (input.action === "identify_source") {
      expect(input.revision).toBe(1);
      return { job: {
        ...common, identity: selectedIdentity!, stage: "needs_details", revision: 2,
        assessmentReview: true, assessmentChoices: choices, suggestedAssessmentId: assessment.id,
      } };
    }
    if (input.action === "answer_source") {
      const selected = choices.find(choice => (input.answers as { assessment: string }).assessment === choice.id);
      if (!selected) throw Error("Choose a detected assessment.");
      const enteredCode = (input.manualComponentCode as { value: string } | undefined)?.value;
      if (selected.componentCode && enteredCode && selected.componentCode !== enteredCode) {
        throw new Error("This code does not match the selected assessment in your source.");
      }
      return { job: {
        ...common, identity: { ...selectedIdentity!, component: selected.canonicalComponent },
        stage: "identifying", revision: 3, canAdvance: true,
      } };
    }
    if (input.action === "advance_source" && options.failedRead) {
      return { job: {
        ...common, identity: selectedIdentity!, stage: "failed", revision: 4, canAdvance: false,
        message: "This build stopped safely. Your saved profiles are unchanged.",
      } };
    }
    throw Error("Unexpected request " + input.action);
  };
  const onOpenChange = vi.fn();
  render(<ExamProfileBuilder {...base} subjectName="Unreviewed Business" examBoard="Edexcel" api={api} onOpenChange={onOpenChange} />);
  openUpload();
  const bytes = new TextEncoder().encode("A-level Business\nPaper 1\nMarketing, people and global businesses\n100 marks");
  fireEvent.change(screen.getByLabelText("Syllabus or assessment brief"), { target: { files: [
    { name: "business.txt", type: "text/plain", size: bytes.length, arrayBuffer: async () => bytes.buffer },
  ] } });
  await findAssessments();
  if (!options.identifiableByAi) fireEvent.click(await screen.findByRole("radio", { name: /Paper 1 — Marketing/ }));
  return { calls, onOpenChange, assessment, secondPaper };
}

function editAssessmentDetails() {
  fireEvent.click(screen.getByText("Edit assessment details", { exact: true }));
}

it("fills the assessment details from the selected paper and confirms it without manual overrides", async () => {
  const { calls, assessment, secondPaper } = await assessmentReviewFixture({
    code: "9BS0/01", courseCode: "9BS0", secondPaper: true,
  });
  editAssessmentDetails();
  const name = screen.getByLabelText("Assessment display name");
  const courseCode = screen.getByLabelText("Course / specification code");
  const componentCode = screen.getByLabelText("Paper / component code");
  expect(name).toHaveValue(assessment.label);
  expect(courseCode).toHaveValue("9BS0");
  expect(componentCode).toHaveValue("9BS0/01");

  fireEvent.click(screen.getByRole("radio", { name: /Paper 2 — Business activities/ }));
  expect(name).toHaveValue(secondPaper.label);
  expect(courseCode).toHaveValue("9BS0");
  expect(componentCode).toHaveValue("9BS0/02");
  expect(within(screen.getByRole("complementary", { name: "Build summary" })).getByText(secondPaper.label)).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Confirm assessment" }));
  await screen.findByRole("button", { name: "Read assessment" });
  expect(calls.map(call => call.action)).toEqual(["prepare_source", "answer_source"]);
  expect(calls[1].answers).toEqual({ assessment: secondPaper.id });
  expect(calls[1]).not.toHaveProperty("assessmentName");
  expect(calls[1]).not.toHaveProperty("courseCode");
  expect(calls[1]).not.toHaveProperty("manualComponentCode");
});

it("lets students correct conflicting course settings and check the same attachment again", async () => {
  const calls: Record<string, any>[] = [];
  const assessment = {
    id: "source-business-paper-2",
    label: "Paper 2 — Business activities, decisions and strategy",
    canonicalComponent: "9BS0/02",
    componentCode: "9BS0/02",
    courseCode: "9BS0",
    kind: "paper" as const,
  };
  const mismatch = "The source qualification does not match your selected course.";
  const api: BuilderApi = async input => {
    calls.push(input);
    expect(input.action).toBe("prepare_source");
    const identity = identitySchema.parse(input.identity);
    return { job: {
      jobId: String(input.requestId), identity, mode: "full_mock", stage: "needs_details",
      revision: 1, guidedAssessment: true, assessmentReview: true,
      progress: { completed: 0, total: 1 }, message: "Check the assessment details.",
      ...(identity.qualification === "GCSE" ? { assessmentScopeConflict: true as const, needs: [mismatch] } : {
        assessmentChoices: [assessment], suggestedAssessmentId: assessment.id,
      }),
    } };
  };
  render(<ExamProfileBuilder {...base} subjectName="Unreviewed Business" educationalLevel="level2" examBoard="Edexcel" api={api} />);
  const bytes = new TextEncoder().encode("A-level Business\nPaper 2: Business activities, decisions and strategy (9BS0/02)");
  fireEvent.change(screen.getByLabelText("Syllabus or assessment brief"), { target: { files: [
    { name: "business.txt", type: "text/plain", size: bytes.length, arrayBuffer: async () => bytes.buffer },
  ] } });
  await findAssessments();
  expect(await screen.findByRole("alert")).toHaveTextContent(mismatch);
  expect(screen.queryByLabelText("Assessment name (manual)")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Edit course details" }));
  expect(within(screen.getByRole("list", { name: "Attached source files" })).getByText("business.txt")).toBeVisible();
  const level = screen.getByLabelText("Educational level");
  expect(level).toBeVisible();
  fireEvent.change(level, { target: { value: "A-level" } });
  await findAssessments();
  expect(await screen.findByRole("radio", { name: /Paper 2 — Business activities/ })).toBeChecked();
  expect(calls.map(call => call.action)).toEqual(["prepare_source", "prepare_source"]);
  expect(calls.map(call => call.identity.qualification)).toEqual(["GCSE", "A-level"]);
  expect(calls[1].uploads).toEqual(calls[0].uploads);
  expect(calls[1].requestId).not.toBe(calls[0].requestId);
});

it("groups long assessment lists and shows the checked read for an unsupported question-choice layout", async () => {
  const choices = [
    ["1C", "The Tudors"], ["1D", "Stuart Britain"], ["1F", "Industrialisation"],
    ["1G", "Britain transformed"], ["1H", "Tsarist Russia"], ["2B", "The Wars of the Roses"],
    ["2E", "The English Revolution"], ["2F", "The Sun King"], ["2G", "The Birth of the USA"],
  ].map(([code, title]) => ({
    id: `history-${code}`, label: `${code} ${title}`, componentCode: code,
    courseCode: "7042", kind: "component" as const, parentComponent: `Component ${code[0]}`,
  }));
  const coursework = {
    id: "history-investigation", label: "Component 3 — Historical investigation",
    kind: "component" as const, courseCode: "7042", nonExamAssessment: true as const,
  };
  const tudors = choices[0];
  const identity = {
    ...builderInitialIdentity({ subject: "History", board: "AQA", level: "level3", region: "GB" }),
    course: "7042", component: "1C", specificationVersion: "Version 1.6", tier: "not_tiered" as const,
  };
  let jobId = "";
  const api = vi.fn<BuilderApi>(async input => {
    const common = {
      identity, mode: "full_mock" as const, guidedAssessment: true as const,
      assessmentChoices: [...choices, coursework], progress: { completed: 0, total: 1 },
    };
    if (input.action === "prepare_source") {
      jobId = String(input.requestId);
      return { job: { ...common, jobId, stage: "needs_details", revision: 1,
        message: "Check the assessment details.", assessmentReview: true } };
    }
    expect(input.jobId).toBe(jobId);
    if (input.action === "answer_source") {
      expect(input.answers).toEqual({ assessment: tudors.id });
      return { job: { ...common, jobId, stage: "identifying", revision: 2,
        message: "Read the selected assessment.", assessmentConfirmed: true, confirmedAssessmentId: tudors.id } };
    }
    if (input.action === "advance_source") return { job: {
      ...common, jobId, stage: "needs_details", revision: 3, assessmentUnsupported: true, canAdvance: false,
      assessmentFacts: { marks: 80, durationMinutes: 150, topicCount: 4 },
      message: "The source has a question-choice layout.",
      missingItems: [{ field: "source", question: "Add the assessment overview for the selected course." }],
    } };
    throw Error(`Unexpected request ${String(input.action)}`);
  });
  render(<ExamProfileBuilder {...base} subjectName="History" examBoard="AQA" api={api} />);
  const bytes = new TextEncoder().encode("AQA A-level History\n1C The Tudors");
  fireEvent.change(screen.getByLabelText("Syllabus or assessment brief"), { target: { files: [
    { name: "history.txt", type: "text/plain", size: bytes.length, arrayBuffer: async () => bytes.buffer },
  ] } });
  await findAssessments();
  const picker = await screen.findByRole("combobox", { name: "Choose an assessment" });
  const breadth = within(picker).getByRole("group", { name: "Component 1" });
  const depth = within(picker).getByRole("group", { name: "Component 2" });
  expect(within(breadth).getByRole("option", { name: tudors.label })).toBeEnabled();
  expect(within(depth).getByRole("option", { name: "2B The Wars of the Roses" })).toBeEnabled();
  expect(within(picker).getByRole("option", { name: /Historical investigation.*Coursework/ })).toBeDisabled();

  fireEvent.change(picker, { target: { value: tudors.id } });
  editAssessmentDetails();
  expect(screen.getByLabelText("Course / specification code")).toHaveValue("7042");
  expect(screen.getByLabelText("Paper / component code")).toHaveValue("1C");
  fireEvent.click(screen.getByRole("button", { name: "Confirm assessment" }));
  fireEvent.click(await screen.findByRole("button", { name: "Read assessment" }));
  expect(await screen.findByText(/clearly specifies how many are offered/)).toBeVisible();
  expect(screen.getByText("80", { exact: true })).toBeVisible();
  expect(screen.getByText("150 minutes")).toBeVisible();
  expect(screen.getByText("4", { selector: "dd" })).toBeVisible();
  expect(screen.queryByLabelText("Syllabus or assessment brief")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Review profile" })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Choose another assessment" }));
  expect(await screen.findByRole("combobox", { name: "Choose an assessment" })).toHaveValue(tudors.id);
  expect(api.mock.calls.map(([input]) => input.action)).toEqual(["prepare_source", "answer_source", "advance_source"]);
});

it("shows practice settings before drafting and saving without labelling them as source facts", async () => {
  const jobId = crypto.randomUUID();
  pending.read.mockResolvedValueOnce({ jobId });
  const evidence = await ownerEvidence();
  const passage = "BIO101 Final. Written examination with a range of question types. This assessment is untiered. 6 marks; 30 minutes. Cells and Enzymes. No calculator allowed.";
  evidence.documents[0].locations[0].text = passage;
  evidence.documents[0].checksum = await checksum(passage);
  evidence.facts.formats = [];
  evidence.facts.selection = "unknown";
  evidence.claims = evidence.claims.filter(c => !["formats", "selection"].includes(c.field));
  evidence.claims.push({ field: "written_paper", documentId: "owner-doc", locationId: "brief",
    rule: "mandatory", quote: "Written examination" });
  const notices = writtenPracticeNotices(evidence);
  expect(notices).toHaveLength(2);
  const template: ProfileTemplate = { ...templateFixture(), mode: "full_mock" };
  discloseWrittenResponseDefaults(template, evidence);
  const proposal = { proposalVersion: 1 as const, promptVersion: 1 as const, template,
    origin: "source_backed_ai" as const, evidence, evidenceVersion: await evidenceFingerprint(evidence),
    presetId: null, profileSettings: null };
  const api = vi.fn<BuilderApi>(async input => {
    const view = { jobId, mode: template.mode, identity: template.identity, guidedAssessment: true as const,
      assessmentConfirmed: true, message: "Assessment checked", progress: { completed: 1, total: 2 } };
    if (input.action === "source_status") return { job: { ...view, stage: "ready", revision: 5, practiceDefaults: notices } };
    if (input.action === "confirm_source") return { job: { ...view, stage: "drafting", revision: 6 } };
    if (input.action === "advance_source") return { job: { ...view, stage: "complete", revision: 7, proposalId: jobId, proposal } };
    if (input.action === "save") return { profile: { id: crypto.randomUUID() } };
    throw Error(`Unexpected request ${String(input.action)}`);
  });
  render(<ExamProfileBuilder {...base} educationalLevel="undergrad" curriculumRegion="US" examBoard="Example University" api={api} />);
  fireEvent.click(await screen.findByRole("button", { name: "Resume request" }));
  const settingsNotice = () => screen.getByRole("note", { name: "Examly practice settings" });
  const review = await screen.findByRole("button", { name: "Review profile" });
  for (const notice of notices) expect(within(settingsNotice()).getByText(notice)).toBeVisible();
  expect(api.mock.calls.map(([input]) => input.action)).toEqual(["source_status"]);
  fireEvent.click(review);
  await screen.findByRole("region", { name: "AI exam profile editor" });
  for (const notice of notices) expect(within(settingsNotice()).getByText(notice)).toBeVisible();
  fireEvent.click(screen.getByRole("tab", { name: "Syllabus & source" }));
  fireEvent.click(screen.getByText("Assessment details from the source"));
  for (const label of ["Question formats", "Question choices"])
    expect(screen.getByText(label).nextElementSibling).toHaveTextContent("Not established");
  for (const notice of notices) expect(screen.getByText(notice)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
  await waitFor(() => expect(pending.clear).toHaveBeenCalledWith("Biology", jobId));
  expect(api.mock.calls.map(([input]) => input.action)).toEqual(["source_status", "confirm_source", "advance_source", "save"]);
  expect(api.mock.calls.at(-1)?.[0].template).toMatchObject({ mode: "full_mock", warnings: notices });
});

it("resumes the checked History source, reviews the choice layout out of 80, and saves all three essays", async () => {
  const jobId = crypto.randomUUID();
  pending.read.mockResolvedValueOnce({ jobId });
  const identity = identitySchema.parse({
    ...builderInitialIdentity({ subject: "History", board: "AQA", level: "level3", region: "GB" }),
    course: "7042", component: "1E", specificationVersion: "Version 1.6", tier: "not_tiered",
  });
  const heading = "1E Russia in the Age of Absolutism and Enlightenment";
  const topic = "Peter the Great";
  const essayChoice = "Section B – two from three essays (2 x 25 marks)";
  const excerpt = [
    "AQA A-level History 7042. This assessment is untiered. 80 marks. 150 minutes.", topic,
    "Section A – one compulsory question linked to historical interpretations (30 marks). Three extracts will be provided.",
    essayChoice,
  ].join("\n");
  const evidence = await ownerEvidence();
  evidence.identity = identity;
  evidence.documents[0] = {
    ...evidence.documents[0], title: "Synthetic History specification", kind: "specification",
    version: identity.specificationVersion, locations: [{ id: "brief", page: 1, section: "Assessment", text: excerpt }],
  };
  evidence.facts = { ...evidence.facts, marks: 80, durationMinutes: 150, topics: [topic],
    calculator: "unknown", formats: ["long_form"], selection: "optional" };
  evidence.claims = [
    ["marks", "80 marks"], ["durationMinutes", "150 minutes"], ["topics", topic],
    ["tier", "untiered"], ["formats", "essays"], ["selection", essayChoice],
  ].map(([field, quote]) => ({ field, quote, documentId: "owner-doc", locationId: "brief", rule: "mandatory" }));
  const essayGroup = (id: string, marks: number): ProfileTemplate["sections"][number]["groups"][number] => ({
    id, parts: [{ id: `${id}-part`, topic, marks, response: "long_form", demand: "AO3", resource: "none" }],
  });
  const sectionA = essayGroup("extract", 30);
  sectionA.parts[0] = { ...sectionA.parts[0], resource: "passage", passageCount: 3 };
  const template: ProfileTemplate = { ...templateFixture(), identity, mode: "full_mock", marks: 80,
    durationMinutes: 150, topics: [topic], calculator: "unknown", designDecisions: [], sections: [
      { id: "A", title: "Section A", groups: [sectionA] },
      { id: "B", title: "Section B", answerCount: 2, groups: ["essay-2", "essay-3", "essay-4"].map(id => essayGroup(id, 25)) },
    ] };
  const proposal = { proposalVersion: 1 as const, promptVersion: 1 as const, template,
    origin: "source_backed_ai" as const, evidence, evidenceVersion: await evidenceFingerprint(evidence),
    presetId: null, profileSettings: null };
  const api = vi.fn<BuilderApi>(async input => {
    const view = { jobId, mode: "full_mock" as const, identity, guidedAssessment: true as const,
      assessmentConfirmed: true, assessmentName: heading, message: "History assessment checked",
      progress: { completed: 1, total: 2 } };
    if (input.action === "source_status") return { job: { ...view, stage: "ready", revision: 3,
      assessmentFacts: { marks: 80, durationMinutes: 150, topicCount: 1 } } };
    if (input.action === "confirm_source") return { job: { ...view, stage: "drafting", revision: 4 } };
    if (input.action === "advance_source") return { job: { ...view, stage: "complete", revision: 5,
      proposalId: jobId, proposal } };
    if (input.action === "save") return { profile: { id: crypto.randomUUID() } };
    throw Error(`Unexpected request ${String(input.action)}`);
  });
  render(<ExamProfileBuilder {...base} subjectName="History" examBoard="AQA" api={api} />);
  fireEvent.click(await screen.findByRole("button", { name: "Resume request" }));
  fireEvent.click(await screen.findByRole("button", { name: "Review profile" }));
  await screen.findByRole("region", { name: "AI exam profile editor" });
  expect(screen.queryByRole("note", { name: "Examly practice settings" })).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: "Exam settings" }));
  expect(screen.getByLabelText("Total marks")).toHaveValue(80);
  expect(screen.getByText(/Students can earn 80 marks/)).toBeVisible();
  fireEvent.click(screen.getByText("Question layout & advanced settings"));
  expect(screen.getByText(/Answer 2 of 3 questions/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Save profile" }));
  await waitFor(() => expect(pending.clear).toHaveBeenCalledWith("History", jobId));
  expect(api.mock.calls.map(([input]) => input.action)).toEqual(["source_status", "confirm_source", "advance_source", "save"]);
  expect(api.mock.calls.at(-1)?.[0].template).toMatchObject({ marks: 80, sections: [
    expect.objectContaining({ title: "Section A" }),
    expect.objectContaining({ title: "Section B", answerCount: 2, groups: [expect.any(Object), expect.any(Object), expect.any(Object)] }),
  ] });
});

it("allows a detected assessment without a code to continue with the code left blank", async () => {
  const { calls, assessment } = await assessmentReviewFixture();
  editAssessmentDetails();
  expect(screen.getByLabelText("Assessment display name")).toHaveValue(assessment.label);
  expect(screen.getByLabelText(/Course.*code/i)).toHaveValue("");
  expect(screen.getByLabelText(/Paper.*code/i)).toHaveValue("");
  fireEvent.click(screen.getByRole("button", { name: "Confirm assessment" }));
  await screen.findByRole("button", { name: "Read assessment" });
  expect(calls.map(call => call.action)).toEqual(["prepare_source", "answer_source"]);
  expect(calls[1].answers).toEqual({ assessment: assessment.id });
  expect(calls[1]).not.toHaveProperty("manualComponentCode");
  expect(calls[1]).not.toHaveProperty("uploads");
});

it("keeps the attachment and receipt when going back to the syllabus before confirming", async () => {
  const { calls, assessment } = await assessmentReviewFixture();
  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(within(screen.getByRole("list", { name: "Attached source files" })).getByText("business.txt")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Continue" }));
  expect(await screen.findByRole("radio", { name: /Paper 1 — Marketing/ })).toBeChecked();
  expect(calls).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Confirm assessment" }));
  await screen.findByRole("button", { name: "Read assessment" });
  expect(calls[1]).toMatchObject({ jobId: calls[0].requestId, answers: { assessment: assessment.id } });
});

it("clears a display name without reopening the confirmed source receipt", async () => {
  const { calls, assessment } = await assessmentReviewFixture({ code: "9BS0/01" });
  editAssessmentDetails();
  fireEvent.change(screen.getByLabelText("Assessment display name"), { target: { value: "Business revision" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm assessment" }));
  await screen.findByRole("button", { name: "Read assessment" });
  expect(within(screen.getByRole("complementary", { name: "Build summary" })).getByText("Business revision")).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Back" }));
  editAssessmentDetails();
  fireEvent.change(screen.getByLabelText("Assessment display name"), { target: { value: "" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm assessment" }));
  expect(await screen.findByRole("button", { name: "Read assessment" })).toBeEnabled();
  expect(within(screen.getByRole("complementary", { name: "Build summary" })).getByText(assessment.label)).toBeVisible();
  expect(calls.map(call => call.action)).toEqual(["prepare_source", "answer_source"]);
});

it("drops a cleared optional manual course code and keeps the same uploaded source", async () => {
  const { calls } = await assessmentReviewFixture();
  editAssessmentDetails();
  const input = screen.getByLabelText(/Course.*code/i);
  fireEvent.change(input, { target: { value: "9BS0" } });
  fireEvent.change(input, { target: { value: "" } });
  expect(calls).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Confirm assessment" }));
  await screen.findByRole("button", { name: "Read assessment" });
  expect(calls[1]).toMatchObject({ action: "answer_source", jobId: calls[0].requestId });
  expect(calls[1]).not.toHaveProperty("courseCode");
  expect(calls[1]).not.toHaveProperty("uploads");
});

it("confirms a manual paper code with the assessment without replacing the found source", async () => {
  const { calls, assessment, onOpenChange } = await assessmentReviewFixture();
  editAssessmentDetails();
  fireEvent.change(screen.getByLabelText(/Paper.*code/i), { target: { value: "9bs0/01" } });
  expect(calls).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Confirm assessment" }));
  await screen.findByRole("button", { name: "Read assessment" });
  expect(calls[1]).toMatchObject({
    action: "answer_source", jobId: calls[0].requestId, answers: { assessment: assessment.id },
    manualComponentCode: { value: "9BS0/01", confirmed: true },
  });
  expect(calls[1]).not.toHaveProperty("uploads");
  expect(onOpenChange).not.toHaveBeenCalledWith(false);
});

it("shows a conflict early if a typed code contradicts the code found for this paper", async () => {
  const { calls } = await assessmentReviewFixture({ code: "9BS0/01" });
  editAssessmentDetails();
  fireEvent.change(screen.getByLabelText(/Paper.*code/i), { target: { value: "9BS0/02" } });
  fireEvent.click(screen.getByRole("button", { name: "Confirm assessment" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(/does not match the selected assessment/i);
  expect(screen.queryByRole("button", { name: "Read assessment" })).not.toBeInTheDocument();
  expect(calls.every(call => call.action !== "advance_source")).toBe(true);
});

it("keeps a failed content read on the original confirmed receipt", async () => {
  const { calls } = await assessmentReviewFixture({ failedRead: true });
  fireEvent.click(screen.getByRole("button", { name: "Confirm assessment" }));
  fireEvent.click(await screen.findByRole("button", { name: "Read assessment" }));
  await screen.findByRole("button", { name: "Start new build" });
  expect(calls.map(call => call.action)).toEqual(["prepare_source", "answer_source", "advance_source"]);
  expect(calls[2]).toMatchObject({ jobId: calls[0].requestId });
  expect(within(screen.getByRole("complementary", { name: "Build summary" })).getByText("business.txt")).toBeVisible();
});

it("waits for an explicit optional AI identification request when the parser finds no assessment", async () => {
  const { calls, assessment } = await assessmentReviewFixture({
    identifiableByAi: true, code: "9BS0/01", courseCode: "9BS0",
  });
  const assist = await screen.findByRole("button", { name: /Find assessment with AI|Use AI to identify/i });
  expect(calls.map(call => call.action)).toEqual(["prepare_source"]);
  expect(screen.getByLabelText("Assessment name (manual)")).toBeVisible();
  fireEvent.click(assist);
  expect(await screen.findByRole("radio", { name: /Paper 1 — Marketing/ })).toBeChecked();
  expect(screen.queryByLabelText("Assessment name (manual)")).not.toBeInTheDocument();
  editAssessmentDetails();
  expect(screen.getByLabelText("Assessment display name")).toHaveValue(assessment.label);
  expect(screen.getByLabelText("Course / specification code")).toHaveValue("9BS0");
  expect(screen.getByLabelText("Paper / component code")).toHaveValue("9BS0/01");
  expect(calls.map(call => call.action)).toEqual(["prepare_source", "identify_source"]);
  expect(calls[1]).toMatchObject({ jobId: calls[0].requestId, revision: 1 });
  expect(screen.queryByRole("button", { name: "Read assessment" })).not.toBeInTheDocument();
});

it("changing a prefilled curriculum clears old authority and qualification, keeps custom fields editable and preserves language", () => {
  render(<ExamProfileBuilder {...base} subjectName="Mathématiques" outputLanguage="fr" api={vi.fn()} />);
  fireEvent.click(screen.getByText("Edit course details"));
  const country = screen.getByLabelText("Country or education system");
  fireEvent.change(country, { target: { value: "F" } });
  fireEvent.change(country, { target: { value: "France" } });
  expect(country).toBeVisible();
  expect(screen.getByLabelText("Educational level")).toHaveValue("");
  expect(screen.getByLabelText("Institution or exam board")).toHaveValue("");
  for (const [label, value] of [
    ["Educational level", "Baccalauréat général"],
    ["Institution or exam board", "Ministère de l’Éducation nationale"],
  ]) {
    const field = screen.getByLabelText(label);
    fireEvent.change(field, { target: { value: value.slice(0, 1) } });
    fireEvent.change(field, { target: { value } });
    expect(field).toBeVisible();
    expect(field).toHaveValue(value);
  }
  expect(screen.getByLabelText("Exam and feedback language")).toHaveValue("fr");
  expect(screen.getByLabelText("Source language")).toHaveValue("");
  fireEvent.click(screen.getByRole("checkbox", { name: /no tier system/i }));
  expect(screen.getByRole("checkbox", { name: /no tier system/i })).toBeChecked();
  fireEvent.change(country, { target: { value: "GB" } });
  expect(screen.queryByRole("checkbox", { name: /no tier system/i })).toBeNull();
});
