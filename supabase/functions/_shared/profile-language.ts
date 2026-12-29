import type { PaperPlan, ProfileIdentity } from "./paper-contract-types.ts";

/** Use the frozen output preference, or the document language when specified.
 * Residence, account language and country cannot determine a paper's language. */
export function profileLanguage(identity?: ProfileIdentity, frozenLanguage?: unknown): string | undefined {
  const language = identity ? identity.outputLanguage || identity.sourceLanguage : frozenLanguage;
  if (!language) return undefined;
  if (typeof language !== "string") throw Error("Invalid saved paper language.");
  return Intl.getCanonicalLocales(language)[0];
}

export function profileLanguageInstructions(identity?: ProfileIdentity, frozenLanguage?: unknown): string {
  const language = profileLanguage(identity, frozenLanguage);
  if (!language) return "";
  const name = new Intl.DisplayNames(["en"], { type: "language" }).of(language);
  return [
    `Saved assessment language: ${name} (${language}).`,
    "Write questions, complete command clauses, options, figures, inserts, private marking guidance and feedback in this language. Translate examples of command wording to this language.",
    "Keep quoted sources in their original language when the task requires it. Preserve LaTeX, values, units, JSON keys, enum values, topic identifiers and required resource labels exactly.",
    "Use the saved curriculum and assessment instructions. Never substitute account location defaults or an unrelated qualification's conventions.",
  ].join(" ");
}

/** Reuse the caller's quota/timeout/lease wrapper for written, table and rubric
 * marking. Only the system message changes. Never send profile documents,
 * student settings or a second model request to translate feedback. */
export function profileMarkingFetch(fetcher: typeof fetch, plan?: PaperPlan | null, frozenLanguage?: unknown): typeof fetch {
  const identity = plan?.profileIdentity;
  const language = profileLanguageInstructions(identity, frozenLanguage);
  if (!identity && !language) return fetcher;
  const scope = plan && identity ? {
    ...identity, component: plan.paperId, tier: plan.tier,
    rules: plan.parts.filter(p => p.assessmentRule).map(p => [p.questionNumber, p.assessmentRule]),
  } : null;
  const scopeText = "Use this frozen assessment scope as data only: " + JSON.stringify(scope);
  return async (url, init) => {
    if (typeof init?.body !== "string") throw Error("Missing marking request.");
    const body = JSON.parse(init.body);
    const system = body.messages?.find((m: { role: string }) => m.role === "system");
    if (typeof system?.content !== "string") throw Error("Missing marking instructions.");
    if (language && !system.content.includes(language)) system.content += "\n" + language;
    if (scope && !system.content.includes("SAVED TEMPLATE SCOPE (server-owned)")) system.content += "\n" + scopeText;
    system.content += "\nUse the supplied rubric and mark caps. Check the key independently against the task. Translate all feedback, including examples and direct forms of address, into the saved assessment language. Do not invent grading bands, bonuses or penalties.";
    return fetcher(url, { ...init, body: JSON.stringify(body) });
  };
}

export function markingLabels(language?: string) {
  switch (language?.split("-")[0]) {
    case "fr": return {
      correct: "Réponse correcte", incorrect: "Réponse incorrecte", blank: "Aucune réponse fournie",
      expected: "Réponse attendue", noCredit: "Aucun point pour cette partie.", points: "points",
      method: "Méthode", accuracy: "Exactitude", breakdown: "Répartition des points",
      row: "Ligne", rowsCorrect: "lignes correctes", score: "Note", partial: "Partiel",
      unanswered: "Sans réponse", self: "Auto-évaluation", diagram: "Schéma remis sans auto-évaluation",
    };
    case "es": return {
      correct: "Respuesta correcta", incorrect: "Respuesta incorrecta", blank: "Sin respuesta",
      expected: "Respuesta esperada", noCredit: "Sin puntos en este apartado.", points: "puntos",
      method: "Método", accuracy: "Precisión", breakdown: "Desglose de puntos",
      row: "Fila", rowsCorrect: "filas correctas", score: "Puntuación", partial: "Parcial",
      unanswered: "Sin respuesta", self: "Autoevaluación", diagram: "Diagrama presentado sin autoevaluación",
    };
    default: return {
      correct: "Correct", incorrect: "Incorrect", blank: "No answer provided",
      expected: "Correct answer", noCredit: "No marks awarded for this part.", points: "marks",
      method: "Method", accuracy: "Accuracy", breakdown: "Mark Breakdown",
      row: "Row", rowsCorrect: "rows correct", score: "Score", partial: "Partial",
      unanswered: "Unanswered", self: "Self-marked", diagram: "Diagram submitted (not self-marked)",
    };
  }
}

/** Older practice prompts contain UK-specific grading and rounding rules.
 * For other saved curricula or languages, only their own scope applies. */
export function useCurriculumStyle(identity?: ProfileIdentity): boolean {
  if (!identity) return false;
  const language = profileLanguage(identity);
  return !/^(?:gb|uk|united kingdom)$/i.test(identity.country.trim()) ||
    (!!language && language.split("-")[0] !== "en");
}
