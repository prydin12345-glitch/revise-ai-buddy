// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import fixture from "./fixtures/gcse/edexcel-maths-1ma1.json";
import { discoverSourceAssessments, resolveSourceAssessment } from "../functions/_shared/profile-assessment-discovery";
import { distinctPaperCodes, indexDocumentPages, scopeDocumentQualification } from "../functions/_shared/profile-document-index";
import { advanceSourceJob, answerSourceJob, prepareSourceJob, type SourceJobDeps } from "../functions/_shared/profile-builder-jobs";
import { ownerEvidence } from "./profile-builder-fixtures";
import { memoryJobStore, ownerKey } from "./profile-builder-jobs-fixtures";

// Excerpts by default; the whole public document when EDEXCEL_GCSE_PAGES points at its extracted pages.
const pages: string[] = process.env.EDEXCEL_GCSE_PAGES
  ? JSON.parse(readFileSync(process.env.EDEXCEL_GCSE_PAGES, "utf8"))
  : Array.from({ length: fixture.pageCount }, (_, i) => (fixture.pages as Record<string, string>)[String(i + 1)] ?? "");
const doc = { id: "upload-1", checksum: "a".repeat(64), pages };
const combinedMessage = /Choose AS or A-level|AS and A-level|AS\/A-level/;

