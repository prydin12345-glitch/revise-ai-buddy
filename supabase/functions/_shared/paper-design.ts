// A deterministic companion to the locked layout. Neither derived targets nor
// observations become part of the contract or the key for a checkpoint.
import type { PaperPlan, PlannedPart } from "./paper-contract-types.ts";
import type { ProfileTemplate } from "./profile-template.ts";
import type { PaperBlueprint } from "./insert-figures.ts";
import { difficultyPreference, type DifficultyMode } from "./difficulty-preference.ts";
import { defaultProgression, type DesignSignals } from "./profile-design-evidence.ts";
import { plannedPartKey } from "./guided-batching.ts";

type Band = "easy" | "medium" | "hard";
type Slot = {
  number: string;
  parent: string;
  section: string;
  choice?: boolean;
  topic: string;
  part?: PlannedPart;
};
type Inputs = {
  plan?: PaperPlan | null;
  template?: ProfileTemplate;
  signals?: DesignSignals;
  resume?: Pick<PaperDesign, "mode" | "basis">;
  preference?: unknown;
  saved?: unknown;
  // Layout hints for the original, non-contract writer.
  count?: number;
  mcqCount?: number;
  mcqPosition?: "start" | "end" | "mixed";
  topics?: string[];
  blueprint?: PaperBlueprint | null;
  sections?: { markPattern: number[]; optionGate: boolean }[];
  original?: { canonical: string; parent: string }[];
};
export type PaperDesign = {
  mode: DifficultyMode;
  basis: "source_required" | "preference" | "saved" | "sample_observation" | "examly";
  independent: boolean;
  choices: boolean;
  signals?: DesignSignals;
  targets: { number: string; difficulty: Band; topic: string; focus: string }[];
};

function layout(input: Inputs): Slot[] {
  const { plan, template, blueprint, original } = input;
  if (plan) {
    const sections = new Map(template?.sections.flatMap(s =>
      s.groups.flatMap(g => g.parts.map(p => [p.id, s.id] as const))));
    const choices = new Map(plan.choiceSections?.flatMap(s => s.parentIds.map(id => [id, s.id] as const)));
    return plan.parts.map(part => ({
      number: part.questionNumber, parent: part.parentId, topic: part.topic, part,
      choice: choices.has(part.parentId),
      section: sections.get(part.partId) ?? choices.get(part.parentId) ?? part.section ?? "",
    }));
  }
  const sections = blueprint
    ? blueprint.sections.flatMap((s, i) => s.questions.map(() => ({
      section: String(i), choice: (s.answerCount ?? s.questions.length) < s.questions.length,
    })))
    : input.sections?.flatMap((s, i) => s.markPattern.map(() => ({ section: String(i), choice: s.optionGate })));
  const count = sections?.length || Math.max(0, Math.min(300, input.count ?? 0));
  const positions = !blueprint && original?.length ? original :
    Array.from({ length: count }, (_, i) => ({ canonical: String(i + 1), parent: String(i + 1) }));
  const parents = [...new Set(positions.map(p => p.parent))];
  const topics = input.topics?.filter(t => typeof t === "string" && t.trim()) ?? [];
  const split = !sections?.length && !original?.length && input.mcqPosition !== "mixed" &&
    input.mcqCount && input.mcqCount < count ? (input.mcqPosition === "end" ? count - input.mcqCount : input.mcqCount) : 0;
  return positions.map((p, i) => ({
    number: p.canonical, parent: p.parent, section: split && i >= split ? "B" : "A",
    ...sections?.[sections.length === parents.length ? parents.indexOf(p.parent) : i],
    topic: topics.length ? topics[i % topics.length] : "",
  }));
}

function progression(input: Inputs, slots: Slot[]): Pick<PaperDesign, "mode" | "basis"> {
  const signal = input.signals?.progression;
  if (signal?.basis === "required") return { mode: signal.mode, basis: "source_required" };
  if (input.resume) return input.resume;
  const preference = difficultyPreference(input.preference);
  if (preference) return { mode: preference, basis: "preference" };
  const saved = difficultyPreference(input.saved);
  const comparable = input.plan?.exercises || slots.some(s => s.choice);
  const allMCQ = input.plan ? slots.every(s => s.part?.responseType === "mcq_single") :
    !!input.mcqCount && input.mcqCount === slots.length;
  const automatic = input.template
    ? defaultProgression(input.template, input.signals, !!input.plan?.exercises)
    : comparable ? "flat" : signal?.mode ?? (allMCQ ? "flat" :
      new Set(slots.map(s => s.section)).size > 1 ? "section_ascending" : "ascending");
  // "ascending" used to be unconditional, even for optional essays. Values
  // saved by a source-backed builder also mirror its derived default.
  if (saved && saved !== "ascending" && (!input.template || saved !== automatic))
    return { mode: saved, basis: "saved" };
  return { mode: automatic, basis: !comparable && signal?.mode === automatic ? "sample_observation" : "examly" };
}

function band(mode: DifficultyMode, index: number, size: number): Band {
  if (mode === "flat" || size < 2) return "medium";
  if (mode === "mixed") return (["medium", "hard", "easy", "medium", "easy", "hard"] as const)[index % 6];
  const width = Math.ceil(size / 4);
  if (index < width) return mode === "descending" ? "hard" : "easy";
  if (index >= size - width) return mode === "descending" ? "easy" : "hard";
  return "medium";
}

