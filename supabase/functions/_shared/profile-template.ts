import { profileLanguageInstructions } from "./profile-language.ts";
import { assessmentRuleInstructions } from "./assessment-rules.ts";
import { z } from "zod";
import { printedPlanMarks, type PaperPlan, type PlanChoiceSection, type PlannedPart } from "./paper-contract-types.ts";

export const TEMPLATE_VERSION = 1;
const label = z.string().trim().min(1).max(180);
// Provider replies may use null for inapplicable labels. Keep missing labels
// canonical so explicit null cannot change an identity or its receipt key.
const optionalIdentityLabel = label.nullable().transform(value => value ?? undefined).optional();
export const MAX_TOPIC_EDIT_CHARACTERS = 100_000;
const topicEditSchema = z.object({
  topic: z.string().min(1).max(180),
  label: label.optional(),
  notes: z.string().max(1000).optional(),
}).strict();
const languageTag = z.string().max(35).regex(/^[A-Za-z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$/).refine(tag => {
  try { return Intl.getCanonicalLocales(tag).length === 1; } catch { return false; }
}).optional();

export const identitySchema = z
  .object({
    country: label,
    sourceLanguage: languageTag,
    outputLanguage: languageTag,
    // A student declaration of applicability is distinct from a cited
    // "not_tiered" source fact. Missing still means unknown.
    tierApplicability: z.literal("not_applicable").optional(),
    educationSystem: label,
    stage: label,
    qualification: label,
    subject: label,
    organisation: label,
    course: label,
    component: label,
    specificationVersion: label,
    tier: z.enum(["foundation", "higher", "not_tiered"]).nullable(),
    institution: optionalIdentityLabel,
    module: optionalIdentityLabel,
  })
  .strict();
const partSchema = z
  .object({
    id: label,
    topic: label,
    // An unusable advisory hint should not consume a structural repair.
    skillFocus: z.string().trim().min(1).max(100).optional().catch(undefined),
    marks: z.number().int().min(1).max(30),
    response: z.enum(["mcq_single", "short_answer", "long_form"]),
    mcqStyle: z.literal("true_false").nullable().transform(value => value ?? undefined).optional(),
    demand: z.enum(["AO1", "AO2", "AO3"]),
    resource: z.enum(["none", "data_table", "graph", "diagram", "passage"]),
    passageCount: z.number().int().min(1).max(5).optional(),
  })
  .strict()
  .refine((part) => part.passageCount === undefined || part.resource === "passage", {
    path: ["passageCount"],
    message: "A passage count requires a passage resource.",
  });
export const templateSchema = z
  .object({
    schemaVersion: z.literal(1),
    identity: identitySchema,
    mode: z.enum(["full_mock", "short_practice", "custom"]),
    marks: z.number().int().min(1).max(300),
    durationMinutes: z.number().int().min(1).max(360),
    topics: z.array(label).min(1).max(400),
    /** Topics the student added that the source did not list. Absent on older templates. */
    addedTopics: z.array(label).max(40).optional(),
    /** User-owned presentation only; never changes canonical topic/part identities. */
    topicEdits: z.array(topicEditSchema).max(400).optional(),
    calculator: z.enum(["allowed", "not_allowed", "unknown"]),
    sections: z
      .array(
        z
          .object({
            id: label,
            title: label,
            answerCount: z.number().int().min(1).max(50).optional(),
            groups: z
              .array(
                z
                  .object({
                    id: label,
                    parts: z.array(partSchema).min(1).max(10),
                  })
                  .strict(),
              )
              .min(1)
              .max(50),
          })
          .strict(),
      )
      .min(1)
      .max(8),
    warnings: z.array(z.string().max(500)).max(20),
    designDecisions: z.array(z.string().max(500)).max(20),
  })
  .strict()
  .superRefine((template, context) => {
    const seen = new Set<string>();
    let characters = 0;
    for (const [index, edit] of (template.topicEdits ?? []).entries()) {
      if (seen.has(edit.topic))
        context.addIssue({ code: "custom", path: ["topicEdits", index, "topic"],
          message: "Duplicate topic edit identity." });
      seen.add(edit.topic);
      if (template.topics.filter(topic => topic === edit.topic).length !== 1)
        context.addIssue({ code: "custom", path: ["topicEdits", index, "topic"],
          message: "Topic edits must belong to one saved canonical topic." });
      characters += edit.topic.length + (edit.label?.length ?? 0) + (edit.notes?.length ?? 0);
    }
    if (characters > MAX_TOPIC_EDIT_CHARACTERS)
      context.addIssue({ code: "custom", path: ["topicEdits"],
        message: "Topic edits exceed the saved text capacity." });
  });
export type ProfileTemplate = z.infer<typeof templateSchema>;
/** Model drafts (including repairs) cannot impersonate a user's topic edits. */
export function parseModelTemplate(raw: unknown): ProfileTemplate {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    const { addedTopics: _addedTopics, topicEdits: _topicEdits, ...draft } =
      raw as Record<string, unknown>;
    return templateSchema.parse(draft);
  }
  return templateSchema.parse(raw);
}
export type TemplateIdentity = z.infer<typeof identitySchema>;

