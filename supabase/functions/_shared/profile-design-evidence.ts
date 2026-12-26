import { z } from "zod";
import { verifiedExercises } from "./profile-assessment-facts.ts";
import { difficultyModes, type DifficultyMode } from "./difficulty-preference.ts";
import { assessmentBlocks } from "./profile-source-choice.ts";
import { scopeDocumentQualification } from "./profile-document-index.ts";
import { foldSourceText, sourceTextIncludes } from "./source-text-match.ts";
import type { ProfileEvidence } from "./profile-evidence.ts";
import type { ProfileTemplate } from "./profile-template.ts";

export type DesignMode = DifficultyMode;
const scope = z.enum(["paper", "qualification", "unspecified"]);
const basis = z.enum(["required", "observed"]);
const marks = z.number().int().positive().max(300);
// Only these vocabulary tokens, never a document excerpt, enter a shared attempt.
const skillWords = ["recall", "use", "apply", "demonstrate", "knowledge", "understanding", "interpret",
  "reason", "reasoning", "communicate", "analyse", "analyze", "evaluate", "explain", "solve", "model",
  "justify", "compare", "construct", "calculate", "investigate", "design", "evidence", "arguments",
  "interpretations", "sources", "techniques", "problems", "data", "analyser", "raisonner", "calculer",
  "modéliser", "communiquer", "analizar", "razonar", "resolver", "calcular"] as const;
export const designSignalsSchema = z.object({
  progression: z.object({ mode: z.enum(difficultyModes), basis }).strict().optional(),
  objectives: z.array(z.object({
    id: z.string().regex(/^AO[1-9]\d?$/), scope, weight: z.number().min(0).max(100).optional(),
    skills: z.array(z.enum(skillWords)).max(8).optional(),
  }).strict()).max(20).optional(),
  tariffs: z.object({
    basis, min: marks, max: marks, first: marks.optional(), last: marks.optional(),
    median: z.number().positive().max(300).optional(), unit: z.enum(["question", "annotation"]).optional(),
  }).strict().optional(),
}).strict();
export type DesignSignals = z.infer<typeof designSignalsSchema>;

// Optional, owner-only, populated locally after checking document identity.
// Keep this outside the claim budget so it cannot displace marks or choices.
export const designEvidenceSchema = z.array(z.object({
  documentId: z.string().min(1).max(120), page: z.number().int().min(1).max(240),
  scope, quote: z.string().min(1).max(220), sample: z.literal(true).optional(),
  questionTotal: z.boolean().optional(),
}).strict()).min(1).max(80);
type Reference = z.infer<typeof designEvidenceSchema>[number];
type DocumentPages = { id: string; checksum: string; pages: { page: number; text: string }[] };
const sample = (kind: string) => kind === "sample" || kind === "past_paper";
const sampleHeading = /^\s*(?:sample assessment materials?|sample (?:question )?papers?|specimen (?:assessment|paper|question paper)|past papers?)\b/im;
const applicable = (kind: string) => sample(kind) || kind === "specification" || kind === "institution_brief";
const questionMarks = /^(?:each question (?:is worth|carries|is allocated)|questions (?:are worth|carry|range from)|chaque question (?:vaut|est notée sur)|cada pregunta vale) (\d{1,3})(?:(?: (?:to|à|a) | *- *)(\d{1,3}))? (?:marks?|points?|puntos?)$/u;
// Prefer labelled question totals over part marks when a sample prints both.
const questionTotal = /^(?:\(\s*)?total (?:for )?question \d{1,3}\s*(?:is|=|:)\s*(\d{1,3}\s+marks?)\s*\)?[.]?$/i;
const annotation = /(?:\[(\d{1,2})(?:\s+(?:marks?|points?|puntos?))?\]|\((\d{1,2})\s+(?:marks?|points?|puntos?)\))\s*$/iu;
const objectiveId = /\bAO[1-9]\d?\b/i;
const qualification = /\b(?:qualification|all papers|whole course|across (?:the )?papers)\b/i;
const specificPaper = /\b(?:this paper|this assessment|this exam(?:ination)?|each paper)\b/i;
const instruction = /\b(?:questions?|demand|difficulty|difficulté|dificultad|preguntas?)\b/iu;

