export interface SourceValidationIssue {
  attempt: number;
  stage: "extraction" | "draft";
  code: string;
  field?: string;
  message: string;
}
export interface SourceValidationRecord extends SourceValidationIssue {
  /** Private owned checkpoint only; never returned by sourceJobView. */
  detail: string;
}

export type SourceIdentityField = "country" | "educationSystem" | "stage" | "qualification" |
  "subject" | "organisation" | "course" | "component" | "specificationVersion" | "tier" |
  "institution" | "module" | "mode" | "sourceLanguage" | "outputLanguage" | "tierApplicability";
const identityNames: Record<SourceIdentityField, string> = {
  sourceLanguage: "source language", outputLanguage: "exam language", tierApplicability: "tier applicability",
  country: "country", educationSystem: "education system", stage: "education stage",
  qualification: "qualification", subject: "subject", organisation: "exam board or institution",
  course: "course code", component: "paper or assessment", specificationVersion: "specification edition",
  tier: "tier", institution: "institution", module: "optional topic or module", mode: "practice mode",
};
/** Schema-owned field and reason only; rejected values never enter public diagnostics. */
export class SourceIdentityValidationError extends Error {
  constructor(public field: SourceIdentityField, public reason: "conflict" | "removed" | "reference" = "conflict") {
    super(`Assessment identity ${reason}: ${field}.`);
  }
}
export class SourceCallUncertainError extends Error {
  constructor(public reason: "timeout" | "busy" | "unavailable" | "interrupted" = "interrupted") {
    super("The source service did not confirm this call's outcome.");
  }
}

/** Safe messages built from verified numeric bounds or fixed rule text only. */
export class AssessmentStructureError extends Error {
  constructor(public field: "exerciseCount" | "exerciseMarks" | "selection" | "formats" | "languageMarks" | "marks" | "durationMinutes", message: string) {
    super(message);
  }
}

/** Controlled student-facing reasons, without rejected JSON, quotes or tokens. */
export function sourceValidationRecord(
  error: unknown,
  stage: SourceValidationIssue["stage"],
  attempt: number,
): SourceValidationRecord {
  const detail = error instanceof Error ? error.message : "Validation failed.";
  let code = "invalid_structure",
    field: string | undefined;
  let message =
    stage === "draft"
      ? "The draft did not match the supported profile structure."
      : "The returned assessment data did not match the supported source format.";
  if (error instanceof SourceIdentityValidationError) {
    return {
      attempt: Math.max(1, Math.min(3, attempt)), stage,
      code: error.reason === "reference" ? "missing_reference" : "identity_conflict",
      field: error.field,
      message: error.reason === "reference"
        ? `The returned ${identityNames[error.field]} needs a matching source reference.`
        : error.reason === "removed"
          ? `The returned assessment omitted the selected ${identityNames[error.field]}.`
          : `The returned ${identityNames[error.field]} did not match your selection.`,
      detail: detail.slice(0, 800),
    };
  }
  if (error instanceof SourceCallUncertainError) {
    const step = stage === "draft" ? "preparing the profile" : "reading the assessment";
    const reasons = {
      timeout: `The AI service timed out while ${step}.`,
      busy: `The AI service limited requests while ${step}.`,
      unavailable: `The AI service was unavailable while ${step}.`,
      interrupted: `The AI response was interrupted while ${step}.`,
    };
    return { attempt: Math.max(1, Math.min(3, attempt)), stage,
      code: "provider_outcome_unknown",
      message: reasons[error.reason],
      detail };
  }
  if (error instanceof AssessmentStructureError) {
    const code = error.field === "selection" ? "unsupported_selection" : "contradictory_fact";
    return { attempt: Math.max(1, Math.min(3, attempt)), stage, code, field: error.field, message: error.message, detail };
  }
  const missing = detail.match(
    /Known source fact lacks a mandatory reference: (\w+)/,
  );
  if (missing) {
    code = "missing_reference";
    field = missing[1];
    const names: Record<string, string> = {
      topics: "The topic list",
      marks: "The mark total",
      durationMinutes: "The duration",
      tier: "The tier",
      formats: "The question formats",
      selection: "The question-choice rule",
      calculator: "The calculator rule",
      mathsRequirement: "The mathematical requirement",
      practicalRequirement: "The practical requirement",
    };
    message = `${names[field] ?? "An assessment fact"} needs a matching source reference.`;
  } else if (
    /reference does not resolve|reference could not be matched|location.*not in the document/i.test(
      detail,
    )
  ) {
    code = "unmatched_quote";
    message =
      "A quoted source passage did not match the supplied document text.";
  } else if (/topic.*not supported|topics are outside/i.test(detail)) {
    code = "unsupported_fact";
    field = "topics";
    // The rejected topic name stays in the private detail only; student-facing
    // reasons never echo rejected model output.
    message =
      "The topic list was not fully supported by the quoted syllabus text.";
  } else if (/Single-select MCQs require one mark|True\/false requires/.test(detail)) {
    code = "unsupported_fact";
    field = "formats";
    message = "Use one mark for each single-select or true/false item. Split a longer exercise into separate parts.";
  } else if (/Selection count exceeds|Optional alternatives must|Section choice counts|Optional groups contradict/i.test(detail)) {
    code = "unsupported_selection";
    field = "selection";
    message = "Match the required number of choices and give each alternative the same achievable marks.";
  } else if (/totals\/duration/i.test(detail)) {
    code = "contradictory_fact";
    message =
      "The draft's total marks or duration did not match the assessment evidence.";
  } else if (/marks/i.test(detail)) {
    code = "contradictory_fact";
    field = "marks";
    message = "The mark total did not match the assessment evidence.";
  } else if (/duration/i.test(detail)) {
    code = "contradictory_fact";
    field = "durationMinutes";
    message = "The duration did not match the assessment evidence.";
  } else if (/calculator/i.test(detail)) {
    code = "unsupported_fact";
    field = "calculator";
    message =
      "Calculator use needs explicit assessment instructions; a maths-skills example is insufficient.";
  } else if (/tier|Foundation|Higher/i.test(detail)) {
    code = "unsupported_fact";
    field = "tier";
    message =
      "The tier could not be verified from the selected course or source evidence.";
  } else if (/selection|optional|compulsory/i.test(detail)) {
    code = "unsupported_selection";
    field = "selection";
    message =
      "The question-choice rule needs matching assessment instructions.";
  } else if (/Response format|unsupported source format/i.test(detail)) {
    code = "unsupported_fact";
    field = "formats";
    message =
      "The question formats need direct support in the assessment instructions.";
  } else if (/Requirement is not supported/i.test(detail)) {
    code = "unsupported_fact";
    field = /mathsRequirement/.test(detail)
      ? "mathsRequirement"
      : "practicalRequirement";
    message =
      "An assessment requirement needs a complete matching source quote.";
  } else if (
    /different specification|specification.*while your|different course|different paper|assessment.*confirmed|different optional|course.*differs/i.test(
      detail,
    )
  ) {
    code = "identity_conflict";
    message =
      "The source or draft describes different assessment details from those selected.";
  } else if (
    /authority|ownership|checksum|Every supplied document|Duplicate source/i.test(
      detail,
    )
  ) {
    code = "source_identity";
    message = "The source identity or references could not be verified.";
  }
  return {
    attempt: Math.max(1, Math.min(3, attempt)),
    stage,
    code,
    ...(field ? { field } : {}),
    message,
    detail: detail.slice(0, 800),
  };
}