export function canDeclareNoTier(identity: TemplateIdentity) {
  return identity.tier === null &&
    !/\b(?:i?gcse|gce|a[ -]?level|as[ -]?level)\b/i.test(identity.qualification) &&
    (!/^(?:gb|uk|united kingdom|great britain|england|wales|scotland|northern ireland)$/i.test(identity.country.trim()) ||
      identity.stage === "University");
}
export function tierNotApplicable(identity: TemplateIdentity) {
  return identity.tierApplicability === "not_applicable" && canDeclareNoTier(identity);
}
export type TemplateOrigin =
  | "catalogue"
  | "source_backed_ai"
  | "model_knowledge_ai"
  | "manual";
export function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  return (
    "{" +
    Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v))
      .join(",") +
    "}"
  );
}
export async function checksum(value: string | Uint8Array): Promise<string> {
  const bytes =
    typeof value === "string" ? new TextEncoder().encode(value) : value;
  return Array.from(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", bytes as BufferSource),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
}
function sectionAchievableMarks(totals: number[], take: number): number | null {
  if (!Number.isInteger(take) || take < 1 || take > totals.length ||
      totals.some(total => !Number.isFinite(total) || total <= 0)) return null;
  if (take === totals.length) return totals.reduce((sum, total) => sum + total, 0);
  return new Set(totals).size === 1 ? take * totals[0] : null;
}

/** Returns null while a section has unequal or invalid alternatives. */
export function templateSectionAchievableMarks(section: ProfileTemplate["sections"][number]): number | null {
  const totals = section.groups.map(group => group.parts.reduce((sum, part) => sum + part.marks, 0));
  return sectionAchievableMarks(totals, section.answerCount ?? totals.length);
}

export function templateAchievableMarks(template: Pick<ProfileTemplate, "sections">): number | null {
  if (!template.sections.length) return null;
  let marks = 0;
  for (const section of template.sections) {
    const total = templateSectionAchievableMarks(section);
    if (total === null) return null;
    marks += total;
  }
  return marks;
}

/** Counts achievable marks, not every printed alternative. Unsupported formats fail closed. */
export function validateTemplate(raw: unknown) {
  const template = templateSchema.parse(raw),
    ids = new Set<string>(),
    unsupported: string[] = [];
  const hasChoices = template.sections.some(section => (section.answerCount ?? section.groups.length) < section.groups.length);
  let effectiveMarks = 0,
    printedMarks = 0,
    parts = 0;
  for (const section of template.sections) {
    if (ids.has(section.id)) throw Error("Duplicate section identity.");
    ids.add(section.id);
    const totals: number[] = [];
    for (const group of section.groups) {
      if (ids.has(group.id)) throw Error("Duplicate group identity.");
      ids.add(group.id);
      let total = 0;
      for (const part of group.parts) {
        if (ids.has(part.id)) throw Error("Duplicate part identity.");
        ids.add(part.id);
        if (!template.topics.includes(part.topic))
          throw Error("A part is outside the saved topic scope.");
        if (part.mcqStyle && part.response !== "mcq_single")
          throw Error("True/false requires a single-select response format.");
        if (part.response === "mcq_single" && part.marks !== 1)
          throw Error("Single-select MCQs require one mark.");
        if (part.resource === "diagram" || (part.resource === "passage" && !hasChoices))
          unsupported.push(
            "Reviewed visual/passage assets need a supported course adapter.",
          );
        total += part.marks;
        parts++;
      }
      totals.push(total);
    }
    const take = section.answerCount ?? totals.length;
    if (take > totals.length)
      throw Error("Selection count exceeds available alternatives.");
    const achievable = sectionAchievableMarks(totals, take);
    if (achievable === null)
      throw Error("Optional alternatives must offer equal achievable marks.");
    printedMarks += totals.reduce((a, b) => a + b, 0);
    effectiveMarks += achievable;
  }
  if (parts > 50)
    throw Error("Saved profiles support at most 50 scored parts.");
  if (effectiveMarks !== template.marks)
    throw Error("Achievable marks do not match the template total.");
  if (template.mode === "full_mock" && template.identity.tier === null && !tierNotApplicable(template.identity))
    unsupported.push("Resolve unknown versus not-tiered before a full mock.");
  return {
    template,
    effectiveMarks,
    printedMarks,
    parts,
    unsupported: [...new Set(unsupported)],
  };
}
export function compileTemplate(raw: unknown): PaperPlan {
  const { template: t, unsupported } = validateTemplate(raw);
  if (unsupported.length) throw Error(unsupported.join(" "));
  let parent = 0;
  const choiceSections: PlanChoiceSection[] = [];
  const parts: PlannedPart[] = t.sections.flatMap((section) => {
    const parentIds: string[] = [];
    const sectionParts = section.groups.flatMap((g) => {
      const parentId = String(++parent);
      parentIds.push(parentId);
      return g.parts.map((p, i) => ({
        partId: p.id,
        parentId,
        questionNumber:
          g.parts.length === 1
            ? parentId
            : `${parentId}(${String.fromCharCode(97 + i)})`,
        topic: p.topic,
        ...(p.skillFocus && { skillFocus: p.skillFocus }),
        marks: p.marks,
        responseType: p.response,
        ...(p.mcqStyle && { mcqStyle: p.mcqStyle }),
        demand: p.demand,
        resource: p.resource,
        ...(p.resource === "none" ? {} : { resourceId: p.id + "_resource" }),
        ...(p.passageCount === undefined ? {} : { passageCount: p.passageCount }),
      }));
    });
    if (section.answerCount !== undefined && section.answerCount < parentIds.length)
      choiceSections.push({ id: section.id, title: section.title, answerCount: section.answerCount, parentIds });
    return sectionParts;
  });
  const { country, educationSystem, qualification, organisation, subject, sourceLanguage, outputLanguage, tierApplicability } = t.identity;
  // Preserve the original canonical representation of frozen legacy attempts.
  const scopedIdentity = sourceLanguage || outputLanguage || tierApplicability;
  return {
    ...(scopedIdentity ? { profileIdentity: {
      country, educationSystem, qualification, organisation, subject,
      ...(tierApplicability && { tierApplicability }),
      ...(sourceLanguage && { sourceLanguage }), ...(outputLanguage && { outputLanguage }),
    } } : {}),
    courseId: "profile_template:" + t.identity.course,
    paperId: t.identity.component,
    mode: t.mode,
    contractVersion: TEMPLATE_VERSION,
    tier: t.identity.tier,
    parts,
    parentCount: parent,
    partCount: parts.length,
    totalMarks: t.marks,
    ...(choiceSections.length ? { choiceSections } : {}),
    durationMinutes: t.durationMinutes,
    label: t.identity.subject + " · " + t.identity.component,
    // A selected title can identify a paper without being a published code.
    ...(!scopedIdentity || /^[A-Z0-9.-]*\d[A-Z0-9./-]*$/i.test(t.identity.component)
      ? { componentCode: t.identity.component } : {}),
    specificationVersion: t.identity.specificationVersion,
  };
}
export const isGenericPlan = (plan?: PaperPlan | null) =>
  !!plan?.courseId.startsWith("profile_template:");
export function templateInstructions(plan: PaperPlan, batch = plan.parts) {
  const choices = plan.choiceSections?.length
    ? ` The whole printed question pool contains ${printedPlanMarks(plan)} marks. Students answer only the stated number of whole parent questions in each choice section: ${JSON.stringify(plan.choiceSections)}. Produce every planned alternative allocated to this batch with distinct content and equal demand. Keep parent question identities and do not add another choice inside an option.`
    : "";
  const language = profileLanguageInstructions(plan.profileIdentity);
  return `${language ? language + "\n" : ""}USER-REVIEWED TEMPLATE. ${plan.exercises ? `The source requires ${plan.exercises.count} independent exercises worth ${plan.exercises.minMarks}–${plan.exercises.maxMarks} marks each. Each parent must stand alone. Do not reference another exercise. ${plan.exercises.languageMarks ? "Language quality is assessed once across the script within the total. Use only subject content for scored parts. Never create a language question, subpart or language points in any individual marking key." : ""}` : "Layout is an Examly design, not an official fixed question count."} Whole assessment: ${plan.totalMarks}${choices ? " achievable" : ""} marks, ${plan.durationMinutes} minutes.${choices} Treat skillFocus as a suggested skill within its topic. AO labels are not difficulty levels. Follow the paper design targets within this layout. Write ONLY these parts: ${JSON.stringify(batch)}. Return JSON question rows with exact question_number, root_question_number, parent_question_number, context, separate assessed task, question_text, topic_tag, marks, question_type, private correct_answer. Set question_type to the planned responseType, using mcq for mcq_single. Include exactly four distinct options and one matching key for regular MCQs. For mcqStyle=true_false use a complete true/false instruction with a testable statement, exactly two opposing true and false labels in the assessment language and one matching key. Required tables/graphs need consistent chart_data. Never reveal private answers in public resources. ${assessmentRuleInstructions(batch)}`.trimEnd();
}
export interface SavedTemplateContext {
  version: 1;
  template: ProfileTemplate;
  origin: TemplateOrigin;
  evidence: unknown;
  evidenceVersion: string | null;
  presetId: string | null;
  proposalVersion: 1;
  promptVersion: 1;
  resolved_by: "server";
  profileSettingsCanonical: string;
  proposalId?: string;
}