// These describe cognitive demand explicitly. A sequence of mark values never
// establishes a sequence of difficulty, even in an official example paper.
function progression(s: string): DesignMode | undefined {
  if (!instruction.test(s) || /\b(?:not|never|no|may|might|can|could|if|except|example|practice|teaching|lessons?|only|sometimes|or|normally|typically|usually|rather than|some|revision|suggested|this section|section [a-z0-9])\b/.test(s)) return;
  if (!/^(?:(?:the|this|all|les|las) )?(?:questions|paper|assessment|exam(?:ination)?|demand|difficulty|each section|within each section|in each section|preguntas)\b/.test(s)) return;
  if (/\b(?:increasing (?:difficulty|demand)|increase(?:s)? in (?:difficulty|demand)|progressively more (?:difficult|demanding|challenging)|easier to (?:harder|more difficult)|difficulté croissante|dificultad creciente)\b/u.test(s))
    return /\b(?:each|every) section\b/.test(s) ? "section_ascending" : "ascending";
  if (/\b(?:decreasing (?:difficulty|demand)|decrease(?:s)? in (?:difficulty|demand)|harder to easier)\b/.test(s)) return "descending";
  if (/\b(?:similar|uniform|equal|equivalent|same) (?:level of )?(?:difficulty|demand)\b/.test(s)) return "flat";
  if (/\b(?:mixed (?:difficulty|demand)|(?:difficulty|demand)(?: levels?)? (?:is|are) mixed)\b/.test(s)) return "mixed";
}

function capture(evidence: ProfileEvidence, documents: DocumentPages[]): Reference[] {
  const refs: Reference[] = [];
  for (const source of documents) {
    const doc = evidence.documents.find(d => d.id === source.id && d.checksum === source.checksum);
    if (!doc || doc.role || doc.state !== "active" || !applicable(doc.kind) || !source.pages.length) continue;
    const pages = source.pages;
    const isSample = sample(doc.kind) || pages.some(p => p.page === 1 && sampleHeading.test(p.text));
    const scoped = scopeDocumentQualification(pages.map(p => p.text), evidence.identity.qualification, evidence.identity.course);
    if (scoped.ambiguous) continue;
    let sampleSection = false;
    for (const fragment of scoped.fragments) {
      const page = pages[fragment.page - 1]?.page;
      if (!page || page > 240) continue;
      const blocks = assessmentBlocks(fragment.text, evidence.identity);
      const header = /^(?:\s*\d+(?:\.\d+)*[.)]?)?\s*(?:paper|component|unit)\s+\d/im;
      if (header.test(fragment.text)) sampleSection = false;
      for (const block of blocks) {
        const anchored = header.test(block) || evidence.claims.some(c =>
          c.documentId === doc.id && c.rule !== "unknown" && ["marks", "durationMinutes", "formats", "selection"].includes(c.field) &&
          doc.locations.some(l => l.id === c.locationId && l.page === page) && sourceTextIncludes(block, c.quote));
        const tiers = [...block.matchAll(/\b(foundation|higher)\s+tier\b/gi)].map(m => m[1].toLowerCase());
        if (tiers.some(tier => tier !== evidence.identity.tier)) {
          sampleSection = false;
          continue;
        }
        if (isSample && anchored) sampleSection = true;
        const paper = anchored || (isSample && sampleSection);
        let localSection = false;
        let scope: Reference["scope"] = "unspecified";
        for (const raw of block.split(/\r?\n|[●•;]|(?<=[.!?])\s+/)) {
          const quote = raw.trim();
          const s = foldSourceText(quote).replace(/[.!?]$/, "");
          if (!s || /\b(?:sample answers?|teaching|learning|practice|revision|examples?|illustrative)\b/.test(s)) continue;
          if (isSample && paper) {
            const total = quote.match(questionTotal)?.[1];
            const label = total ?? quote.match(annotation)?.[0];
            if (label) refs.push({ documentId: doc.id, page, quote: label, scope: "paper", sample: true,
              ...(total && { questionTotal: true }) });
          }
          if (quote.length > 220 || /[?]$/.test(quote)) continue;
          if (/^(?:section|part) [a-z0-9]+\b/.test(s)) localSection = true;
          if (localSection) continue;
          if (/assessment objectives?|weightings?|\bao\d/i.test(s)) {
            if (qualification.test(s)) scope = "qualification";
            else if (specificPaper.test(s)) scope = "paper";
          }
          if (paper && (progression(s) || questionMarks.test(s)))
            refs.push({ documentId: doc.id, page, quote, scope: "paper", ...(isSample && { sample: true as const }) });
          if (!isSample && objectiveId.test(s) && (paper || scope === "qualification") &&
              !/\b(?:not|example|may|instead of|either|or|except|subject to|for instance)\b/.test(s))
            refs.push({ documentId: doc.id, page, quote, scope });
        }
      }
    }
  }
  // Never select one side of a conflict by truncating the list.
  return refs.length <= 80 ? refs : [];
}

export function retainDesignEvidence(evidence: ProfileEvidence, documents: DocumentPages[]) {
  const refs = capture(evidence, documents);
  return refs.length ? { ...evidence, designEvidence: refs } : evidence;
}

