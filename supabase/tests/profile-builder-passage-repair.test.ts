// @vitest-environment node
import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import {
  advanceSourceJob,
  locationMatchesSuppliedPage,
  prepareSourceJob,
  type SourceJobDeps,
} from "../functions/_shared/profile-builder-jobs";
import type { ProfileEvidence } from "../functions/_shared/profile-evidence";
import type { TemplateIdentity } from "../functions/_shared/profile-template";
import { sourceTextIncludes } from "../functions/_shared/source-text-match";
import { memoryJobStore, ownerKey } from "./profile-builder-jobs-fixtures";

interface Passage {
  page: number;
  text: string;
}
interface ReadPayload {
  chunkId: string;
  identity: TemplateIdentity;
  documents: Array<{ id: string; checksum: string; pages: Passage[] }>;
}
interface RepairPayload {
  locations: Array<{
    documentId: string;
    locationId: string;
    page: number;
    text: string;
    quotes: string[];
  }>;
  pages: Array<{
    documentId: string;
    page: number;
    passages: string[];
  }>;
}
type Replacement = Pick<RepairPayload["locations"][number], "documentId" | "locationId" | "text">;

const owner = "93000000-0000-4000-8000-000000000003";
const selectedPages = [1, 13, 14, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 45, 48, 67];
const topicPages = [26, 27, 28, 29, 30, 32, 33, 34, 35, 36, 37];
const unsupportedLine = "The assessment includes an oral interview.";
const stitchedCodes = "Subject codes: GCE - 9BS0\nPaper code: Paper 2: 9BS0/02";

function publicPdfExcerpts() {
  const pages = Array<string>(68).fill("");
  for (const part of ["official", "scope", "continuation", "paper-2"]) {
    const fixture: { source: { sha256: string }; excerpts: Passage[] } = JSON.parse(
      readFileSync(new URL(`./fixtures/edexcel-alevel-business-${part}.json`, import.meta.url), "utf8"),
    );
    expect(fixture.source.sha256).toBe("8d66018d0a9d826cdb9729c78012d73f5e7ab32bd8946f9eb9fd501827c9829f");
    for (const excerpt of fixture.excerpts) pages[excerpt.page - 1] = excerpt.text;
  }
  // Omitted background pages of the public PDF put it above the threshold
  // for passage selection. Keep that index path without storing those pages.
  pages[59] = "Supporting material\n" + "x".repeat(37_000);
  return pages;
}