describe("Pearson Edexcel GCSE Mathematics (1MA1, Issue 2)", () => {
  it("has the progression sentence on page 46 and the Paper 1 summary on page 33", () => {
    expect(pages).toHaveLength(54);
    expect(pages[45]).toContain("further study of mathematics at AS and A level, and also to");
    expect(pages[32]).toContain("Paper 1   *Paper code: 1MA1/1F or 1MA1/1H");
  });

  it.each([undefined, "GCSE", "GCSE (9-1)"])("is not treated as a combined AS/A-level specification (selected: %s)", (qualification) => {
    for (const course of [undefined, "1MA1"]) {
      const scope = scopeDocumentQualification(pages, qualification, course);
      expect(scope.reason).toBeUndefined();
      expect(scope.ambiguous).toBe(false);
      expect(scope.qualifications).toEqual([]);
    }
  });

  it("finds every paper at both tiers without a conflict warning", async () => {
    const found = await discoverSourceAssessments([doc], { subject: "Maths GCSE", qualification: "GCSE", course: "1MA1" });
    expect(found.ambiguous).toBe(false);
    expect(found.warnings.join(" ")).not.toMatch(combinedMessage);
    expect(found.candidates.map(c => [c.label, c.componentCode, c.courseCode, c.references[0].page])).toEqual([
      ["Paper 1", "1MA1/1F", "1MA1", 33], ["Paper 1", "1MA1/1H", "1MA1", 33],
      ["Paper 2", "1MA1/2F", "1MA1", 34], ["Paper 2", "1MA1/2H", "1MA1", 34],
      ["Paper 3", "1MA1/3F", "1MA1", 35], ["Paper 3", "1MA1/3H", "1MA1", 35],
    ]);
    // A typed code picks its tier; the bare paper name alone cannot choose one.
    expect(resolveSourceAssessment(found.candidates, "1MA1/1H")?.componentCode).toBe("1MA1/1H");
    expect(resolveSourceAssessment(found.candidates, "Paper 1")).toBeNull();
  });

  it.each(["1MA1/1H", "1MA1/1F", "1MA1/2H", "1MA1/3F"])("reads the rules for %s from its own page", (component) => {
    const number = component.at(-2)!;
    const index = indexDocumentPages(pages, { component, componentAliases: [`Paper ${number}`], qualification: "GCSE", course: "1MA1", subject: "Maths GCSE" });
    expect(index.coverage).toEqual({ complete: true });
    const text = index.chunks.flatMap(chunk => chunk.pages).filter(page => page.page >= 33 && page.page <= 35).map(page => page.text).join("\n");
    expect(text).toContain(`Paper ${number}`);
    expect(text).toContain("80 marks available");
    expect(text).toContain("1 hour and 30 minutes (both Foundation and Higher tier papers)");
    expect(text).toContain(number === "1" ? "No calculator is allowed" : "Calculator allowed");
    // Sibling papers never leak into the selected paper.
    for (const other of ["1", "2", "3"].filter(n => n !== number)) expect(text).not.toContain(`Paper ${other}   *Paper code`);
  });

  it("carries Higher Paper 1H through to the read step: 80 marks, 90 minutes, no calculator", async () => {
    const identity = { country: "GB", educationSystem: "UK", stage: "Secondary", qualification: "GCSE", subject: "Maths GCSE",
      organisation: "Pearson Edexcel", course: "GCSE Maths GCSE", component: "Not verified", specificationVersion: "Not verified", tier: "higher" as const };
    // The stand-in reader may cite only literal lines from the pages it is given.
    const model: SourceJobDeps["model"] = async (_system, payload: any) => {
      const evidence = await ownerEvidence(); const base = evidence.documents[0];
      evidence.identity = payload.identity; evidence.documents = []; evidence.claims = [];
      evidence.facts = { ...evidence.facts, marks: null, durationMinutes: null, tier: null, calculator: "unknown", topics: [], selection: "unknown", formats: [] };
      const topics = ["Number", "Algebra", "Ratio, proportion and rates of change", "Geometry and measures", "Probability", "Statistics"];
      const refs: [string, string][] = [["marks", "80 marks available"], ["durationMinutes", "1 hour and 30 minutes (both Foundation and Higher tier papers)"],
        ["calculator", "No calculator is allowed"], ["tier", "Higher tier grades – 4 to 9 available (grade 3 allowed)."],
        ...topics.map((topic, i) => ["topics", `${i + 1}.   ${topic}`] as [string, string])];
      for (const upload of payload.documents) {
        const locations = refs.flatMap(([field, quote], i) => {
          const match = upload.pages.find((page: any) => page.text.includes(quote));
          if (!match) return [];
          if (field === "marks") evidence.facts.marks = 80;
          if (field === "durationMinutes") evidence.facts.durationMinutes = 90;
          if (field === "calculator") evidence.facts.calculator = "not_allowed";
          if (field === "tier") evidence.facts.tier = "higher";
          if (field === "topics") evidence.facts.topics.push(quote.replace(/^\d\.\s+/, ""));
          const id = `${upload.id}-loc-${i}`;
          evidence.claims.push({ field, quote, documentId: upload.id, locationId: id, rule: "mandatory" } as any);
          return [{ id, page: match.page, section: "Paper 1", text: quote }];
        });
        evidence.documents.push({ ...base, title: "Specification", id: upload.id, checksum: upload.checksum, kind: "specification", version: payload.identity.specificationVersion, locations });
      }
      return { value: { evidence, identityClaims: [] }, promptTokens: 1, completionTokens: 1 };
    };
    const owner = "95100000-0000-4000-8000-000000000009", requestId = crypto.randomUUID(), memory = memoryJobStore();
    const deps: SourceJobDeps = { model: vi.fn(model), store: memory.store, parsePdf: async () => pages };
    const uploads = [{ contentType: "application/pdf" as const, base64: Buffer.from("%PDF-1.7 spec").toString("base64") }];
    const prepared = await prepareSourceJob(owner, { action: "prepare_source", requestId, identity, mode: "full_mock",
      specificationVersionIntent: "source", uploads, reviewAssessment: true } as any, deps);
    expect(JSON.stringify(prepared)).not.toMatch(combinedMessage);
    expect(prepared.assessmentChoices).toHaveLength(6);
    // The manually typed code is accepted as it stands.
    const answered = await answerSourceJob(owner, requestId, { revision: prepared.revision!, answers: { assessment: "1MA1/1H" } } as any, deps);
    expect(answered.identity).toMatchObject({ qualification: "GCSE", course: "1MA1", component: "1MA1/1H", tier: "higher" });
    const read = await advanceSourceJob(owner, requestId, deps);
    const facts = memory.records.get(ownerKey(owner, requestId))!.data.evidence!.facts;
    expect(facts).toMatchObject({ marks: 80, durationMinutes: 90, calculator: "not_allowed", tier: "higher" });
    expect(facts.topics).toHaveLength(6);
    expect(JSON.stringify([read.needs, read.validationIssues])).not.toMatch(/tier|AS or A-level|topics|total marks|duration/i);
    expect(deps.model).toHaveBeenCalledTimes(1);
  });
});