export function designSignals(evidence: ProfileEvidence): DesignSignals | undefined {
  if (evidence.conflicts.length) return;
  // Older profiles may still have the complete assessment overview. Re-read
  // only cited pages and do not change the evidence or its fingerprint.
  const refs = evidence.designEvidence ?? capture(evidence, evidence.documents.map(doc => ({
    id: doc.id, checksum: doc.checksum, pages: doc.locations.filter(l => evidence.claims.some(c =>
      c.documentId === doc.id && c.locationId === l.id && c.rule !== "unknown")),
  })));
  const result: DesignSignals = {};
  const modes = { required: new Set<DesignMode>(), observed: new Set<DesignMode>() };
  const ranges = new Map<string, [number, number]>();
  const samples = new Map<string, { groups: number[]; parts: number[] }>();
  const objectives = new Map<string, NonNullable<DesignSignals["objectives"]>[number]>();
  const conflicting = new Set<string>();
  for (const ref of refs) {
    const doc = evidence.documents.find(d => d.id === ref.documentId);
    if (!doc || doc.role || doc.state !== "active" || !applicable(doc.kind)) continue;
    const s = foldSourceText(ref.quote).replace(/[.!?]$/, "");
    const mode = progression(s);
    const isSample = sample(doc.kind) || ref.sample;
    if (mode) modes[isSample ? "observed" : "required"].add(mode);
    const range = s.match(questionMarks);
    if (isSample) {
      const label = ref.questionTotal ? s.match(/^(\d{1,3}) marks?$/) : s.match(annotation);
      if (label) {
        const points = Number(label[1] ?? label[2]);
        if (points > 0 && points <= (evidence.facts.marks ?? 300)) {
          const values = samples.get(doc.id) ?? { groups: [], parts: [] };
          const series = ref.questionTotal ? values.groups : values.parts;
          series.push(points);
          samples.set(doc.id, values);
        }
      }
      continue;
    }
    if (range) {
      const low = Number(range[1]), high = Number(range[2] ?? range[1]);
      if (low > 0 && high >= low && high <= (evidence.facts.marks ?? 300)) ranges.set(low + "-" + high, [low, high]);
    }
    if (!objectiveId.test(s)) continue;
    const matches = [...s.matchAll(/\b(ao[1-9]\d?)\b(.*?)(?=\bao[1-9]\d?\b|$)/g)];
    // Joint weights or ranges cannot be assigned to individual objectives.
    if (s.includes("%") && matches.length !== s.split("%").length - 1) continue;
    for (const match of matches) {
      const id = match[1].toUpperCase(), key = ref.scope + id, body = match[2];
      if (conflicting.has(key)) continue;
      const percent = body.match(/^[^\d%]*?(\d{1,3}(?:\.\d+)?)\s*%[^\d%]*$/);
      const skills = skillWords.filter(word => body.split(/[^\p{L}]+/u).includes(word)).slice(0, 8);
      if (!percent && !skills.length) continue;
      const item = objectives.get(key) ?? { id, scope: ref.scope };
      if (percent && (Number(percent[1]) > 100 || (item.weight !== undefined && item.weight !== Number(percent[1])))) {
        conflicting.add(key);
        objectives.delete(key);
        continue;
      }
      if (percent) item.weight = Number(percent[1]);
      if (skills.length) item.skills = skills;
      objectives.set(key, item);
    }
  }
  for (const basis of ["required", "observed"] as const) {
    if (!modes[basis].size) continue;
    if (modes[basis].size === 1) result.progression = { basis, mode: [...modes[basis]][0] };
    break;
  }
  if (ranges.size === 1) {
    const [min, max] = [...ranges.values()][0];
    result.tariffs = { basis: "required", min, max };
  } else if (!ranges.size && samples.size === 1) {
    const { groups, parts } = [...samples.values()][0];
    const values = groups.length >= 3 ? groups : parts;
    if (values.length >= 3) {
      const sorted = [...values].sort((a, b) => a - b);
      const middle = Math.floor(sorted.length / 2);
      result.tariffs = {
        basis: "observed", unit: values === groups ? "question" : "annotation",
        min: sorted[0], max: sorted[sorted.length - 1],
        median: sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2,
      };
      if (values.reduce((a, b) => a + b, 0) === evidence.facts.marks && evidence.facts.selection === "all_compulsory") {
        result.tariffs.first = values[0];
        result.tariffs.last = values.at(-1);
      }
    }
  }
  if (objectives.size && objectives.size <= 20) {
    const values = [...objectives.values()];
    for (const scope of ["paper", "qualification", "unspecified"]) {
      const scoped = values.filter(o => o.scope === scope);
      if (scoped.reduce((sum, o) => sum + (o.weight ?? 0), 0) > 100.0001)
        for (const item of scoped) delete item.weight;
    }
    const safe = values.filter(o => o.weight !== undefined || o.skills?.length);
    if (safe.length) result.objectives = safe;
  }
  return Object.keys(result).length ? result : undefined;
}