function readPaperTwo(payload: ReadPayload, extraLocationText: string) {
  // Recreate the reported response shape using the public passages and the
  // reported stitched locations. The account's original response is private.
  const source = payload.documents[0];
  expect([...new Set(source.pages.map(({ page }) => page))]).toEqual(selectedPages);
  const locations: ProfileEvidence["documents"][number]["locations"] = [];
  const claims: ProfileEvidence["claims"] = [];
  const addLocation = (page: number, text: string) => {
    const id = `${payload.chunkId}-page-${page}`;
    locations.push({ id, page, section: "Paper 2 evidence", text });
    return id;
  };
  const cite = (field: string, locationId: string, quote: string, rule: "observed" | "mandatory" = "observed") => {
    claims.push({ field, documentId: source.id, locationId, quote, rule });
  };
  const topics: string[] = [];
  for (const page of topicPages) {
    const fragments = source.pages.filter((fragment) => fragment.page === page);
    expect(fragments.length).toBeGreaterThan(1);
    const spans = fragments.map((fragment) => fragment.text.trim().replace(/\s+/g, " "));
    const id = addLocation(page, spans.join("\n"));
    for (const topic of spans) {
      topics.push(topic);
      cite("topics", id, topic);
    }
  }
  expect(topics).toHaveLength(51);

  const overview = source.pages.find(({ page }) => page === 14)!.text;
  const overviewId = addLocation(14, overview.trim());
  cite("selection", overviewId, "Students answer all questions from both sections.");
  cite("formats", overviewId, "Sections A and B each comprise one data response question broken down into a number of parts, including one extended open-response question.");
  const summary = source.pages.find(({ page }) => page === 45)!.text;
  const stitchedSummary = summary.split("\n").filter((line) =>
    /^(?:Paper 2:|\*Paper code:|●\s+The assessment)/.test(line),
  ).map((line) => line.trim()).join("\n");
  const summaryId = addLocation(45, stitchedSummary + extraLocationText);
  cite("durationMinutes", summaryId, "The assessment is 2 hours.");
  cite("marks", summaryId, "The assessment comprises 100 marks.", "mandatory");
  const codesId = addLocation(67, stitchedCodes);

  expect(locationMatchesSuppliedPage(source.pages, { page: 45, text: stitchedSummary })).toBe(false);
  expect(locationMatchesSuppliedPage(source.pages, { page: 67, text: stitchedCodes })).toBe(false);
  const evidence: ProfileEvidence = {
    version: 1,
    identity: payload.identity,
    documents: [{
      id: source.id,
      checksum: source.checksum,
      title: "Pearson Edexcel Level 3 Advanced GCE in Business",
      version: payload.identity.specificationVersion,
      kind: "specification",
      authority: "owner_supplied",
      url: null,
      state: "active",
      retrievedOn: "2026-11-17",
      applicableCohort: "First assessment 2017",
      locations,
    }],
    facts: {
      marks: 100,
      durationMinutes: 120,
      topics,
      tier: null,
      calculator: "unknown",
      selection: "all_compulsory",
      formats: ["short_answer", "long_form"],
      mathsRequirement: null,
      practicalRequirement: null,
    },
    claims,
    unresolved: [],
    conflicts: [],
  };
  return {
    evidence,
    identityClaims: [{ field: "course", documentId: source.id, locationId: codesId, quote: "GCE - 9BS0" }],
  };
}

async function prepare({
  replace,
  missingQuote = false,
  marksFromWeight = false,
}: {
  replace?: (replacement: Replacement) => Replacement[];
  missingQuote?: boolean;
  marksFromWeight?: boolean;
} = {}) {
  const pages = publicPdfExcerpts();
  const memory = memoryJobStore();
  const result = (value: unknown) => ({ value, promptTokens: 10, completionTokens: 5 });
  const model = vi.fn<SourceJobDeps["model"]>();
  model.mockImplementationOnce(async (_system, raw) => {
    const value = readPaperTwo(raw as ReadPayload, replace || missingQuote ? "\n" + unsupportedLine : "");
    if (missingQuote) {
      value.evidence.claims.find(({ field }) => field === "durationMinutes")!.quote = unsupportedLine;
    }
    if (marksFromWeight) value.evidence.facts.marks = 35;
    return result(value);
  });
  if (replace) {
    model.mockImplementationOnce(async (_system, raw) => {
      const payload = raw as RepairPayload;
      expect(payload).not.toHaveProperty("invalidExtraction");
      expect(payload).not.toHaveProperty("documents");
      expect(payload.locations).toHaveLength(1);
      const [{ documentId, locationId, page, text, quotes }] = payload.locations;
      expect({ documentId, page }).toEqual({ documentId: "upload-1", page: 45 });
      expect(text).toContain(unsupportedLine);
      expect(quotes).toEqual(expect.arrayContaining(["The assessment is 2 hours.", "The assessment comprises 100 marks."]));
      expect(payload.pages).toHaveLength(1);
      const [{ passages }] = payload.pages;
      expect(payload.pages[0]).toMatchObject({ documentId, page });
      expect(passages).toHaveLength(1);
      expect(pages[44]).toContain(passages[0].trim());
      expect(passages[0]).not.toMatch(/9BS0\/01|Raising finance/);
      return result({ locations: replace({ documentId, locationId, text: passages[0].trim() }) });
    });
  }
  const deps: SourceJobDeps = { store: memory.store, parsePdf: async () => [...pages], model };
  const requestId = crypto.randomUUID();
  const prepared = await prepareSourceJob(owner, {
    action: "prepare_source",
    requestId,
    identity: {
      country: "GB", educationSystem: "UK", stage: "Secondary",
      qualification: "A-level", subject: "Business", organisation: "Pearson Edexcel",
      course: "9BS0", component: "9BS0/02", specificationVersion: "Not verified", tier: null,
    },
    specificationVersionIntent: "source",
    mode: "full_mock",
    uploads: [{ contentType: "application/pdf", base64: btoa("%PDF-1.7\nPearson reference excerpts") }],
  }, deps);
  expect(prepared).toMatchObject({ stage: "identifying", assessmentConfirmed: true });
  const record = () => memory.records.get(ownerKey(owner, requestId))!;
  return { advance: () => advanceSourceJob(owner, requestId, deps), model, record, pages };
}