describe("incidental mentions never decide the qualification, genuine combined sources still do", () => {
  const paper = "Assessment overview\nPaper 1\n80 marks\n90 minutes";
  it.each([
    "This course prepares students for progression to\nAS and A level, and also to other study.",
    "Progression\nStudents may continue to AS and A-level Mathematics.",
    "● AS and A-level Mathematics",
    "Further study at\nAS and A level",
  ])("ignores a sentence or list item: %s", (mention) => {
    const texts = ["GCSE Mathematics (1XX1)\nSpecification", paper, "", mention];
    expect(scopeDocumentQualification(texts, "GCSE").ambiguous).toBe(false);
    expect(indexDocumentPages(texts, { component: "Paper 1", qualification: "GCSE" }).coverage.complete).toBe(true);
  });
  it.each([
    [["AS and A-level Physics\nSpecification", "Paper 1\n70 marks\nPaper 1\n85 marks"]],
    [["AQA\nAS and A-level Physics\n7407 / 7408\nSpecification", paper]],
    [["Physics", "", "AS and A-level Physics\nPaper 1\n70 marks\nPaper 1\n85 marks"]],
    [["Physics", "AS and A-level Physics\nIntroduction", "AS and A-level Physics\nContent"]],
    [["AS | A-level\nPaper 1 | Paper 1\n70 marks | 85 marks"]],
  ])("still asks for AS or A-level on a combined specification: %j", (texts) => {
    const scope = scopeDocumentQualification(texts);
    expect(scope.ambiguous).toBe(true);
    expect(scope.reason).toMatch(/Choose AS or A-level/);
    // Picking GCSE cannot unlock a combined AS/A-level source.
    expect(scopeDocumentQualification(texts, "GCSE").ambiguous).toBe(true);
  });
  it("still separates a combined specification once A-level is chosen", () => {
    const page = "AS and A-level Physics\n2.2 AS\nAS Paper 1\n70 marks\n2.3 A-level\nA-level Paper 1\n85 marks";
    const index = indexDocumentPages([page], { component: "Paper 1", qualification: "A-level" });
    const text = index.chunks.flatMap(chunk => chunk.pages.map(p => p.text)).join("\n");
    expect(text).toContain("85 marks");
    expect(text).not.toContain("70 marks");
  });
  it("groups only entry variants of one paper, never sibling papers or other courses", () => {
    expect(distinctPaperCodes(["1MA1/1F", "1MA1/1H"])).toBe(1);
    expect(distinctPaperCodes(["8300/1F", "8300/1H", "8300/1f"])).toBe(1);
    expect(distinctPaperCodes(["1MA1/1H", "1MA1/2H"])).toBe(2);
    expect(distinctPaperCodes(["7407/1", "7408/1"])).toBe(2);
    expect(distinctPaperCodes(["J560/01", "J560/04"])).toBe(2);
    expect(distinctPaperCodes(["1MA1/1H", "1ST0/1H"])).toBe(2);
  });
  it("keeps sibling papers listed on one row ambiguous", async () => {
    const found = await discoverSourceAssessments([{ id: "u", checksum: "b".repeat(64), pages: ["Assessment overview\nPaper 1   Paper code: 1XX1/1H or 1XX1/2H\n80 marks"] }]);
    expect(found.candidates.filter(c => c.componentCode).map(c => c.componentCode)).not.toEqual(["1XX1/1H", "1XX1/2H"]);
  });
});