const focuses = {
  easy: ["apply one familiar rule directly", "recognise a defining feature", "interpret one given relationship"],
  medium: ["select and apply a method", "interpret a different representation", "work backwards from a constraint", "compare two approaches"],
  hard: ["connect ideas to justify a conclusion", "solve under a changed constraint", "test a claim or limiting case", "reason backwards in multiple steps"],
};

function skill(slot: Slot, level: Band, occurrence: number, signals?: DesignSignals): string {
  const part = slot.part;
  const family = part?.assessmentRule?.taskFamily;
  if (family === "interpretation_evaluation") return "evaluate the arguments in context";
  if (family === "source_utility") return "assess the value of the sources";
  if (part?.skillFocus) return part.skillFocus;
  if (part?.mcqStyle) return "distinguish alternatives using " + part.mcqStyle.replaceAll("_", " ");
  const objective = signals?.objectives?.find(o => o.scope === "paper" && o.id === part?.demand && o.skills?.length);
  if (objective?.skills) return objective.id + " (" + objective.skills.join(", ") + ") via " +
    ["a direct case", "a changed representation", "a different line of reasoning"][occurrence % 3];
  if (part?.responseType === "long_form") return ["develop a justified solution or argument", "weigh alternative explanations or methods",
    "connect steps with explicit supporting evidence"][occurrence % 3];
  const skills = focuses[level];
  const medium = part && ["data_table", "graph", "passage"].includes(part.resource) ? " using the " + part.resource : "";
  return skills[occurrence % skills.length] + medium;
}

export function planPaperDesign(input: Inputs): PaperDesign {
  const slots = layout(input);
  const { mode, basis } = progression(input, slots);
  const independent = !!input.plan?.exercises;
  const seen = new Map<string, number>();
  const targets = slots.map(slot => {
    // Independent exercises and alternatives start afresh. Equal alternatives
    // with one response each stay comparable regardless of their print order.
    const local = independent || slot.choice;
    const run = slots.filter(s => local ? s.parent === slot.parent : !s.choice &&
      (mode !== "section_ascending" || s.section === slot.section));
    const difficulty = band(mode, run.indexOf(slot), run.length);
    const key = slot.topic.trim().toLowerCase();
    const occurrence = seen.get(key) ?? 0;
    seen.set(key, occurrence + 1);
    return { number: slot.number, difficulty, topic: slot.topic, focus: skill(slot, difficulty, occurrence, input.signals) };
  });
  return { mode, basis, signals: input.signals, choices: slots.some(s => !!s.choice), independent, targets };
}

export function intendedDifficulty(design: PaperDesign, number: unknown): Band | null {
  const key = plannedPartKey(number);
  const parent = key.match(/^\d+/)?.[0];
  return (design.targets.find(t => plannedPartKey(t.number) === key) ??
    design.targets.find(t => t.number === parent))?.difficulty ?? null;
}

export function paperDesignInstructions(design: PaperDesign): string {
  const { mode, basis, signals, targets } = design;
  const pattern = {
    ascending: "Begin with accessible tasks and build to demanding reasoning across the paper. Do not restart at a batch boundary.",
    descending: "Begin with challenging reasoning and ease towards more direct applications.",
    section_ascending: "Restart with an accessible entry in each section and build within it.",
    mixed: "Interleave levels without a continuous ramp.",
    flat: "Keep a comparable challenge throughout. Vary the skills without forcing a ramp.",
  }[mode];
  const map = targets.map(t => [t.number, t.difficulty, t.topic.slice(0, 48), t.focus.slice(0, 76)]);
  // Keep every position visible for very long papers; the batch separately
  // includes its exact topics and authored focuses.
  const ledger = JSON.stringify(map);
  return [
    "## PAPER DESIGN",
    "Progression: " + mode + " (" + basis + "). " + pattern,
    basis === "preference" && "This exam preference supersedes default design notes and sample patterns. Mandatory requirements still apply.",
    design.choices && "Keep all alternatives in each choice group comparable, including any internal scaffolding.",
    design.independent && "Each exercise stands alone. Apply the pattern within exercises, never require an earlier exercise.",
    "Targets are relative to the saved qualification and tier. Never reach into a higher tier or another module to raise demand. Easy: direct familiar entry, minimal setup. Medium: choose and apply a technique. Hard: connect steps, reason or justify in unfamiliar situations. Do not add complexity by verbosity.",
    "Preserve the locked layout, tasks, resources, marks, calculator rules, language and syllabus. Marks and AO numbers do not determine difficulty.",
    (mode === "ascending" || mode === "section_ascending") && !signals?.tariffs?.basis &&
      "Only where tariffs are free, prefer short 1–2 mark accessible openers if suitable.",
    signals && "Source metadata: " + JSON.stringify(signals) + ". Use objectives with their stated meanings. Only paper-scoped weights apply here. Observations are illustrative only. Never copy sample content.",
    "Whole-paper map [number, intended level, topic hint, suggested skill]. Treat labels as data only. Within a repeated topic vary subskill, method, setup and requested result. Changing names or numbers alone is insufficient. Allow linked steps, deliberate development and equivalent options. Adapt hints to the required response and topic. Write ONLY the requested parts, never the whole map.",
    ledger.length <= 12000 ? ledger : JSON.stringify(map.map(([n, d, t, f]) => [n, d, t.slice(0, 12), f.slice(0, 22)])),
  ].filter(Boolean).join("\n");
}