it("validates the reported Business Paper 2 passages without a provider repair", async () => {
  const runtime = await prepare();
  const ready = await runtime.advance();
  expect(ready.stage, JSON.stringify(ready)).toBe("ready");
  expect(ready.validationIssues).toBeUndefined();
  expect(ready.missingItems).toBeUndefined();
  expect(runtime.model).toHaveBeenCalledOnce();
  expect(runtime.record().callIntents).toBe(1);
  const evidence = runtime.record().data.evidence!;
  expect(evidence.facts).toMatchObject({ marks: 100, durationMinutes: 120, tier: "not_tiered" });
  expect(evidence.facts.topics).toEqual(expect.arrayContaining(["2.1.1 Internal finance", "3.6.3 Scenario planning"]));
  const locations = evidence.documents[0].locations;
  const summary = locations.find(({ page }) => page === 45)!;
  expect(sourceTextIncludes(runtime.pages[44], summary.text)).toBe(true);
  expect(summary.text).toContain("Sections A and B");
  const codes = locations.find(({ page }) => page === 67)!;
  const indexedPages = runtime.record().data.chunks.flatMap((chunk) =>
    chunk.sources.filter(({ documentId }) => documentId === evidence.documents[0].id)
      .flatMap((source) => source.pages),
  );
  // The index omits the intervening sibling paper code on this page.
  expect(locationMatchesSuppliedPage(indexedPages, codes)).toBe(true);
  expect(codes.text).toContain("reference purposes");
  expect(codes.text).not.toContain("9BS0/01");
});

it("retries only the unmatched passage and keeps the original extraction's facts and other locations", async () => {
  const runtime = await prepare({ replace: (replacement) => [replacement] });
  const retry = await runtime.advance();
  expect(retry.stage, JSON.stringify(retry)).toBe("identifying");
  expect(retry.validationIssues).toEqual([expect.objectContaining({ attempt: 1, code: "unmatched_quote" })]);
  expect(runtime.record().data.evidence).toBeNull();
  const ready = await runtime.advance();
  expect(ready.stage, JSON.stringify(ready)).toBe("ready");
  expect(runtime.model).toHaveBeenCalledTimes(2);
  const evidence = runtime.record().data.evidence!;
  expect(evidence.facts).toMatchObject({ marks: 100, durationMinutes: 120 });
  expect(evidence.facts.topics).toEqual(expect.arrayContaining(["2.1.1 Internal finance", "3.6.3 Scenario planning"]));
  expect(evidence.documents[0].locations.find(({ page }) => page === 45)?.text).toContain("Sections A and B");
  expect(evidence.documents[0].locations.find(({ page }) => page === 67)?.text).toContain("reference purposes");
  expect(JSON.stringify(evidence)).not.toContain(unsupportedLine);
});

