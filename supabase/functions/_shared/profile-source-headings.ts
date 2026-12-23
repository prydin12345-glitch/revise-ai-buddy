import { durationValues } from "./profile-assessment-facts.ts";

const enumeration = /^(?:[IVXLCDM]{1,8}|\d{1,2})[.)]\s+/iu;
const assessmentWord = /^(?:épreuve|examen|prueba|evaluación|prüfung|prova|avaliação)(?!\p{L})/iu;
const metadata = /^(?:marks?|duration|durée|duración|time|calculator|answer|instructions?|topics?|contents?|objectifs?|structure|notation|barème|sommaire|programme|subject content|learning outcomes?|assessment objectives|qualification at a glance|\d+\s*(?:marks?|minutes?|hours?|heures?|minutos?|points?|puntos?))(?!\p{L})/iu;
const directive = /(?:https?:\/\/|ignore (?:all|the|previous)|system prompt|act as|return (?:json|only)|assistant:)/iu;

/** Search key only. Never normalise or translate the cited text itself. */
export function sourceHeadingKey(text: string) {
  return text.normalize("NFKD").replace(/\p{M}/gu, "").replace(/\s+/gu, " ").trim().toLowerCase();
}

function isTitle(text: string) {
  const title = text.replace(enumeration, "");
  return text.length <= 180 && /\p{L}{2}/u.test(title) && !/[.!?;:]$/u.test(title) &&
    !metadata.test(title) && !directive.test(title) && !durationValues(title).length;
}

/** A numbered title beside an actual duration can be found without knowing
 * its language. This makes a candidate only, never a rule or an identity. */
export function timedSourceHeading(lines: string[], index: number) {
  const line = lines[index].trim().normalize("NFC");
  if (!(enumeration.test(line) || assessmentWord.test(line)) || !isTitle(line)) return false;
  const next = lines.slice(index + 1, index + 4).find(value => value.trim())?.trim();
  return !!next && next.length <= 110 && durationValues(next).length > 0;
}

/** An explicit heading is a pointer for retrieval. Allow omitted enumeration
 * and accents only when the entire remaining heading identifies one label. */
export function literalAssessmentHeading(pages: string[], answer: string): string | undefined {
  const target = sourceHeadingKey(answer);
  if (!target) return;
  const exact = new Set<string>();
  const unnumbered = new Set<string>();
  for (const page of pages) {
    for (const line of page.split("\n")) {
      const printed = line.trim();
      if (!printed || printed.length > 180) continue;
      const key = sourceHeadingKey(printed);
      if (key !== target && key.replace(enumeration, "") !== target) continue;
      if (!isTitle(printed)) continue;
      (key === target ? exact : unnumbered).add(printed);
    }
  }
  const matches = enumeration.test(target) ? exact : new Set([...exact, ...unnumbered]);
  if (matches.size === 1) return [...matches][0];
}
