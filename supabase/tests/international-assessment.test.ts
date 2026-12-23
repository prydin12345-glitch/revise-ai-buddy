import { describe, expect, it } from "vitest";
import { ownerEvidence, templateFixture } from "./profile-builder-fixtures";
import { checkQuantityContexts, durationValues, retainExerciseRules, verifiedExercises } from "../functions/_shared/profile-assessment-facts";
import { validateEvidence, validateEvidenceTemplate, verifiedOptionalLayout } from "../functions/_shared/profile-evidence";
import { compileTemplate } from "../functions/_shared/profile-template";
import { sourceResponseFormats } from "../functions/_shared/profile-response-format-evidence";
import { hasQuestionChoiceCount, hasSubpartChoice, sourceChoicePassages, sourceCompulsoryPassages } from "../functions/_shared/profile-source-choice";
import source from "./fixtures/international/written-maths.json";

// Public excerpts. Preserve original language, punctuation and units.
// Universidad Complutense de Madrid, Matemáticas II, modelo orientativo 2026–27.
// https://www.ucm.es/file/2027-modelo-matematicas-ii pp. 1–2 (PDF text normalised to NFC).
const madrid = {
  time: "TIEMPO: 90 minutos.",
  tariff: "CALIFICACIÓN: Cada pregunta se calificará sobre 2 puntos.",
  subpart: "b) (1 punto) Responda solo a uno de los dos apartados siguientes:",
  choice: "Responda a una de las dos preguntas siguientes (calificación máxima: 2 puntos) :",
};
// College Board, AP Calculus AB, Exam Format.
// https://apcentral.collegeboard.org/courses/ap-calculus-ab/exam
const ap = [
  "Section I: Multiple Choice 42 Questions | 1 Hour 40 Minutes | 50% of Exam Score",
  "Section II: Free Response 6 Questions | 1 Hour 30 Minutes | 50% of Exam Score",
];

async function uncoded() {
  const e = await ownerEvidence();
  e.identity = { ...e.identity, course: "Cell biology", component: "Final assessment",
    sourceLanguage: "en", outputLanguage: "en", tier: null, tierApplicability: "not_applicable" };
  e.facts.tier = null;
  e.claims = e.claims.filter(c => c.field !== "tier");
  const location = e.documents[0].locations[0];
  location.text = location.text.replace("BIO101 Final. This assessment is untiered.", "Cell biology. Final assessment.");
  const t = templateFixture();
  t.identity = e.identity;
  t.mode = "full_mock";
  return {e, t, location};
}