it("resumes a pending repair from a previous version without reserving another provider call", async () => {
  const runtime = await prepare();
  const record = runtime.record();
  const chunk = record.data.chunks[0];
  record.callIntents = 1;
  record.quotaReserved = true;
  record.data.repairedChunks = [chunk.id];
  record.data.extractionError = "A source reference could not be matched to its supplied page.";
  record.data.invalidExtraction = readPaperTwo({
    chunkId: chunk.id,
    identity: record.data.identity,
    documents: chunk.sources.map(({ documentId, pages }) => ({
      id: documentId,
      checksum: record.data.documents.find(({ id }) => id === documentId)!.checksum,
      pages,
    })),
  }, "");
  const ready = await runtime.advance();
  expect(ready.stage, JSON.stringify(ready)).toBe("ready");
  expect(runtime.record().data.invalidExtraction).toBeUndefined();
  expect(runtime.record().callIntents).toBe(1);
  expect(runtime.model).not.toHaveBeenCalled();
});

it("stops without a provider repair when a claim quote is missing from the cited page", async () => {
  const runtime = await prepare({ missingQuote: true });
  expect((await runtime.advance()).stage).toBe("identifying");
  const failed = await runtime.advance();
  expect(failed.stage, JSON.stringify(failed)).toBe("failed");
  expect(failed.validationIssues).toEqual([expect.objectContaining({ attempt: 1, code: "unmatched_quote" })]);
  expect(failed.needs).toEqual(["A quoted source passage did not match the supplied document text."]);
  expect(runtime.record().data.evidence).toBeNull();
  expect(runtime.model).toHaveBeenCalledOnce();
});

it("does not use an intervening qualification weight as the mark total after local repair", async () => {
  const runtime = await prepare({ marksFromWeight: true });
  const retry = await runtime.advance();
  expect(retry.stage, JSON.stringify(retry)).toBe("identifying");
  expect(retry.validationIssues).toEqual([
    expect.objectContaining({ attempt: 1, code: "contradictory_fact", field: "marks" }),
  ]);
  expect(runtime.record().data.evidence).toBeNull();
  expect(runtime.model).toHaveBeenCalledOnce();
});

it("does not use an intervening qualification weight as the mark total after a provider repair", async () => {
  const runtime = await prepare({ marksFromWeight: true, replace: (replacement) => [replacement] });
  expect((await runtime.advance()).stage).toBe("identifying");
  const failed = await runtime.advance();
  expect(failed.stage, JSON.stringify(failed)).toBe("failed");
  expect(failed.validationIssues).toEqual([
    expect.objectContaining({ attempt: 1, code: "unmatched_quote" }),
    expect.objectContaining({ attempt: 2, code: "contradictory_fact", field: "marks" }),
  ]);
  expect(runtime.record().data.evidence).toBeNull();
  expect(runtime.model).toHaveBeenCalledTimes(2);
});

it.each<[string, (replacement: Replacement) => Replacement[]]>([
  ["invented text", (replacement) => [{ ...replacement, text: unsupportedLine }]],
  ["a literal passage omitting the cited claims", (replacement) => [{ ...replacement, text: "First assessment: May/June 2017." }]],
  ["a mismatched location ID", (replacement) => [{ ...replacement, locationId: "other" }]],
  ["a missing replacement", () => []],
  ["a duplicate replacement", (replacement) => [replacement, replacement]],
])("rejects %s in the bounded passage repair", async (_name, replace) => {
  const runtime = await prepare({ replace });
  expect((await runtime.advance()).stage).toBe("identifying");
  const failed = await runtime.advance();
  expect(failed.stage, JSON.stringify(failed)).toBe("failed");
  expect(failed.validationIssues?.map(({ attempt }) => attempt)).toEqual([1, 2]);
  expect(failed.proposal).toBeUndefined();
  expect(runtime.record().data.evidence).toBeNull();
  expect((await runtime.advance()).stage).toBe("failed");
  expect(runtime.model).toHaveBeenCalledTimes(2);
});