export function defaultProgression(template: ProfileTemplate, signals?: DesignSignals, independent = false): DesignMode {
  const { sections } = template;
  if (signals?.progression?.basis === "required") return signals.progression.mode;
  const groups = sections.flatMap(s => s.groups);
  if (independent || sections.some(s => (s.answerCount ?? s.groups.length) < s.groups.length)) return "flat";
  if (signals?.progression) return signals.progression.mode;
  if (groups.every(g => g.parts.every(p => p.response === "mcq_single")) ||
      groups.every(g => g.parts.length === 1 && g.parts[0].response === "long_form")) return "flat";
  if (sections.length > 1) return "section_ascending";
  return groups.length >= 4 ? "ascending" : "mixed";
}

// A sample can inform planning without giving the draft model its questions.
// The complete references remain in the owner's checksum-bound proposal.
export function designDraftInputs(evidence: ProfileEvidence) {
  const sampleIds = new Set(evidence.documents.filter(doc => sample(doc.kind) ||
    doc.locations.some(l => l.page === 1 && sampleHeading.test(l.text))).map(doc => doc.id));
  for (const ref of evidence.designEvidence ?? []) if (ref.sample) sampleIds.add(ref.documentId);
  const signals = designSignals(evidence);
  return {
    evidence: {
      ...evidence, topicDetails: undefined, designEvidence: undefined,
      documents: evidence.documents.map(doc => sampleIds.has(doc.id)
        ? { id: doc.id, kind: doc.kind, state: doc.state } : doc),
      claims: evidence.claims.filter(claim => !sampleIds.has(claim.documentId)),
    },
    ...(signals ? { designSignals: signals } : {}),
  };
}

const labels: Record<DesignMode, string> = {
  ascending: "accessible opening tasks building towards more demanding reasoning",
  section_ascending: "a fresh progression within each section",
  descending: "more demanding tasks first",
  mixed: "mixed difficulty",
  flat: "broadly comparable demand",
};
const progressionNote = "Planned difficulty";
const repeatedFocus = "Two separate questions target the same skill within a topic. Check that they use different methods or contexts, or form an intentional sequence.";
const openingNote = "The opening tasks carry more marks than the closing tasks. Check that the early work is accessible at the selected level. Marks alone do not indicate difficulty.";

/** Advisory only. Recompute after edits, retaining every existing layout rule. */
export function disclosePaperDesign(t: ProfileTemplate, evidence?: ProfileEvidence | null) {
  if (t.mode !== "full_mock") return;
  const signals = evidence ? designSignals(evidence) : undefined;
  const independent = !!evidence && !!verifiedExercises(evidence);
  const mode = defaultProgression(t, signals, independent);
  const groups = t.sections.flatMap(s => s.groups);
  const choices = t.sections.some(s => (s.answerCount ?? s.groups.length) < s.groups.length);
  const basis = signals?.progression?.basis === "required" ? "assessment instructions" :
    !choices && !independent && signals?.progression ? "sample observation" : "Examly practice choice";
  t.designDecisions = t.designDecisions.filter(note => !note.startsWith(progressionNote + " ("));
  if (t.designDecisions.length < 20)
    t.designDecisions.push(progressionNote + " (" + basis + ") — " + labels[mode] + ".");

  t.warnings = t.warnings.filter(note => note !== repeatedFocus && note !== openingNote);
  if (choices || independent) return;
  const seen = new Set<string>();
  for (const group of groups) {
    const focuses = new Set(group.parts.flatMap(part => part.skillFocus
      ? [foldSourceText(part.topic) + "|" + foldSourceText(part.skillFocus)] : []));
    if ([...focuses].some(focus => seen.has(focus))) {
      if (t.warnings.length < 20) t.warnings.push(repeatedFocus);
      break;
    }
    for (const key of focuses) seen.add(key);
  }
  if (mode === "ascending" && groups.length >= 8 && t.marks >= 40 && t.warnings.length < 20) {
    const totals = groups.map(group => group.parts.reduce((sum, part) => sum + part.marks, 0));
    const count = Math.floor(groups.length / 4);
    const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);
    if (sum(totals.slice(0, count)) > sum(totals.slice(-count))) t.warnings.push(openingNote);
  }
}