describe("source-language quantities and whole-question rules", () => {
  it.each([
    ["Durée : 4 heures", [240]], ["1 h 30", [90]], ["1h30", [90]], ["4 h 20 marks", [240]],
    ["Dauer: 2 Stunden und 15 Minuten", [135]], ["90 questions", []], ["1.5 hours", []],
    ["Durée : 2 heures. Durée : 3 heures", [120,180]], ["2 h 75 min", []],
  ] as const)("reads complete quantities from %s", (text, values) => expect(durationValues(text)).toEqual(values));

  it("recognises the PAU time and choice but refuses an unlabelled pool, a nested choice and a per-question paper total", async () => {
    expect(durationValues(madrid.time)).toEqual([90]);
    expect(hasQuestionChoiceCount(madrid.choice)).toBe(true);
    expect(sourceChoicePassages(madrid.choice)).toEqual([]);
    expect(hasSubpartChoice(madrid.subpart.normalize("NFD"))).toBe(true);
    expect(hasQuestionChoiceCount(madrid.subpart)).toBe(false);
    const {e,location} = await uncoded();
    e.facts.marks = 2;
    e.claims.find(c=>c.field==="marks")!.quote = madrid.tariff;
    location.text += " " + madrid.tariff;
    expect(()=>validateEvidence(e)).toThrow(/Marks contradict/);
    e.claims.find(c=>c.field==="marks")!.quote = "2 puntos";
    expect(()=>validateEvidence(e)).toThrow(/Marks contradict/);
  });

  it("checks omitted context against the supplied page even for matching short locations",async () => {
    const {e,location} = await uncoded();
    const source = [{documentId:e.documents[0].id,pages:[{page:1,text:madrid.tariff+" 1 hora y 30 minutos."}]}];
    location.page = 1;
    location.text = "2 puntos";
    e.facts.marks = 2;
    e.claims = e.claims.filter(c=>c.field==="marks" || c.field==="durationMinutes");
    e.claims.find(c=>c.field==="marks")!.quote = "2 puntos";
    expect(()=>checkQuantityContexts(e,source)).toThrow(/Marks contradict/);
    location.text = "30 minutos";
    e.claims = e.claims.filter(c=>c.field==="durationMinutes");
    e.claims.find(c=>c.field==="durationMinutes")!.quote = "30 minutos";
    expect(()=>checkQuantityContexts(e,source)).toThrow(/Duration contradicts/);
  });

  it("uses explicit counts and tariffs for named groups in the existing choice layout", async () => {
    const {e,location} = await uncoded();
    const text = "Sección B: " + madrid.choice;
    location.text += "\n" + text;
    e.facts.selection = "optional";
    e.claims.find(c=>c.field==="selection")!.quote = text;
    expect(verifiedOptionalLayout(validateEvidence(e))?.choices).toEqual([
      { section: "Section B", answerCount: 1, groupCount: 2, marksPerGroup: 2 },
    ]);
    const french = "Partie B : Répondez à deux des trois questions. Chaque question vaut 5 points.";
    expect(sourceChoicePassages(french)[0]?.rule).toEqual({
      section: "Part B", answerCount: 2, groupCount: 3, marksPerGroup: 5,
    });
    expect(sourceCompulsoryPassages("Partie A : Répondez à toutes les questions (10 points)")[0]).toMatchObject({marks:10,allQuestions:true});
    expect(hasQuestionChoiceCount("No responda a una de las dos preguntas.")).toBe(false);
    expect(hasQuestionChoiceCount("Ne répondez à deux des trois questions que si indiqué.")).toBe(false);
  });

  it("verifies the AP sections without reading score weights as raw marks or assuming free-response length", async () => {
    expect(ap.map(durationValues)).toEqual([[100],[90]]);
    expect(ap.map(text=>sourceResponseFormats(text))).toEqual([["mcq_single"],[]]);
    const {e,location} = await uncoded();
    location.text += " " + ap[0];
    e.facts.marks = 50;
    e.claims.find(c=>c.field==="marks")!.quote = ap[0];
    expect(()=>validateEvidence(e)).toThrow(/Marks contradict/);
  });

  it.each([
    ["QCM, réponses courtes et réponses développées", ["mcq_single","short_answer","long_form"]],
    ["Preguntas de opción múltiple, respuestas cortas y preguntas de desarrollo", ["mcq_single","short_answer","long_form"]],
    ["Sans QCM", []], ["No se incluyen preguntas de desarrollo", []],
    ["Quatre exercices indépendants", []],
  ] as const)("requires affirmative format evidence in %s", (text,formats) => {
    expect(sourceResponseFormats(text)).toEqual(formats);
  });

  it("compiles a synthetic institution brief with a named module, no exam code and explicit inapplicability", async () => {
    const {t,e} = await uncoded();
    validateEvidenceTemplate(t,e);
    expect(compileTemplate(t)).toMatchObject({tier:null, paperId:"Final assessment",totalMarks:6,durationMinutes:30});
    expect(compileTemplate(t).componentCode).toBeUndefined();
    delete e.identity.sourceLanguage;
    delete e.identity.outputLanguage;
    expect(compileTemplate(t).profileIdentity).toMatchObject({subject:"Biology",tierApplicability:"not_applicable"});
    expect(compileTemplate(t).componentCode).toBeUndefined();
    delete e.identity.tierApplicability;
    expect(()=>validateEvidenceTemplate(t,e)).toThrow(/unknown/);
  });
  it("blocks declarations inconsistent with a UK tiered qualification or direct evidence", async () => {
    const {e,location} = await uncoded();
    location.text += " Higher tier.";
    expect(()=>validateEvidence(e)).toThrow(/Tier applicability/);
    location.text = location.text.replace(" Higher tier.", "");
    e.identity.qualification = "GCSE";
    expect(()=>validateEvidence(e)).toThrow(/Tier applicability/);
  });

  it("refuses a conflicting exercise count, invalid language weight or optional exercises", async () => {
    const {e,location} = await uncoded();
    const written = source.notice.split("\nII.")[0];
    location.page = 1;
    e.facts.durationMinutes = 240;
    e.facts.marks = 20;
    e.claims.find(c=>c.field==="marks")!.quote = "sur 20 points";
    e.claims.find(c=>c.field==="durationMinutes")!.quote = "4 heures";
    function derive(text:string) {
      return verifiedExercises(retainExerciseRules(e,[{documentId:e.documents[0].id,pages:[{page:1,text}]}]));
    }
    expect(derive(written)).toEqual({count:4,minMarks:4,maxMarks:8,languageMarks:2});
    expect(()=>derive(written+" Le sujet comporte cinq exercices indépendants.")).toThrow(/disagree/);
    expect(()=>derive(written.replace("sur vingt","sur dix"))).toThrow(/total/);
    expect(()=>derive(written+" Durée : 3 heures.")).toThrow(/disagree/);
    expect(()=>derive(written+" La note globale est de 25 points.")).toThrow(/disagree/);
    expect(()=>derive(written+" Répondez à trois des quatre exercices.")).toThrow(/unambiguous/);
    expect(()=>derive(written+" Exercices au choix.")).toThrow(/unambiguous/);
    expect(derive(written.replace("4 heures","3 heures"))).toBeUndefined();
  });
});
