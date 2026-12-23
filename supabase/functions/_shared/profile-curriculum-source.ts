import { subjectTitleAliases } from "./subject-detection.ts";
import { sourceHeadingKey } from "./profile-source-headings.ts";
import type { DocumentSelection } from "./profile-document-index.ts";

// This is document vocabulary, not a curriculum catalogue. A title alone
// cannot establish a relationship to a different assessment document.
const curriculumNoun = /(?<!\p{L})(?:programme|programa|syllabus|curriculum|plan de estudios|temario|lehrplan|course framework)(?!\p{L})/u;
const terms = (input: string) => sourceHeadingKey(input).match(/[\p{L}\p{N}]+/gu) ?? [];
const phrase = (input: string) => " " + terms(input).join(" ") + " ";
const broadLevel = /^(?:general|generale|level|school|course|education|international|university|secondary|undergraduate|postgraduate|bachelor|master|degree|diploma|programme|curriculum|baccalaureat)$/;

export function curriculumSourceRole(
  pages: string[],
  assessment: string,
  selection: DocumentSelection,
): "curriculum" | "conflict" | undefined {
  const title = pages.find(page => page.trim())?.split("\n").filter(line => line.trim()).slice(0, 4) ?? [];
  const first = title.findIndex(line => curriculumNoun.test(sourceHeadingKey(line)));
  if (first < 0 || !curriculumNoun.test(sourceHeadingKey(assessment))) return;
  const cover = phrase(title.slice(0, first + 3).join(" "));
  const selected = sourceHeadingKey(assessment);
  const aliases = subjectTitleAliases(selection.subject ?? "").map(phrase);
  const subject = aliases.find(name => name.trim() && cover.includes(name));
  // Use the governing curriculum reference for level and code. Later
  // sentences can mention prerequisite material for a different year.
  const clauses = selected.split(/[.!?;]+/);
  const firstReference = clauses.findIndex(clause => curriculumNoun.test(clause));
  const scope = phrase(clauses[firstReference]);
  if (!subject ||
      /\b(?:not|no|never|sans|pas|neither|sin|instead)\b/.test(scope)) return "conflict";
  // A later reference can name the subject. Require a common descriptor
  // immediately preceding it in the title and the named curriculum citation
  // (e.g. "spécialité de mathématiques" and "spécialité mathématiques").
  const qualifiers = terms(cover.split(subject)[0]).slice(-2).filter(word =>
    word.length >= 4 && !curriculumNoun.test(word) && !broadLevel.test(word) && scope.includes(phrase(word)));
  const specialism = clauses.slice(firstReference + 1, firstReference + 3).some(clause =>
    curriculumNoun.test(clause) && qualifiers.some(word => phrase(clause).includes(" " + word + subject)));
  if (!scope.includes(subject) && !specialism) return "conflict";

  // Allow the sources themselves to identify a class or grade, even when
  // the student supplied only their broader qualification. Neither the
  // degree type alone nor an academic year is a unique course identifier.
  const course = selection.course?.trim();
  const code = course && /^[\p{L}\d./_-]+$/u.test(course) && /\d/u.test(course) && !/^(?:19|20)\d{2}$/.test(course);
  if (code && (!cover.includes(phrase(course)) || !scope.includes(phrase(course)))) return "conflict";
  const grade = scope.match(/\b(?:classe de|clase de|grade|year|curso|klasse) (\p{L}{4,}|\d{1,2})\b/u);
  if (grade && !cover.includes(phrase(/^\d/.test(grade[1]) ? grade[0] : grade[1]))) return "conflict";
  const level = terms(selection.qualification ?? "").filter(word =>
    !subject.includes(phrase(word)) && word.length >= 4 && /\p{L}/u.test(word) && !broadLevel.test(word));
  if (!code && !(grade && !broadLevel.test(grade[1])) &&
      !level.some(word => cover.includes(phrase(word)) && scope.includes(phrase(word))))
    return "conflict";
  // A partial topic allocation must use the existing scoped reader.
  if (/\b(?:except|exclu\w*|sauf|salvo|unicamente|only|seulement|apartados?|chapitres?|chapters?|unidades?)\b/u.test(selected))
    return "conflict";
  return "curriculum";
}

export interface CurriculumHeading {
  page: number;
  text: string;
}

/** Retrieve complete topic titles printed both in the contents and as
 * independent headings in order. Never guess chapter positions from length. */
export function curriculumHeadings(pages: ReadonlyArray<CurriculumHeading>): CurriculumHeading[] {
  const cover = pages.find(page => page.text.trim());
  if (!cover) return [];
  const lines = cover.text.split("\n").map(line => line.trim()).filter(Boolean);
  const start = lines.findIndex(line => {
    const key = sourceHeadingKey(line);
    return key.match(curriculumNoun)?.[0] === key;
  });
  if (start < 0) return [];
  const candidates = lines.slice(start + 1).filter(line => line.length <= 180 &&
    /^\p{L}[\p{L}\p{M}\p{N} &'’()/:,–-]+$/u.test(line));
  const headings: CurriculumHeading[] = [];
  let previous = -1;
  for (const page of pages) {
    if (page.page <= cover.page) continue;
    for (const line of page.text.split("\n")) {
      const index = candidates.indexOf(line.trim());
      if (index < 0) continue;
      if (index <= previous) return []; // Repeated running header or mixed course.
      previous = index;
      headings.push({page: page.page, text: candidates[index]});
    }
  }
  return headings.length >= 2 && headings.length === candidates.length ? headings : [];
}
