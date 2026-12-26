// @vitest-environment node
import { expect, it, vi } from "vitest";
import fixture from "./fixtures/gcse/edexcel-maths-1ma1.json";
import retained from "./fixtures/gcse/edexcel-maths-1h-reader-reply.json";
import {
  advanceSourceJob, answerSourceJob, confirmSourceJob, getSourceJob, prepareSourceJob, type SourceJobDeps,
} from "../functions/_shared/profile-builder-jobs";
import { prepareProfileSave } from "../functions/_shared/profile-builder-service";
import { compileTemplate } from "../functions/_shared/profile-template";
import { snapshotTemplate, templateSnapshotPlan } from "../functions/_shared/profile-template-context";
import { WRITTEN_FORMAT_WARNING, WRITTEN_PAPER_FIELD, WRITTEN_SELECTION_WARNING } from "../functions/_shared/profile-written-assessment";
import { memoryJobStore, ownerKey } from "./profile-builder-jobs-fixtures";

const pages = Array.from({ length: fixture.pageCount }, (_, i) => (fixture.pages as Record<string, string>)[i + 1] ?? "");
const identity = {
  country: "GB", educationSystem: "UK", stage: "Secondary", qualification: "GCSE", subject: "Maths GCSE",
  organisation: "Pearson Edexcel", course: "1MA1", component: "Not verified", specificationVersion: "Not verified",
  tier: "higher" as const, sourceLanguage: "en", outputLanguage: "en",
};

async function readPaper(fullCitations = false) {
  const owner = "95100000-0000-4000-8000-000000000012", requestId = crypto.randomUUID(), memory = memoryJobStore();
  const model = vi.fn<SourceJobDeps["model"]>(async (_system, raw, _budget, stage) => {
    const payload = raw as {
      identity: unknown; chunkId: string; documents: { checksum: string; pages: { page: number }[] }[];
      evidence: { facts: { topics: string[] } };
    };
    const tokens = { promptTokens: 1, completionTokens: 1 };
    if (stage === "draft") {
      const topics: string[] = payload.evidence.facts.topics;
      const groups = Array.from({ length: 10 }, (_, i) => {
        const topic = topics[i % topics.length];
        return { id: `group-${i}`, parts: [
          { id: `a-${i}`, marks: 2, topic, response: "short_answer", demand: "AO1", resource: "none" },
          { id: `b-${i}`, marks: 6, topic, response: "long_form", demand: "AO2", resource: "none" },
        ] };
      });
      return { ...tokens, value: {
        identity: payload.identity, mode: "full_mock", schemaVersion: 1, marks: 80, durationMinutes: 90,
        calculator: "not_allowed", topics, sections: [{ id: "paper", title: "Paper 1", groups }],
        designDecisions: [], warnings: [],
      } };
    }
    if (fullCitations) {
      // Keep the original reply's assessment text and identity references.
      // The follow-up receives only pages 13 and 33, without the cover or
      // codes appendix. Never send a reference to a page outside the read.
      const reply = structuredClone(retained.reply);
      const supplied = payload.documents[0];
      const doc = reply.evidence.documents[0];
      doc.checksum = supplied.checksum;
      doc.locations = doc.locations.filter(l => supplied.pages.some(p => p.page === l.page));
      reply.identityClaims = reply.identityClaims.filter(c => doc.locations.some(l => l.id === c.locationId));
      for (const location of doc.locations) location.id = location.id.replace(retained.chunkId, payload.chunkId);
      for (const claim of [...reply.evidence.claims, ...reply.identityClaims])
        claim.locationId = claim.locationId.replace(retained.chunkId, payload.chunkId);
      return { ...tokens, value: reply };
    }
    // Use the existing reader fixture's literal assessment claims, with just
    // their individual quotes. Only the supplied page establishes "written".
    const { facts, claims, documents } = retained.reply.evidence;
    const document = payload.documents[0];
    const locations = claims.map(({ quote }, index) => ({
      id: `${payload.chunkId}-${index}`, page: 33, section: "Overview of assessment", text: quote,
    }));
    return { ...tokens, value: { identityClaims: [], evidence: {
      version: 1, identity: payload.identity, facts, unresolved: [], conflicts: [],
      documents: [{ ...documents[0], checksum: document.checksum, locations }],
      claims: claims.map((claim, index) => ({ ...claim, locationId: locations[index].id })),
    } } };
  });
  const deps: SourceJobDeps = { store: memory.store, parsePdf: async () => pages, model };
  const prepared = await prepareSourceJob(owner, { action: "prepare_source", requestId, identity,
    reviewAssessment: true, specificationVersionIntent: "source", mode: "full_mock",
    uploads: [{ contentType: "application/pdf", base64: Buffer.from("%PDF-1.7 spec").toString("base64") }] }, deps);
  await answerSourceJob(owner, requestId, { revision: prepared.revision!, answers: { assessment: "1MA1/1H" } }, deps);
  const view = await advanceSourceJob(owner, requestId, deps);
  return { owner, requestId, deps, view, model, record: memory.records.get(ownerKey(owner, requestId))! };
}

it("recognises a written 1MA1/1H paper on the first read without promoting practice rules to source facts", async () => {
  const { view, record, model } = await readPaper();
  expect(view.stage, JSON.stringify([view.validationIssues, view.needs])).toBe("ready");
  const evidence = record.data.evidence!;
  expect(evidence.facts).toEqual(retained.reply.evidence.facts);
  expect(evidence.claims.some(c => c.field === "selection" || c.field === "formats")).toBe(false);
  const written = evidence.claims.find(c => c.field === WRITTEN_PAPER_FIELD)!;
  expect(written.quote).toMatch(/written examination/i);
  const location = evidence.documents[0].locations.find(l => l.id === written.locationId)!;
  expect(location.page).toBe(33);
  expect(location.text.length).toBeLessThanOrEqual(1000);
  expect(fixture.pages["33"]).toContain(location.text);
  expect(model).toHaveBeenCalledOnce();
});

it("reopens a two-read 1MA1/1H checkpoint without another read and saves both disclosures after Review", async () => {
  const { owner, requestId, deps, model, record } = await readPaper(true);
  // Reconstruct the former gate after each read. The selected page follow-up
  // still uses the ordinary source reader, scoped page index and call budget.
  const needs = ["Add the assessment page showing the question formats.",
    "Add the assessment instructions showing which questions to answer."];
  record.data.needs = needs;
  record.data.missingItems = [{ field: "source_pages", question: needs[0] }];
  await answerSourceJob(owner, requestId, { revision: record.revision, answers: { source_pages: "13,33" } }, deps);
  const second = await advanceSourceJob(owner, requestId, deps);
  expect(record.stage, JSON.stringify(second.validationIssues)).toBe("ready");
  expect(record.data.answeredPages).toEqual(["13,33"]);
  expect(record.callIntents).toBe(2);
  expect(record.data.partials).toHaveLength(2);
  for (const chunk of record.data.chunks) {
    const supplied = chunk.sources[0].pages;
    expect(supplied.find(p => p.page === 13)?.text).not.toContain("range of question types");
    expect(supplied.find(p => p.page === 33)?.text.length).toBeGreaterThan(1000);
  }
  // Keep both reads' references. Earlier jobs had no separate written-paper claim.
  const evidence = record.data.evidence!;
  const recovered = new Set(evidence.claims.filter(c => c.field === WRITTEN_PAPER_FIELD).map(c => c.locationId));
  evidence.claims = evidence.claims.filter(c => c.field !== WRITTEN_PAPER_FIELD);
  evidence.documents[0].locations = evidence.documents[0].locations.filter(l => !recovered.has(l.id));
  record.data.needs = needs;
  record.data.missingItems = [{ field: "source", question: needs[0] }];
  expect(evidence.facts).toEqual(retained.reply.evidence.facts);
  const before = structuredClone(record);
  const ready = await getSourceJob(owner, requestId, deps);
  expect(ready).toMatchObject({ stage: "ready", jobId: requestId, mode: "full_mock",
    identity: { course: "1MA1", component: "1MA1/1H", tier: "higher" },
    assessmentFacts: { marks: 80, durationMinutes: 90, topicCount: 6 } });
  const warnings = expect.arrayContaining([WRITTEN_SELECTION_WARNING, WRITTEN_FORMAT_WARNING]);
  expect(ready.practiceDefaults).toEqual(warnings);
  expect(ready.missingItems).toBeUndefined();
  expect(record).toEqual(before);
  const confirmed = await confirmSourceJob(owner, requestId, { identity: ready.identity!, mode: ready.mode }, deps);
  expect(confirmed.stage).toBe("drafting");
  expect(model.mock.calls.map(call => call[3])).toEqual(["extraction", "extraction"]);
  const review = await advanceSourceJob(owner, requestId, deps);
  expect(review.stage, JSON.stringify(review.validationIssues)).toBe("complete");
  expect(model.mock.calls.map(call => call[3])).toEqual(["extraction", "extraction", "draft"]);
  expect(model.mock.calls[2][1]).toMatchObject({
    practiceSelection: "all_compulsory", writtenResponseDefaults: ["short_answer", "long_form"],
    evidence: { facts: { formats: [], selection: "unknown" } },
  });
  const proposal = review.proposal!;
  expect(proposal.template.warnings).toEqual(warnings);
  // An edit at the warning limit cannot erase the disclosures.
  const { context, settings } = prepareProfileSave(proposal, { ...proposal.template,
    warnings: Array.from({ length: 20 }, (_, i) => `Review note ${i}`) });
  expect(context.template.warnings).toEqual(warnings);
  expect(context.evidence!.facts).toEqual(retained.reply.evidence.facts);
  const plan = templateSnapshotPlan(snapshotTemplate({ ...settings, profile_template: context }))!;
  expect(plan).toMatchObject({ totalMarks: 80, durationMinutes: 90, tier: "higher" });
  expect(plan.choiceSections).toBeUndefined();
  expect(() => prepareProfileSave(proposal, { ...proposal.template, calculator: "allowed" })).toThrow(/calculator/i);
  expect(() => prepareProfileSave(proposal, { ...proposal.template, durationMinutes: 60 })).toThrow(/duration/i);
  expect(() => prepareProfileSave(proposal, { ...proposal.template, marks: 90 })).toThrow(/marks/i);
  expect(() => prepareProfileSave(proposal, { ...proposal.template,
    identity: { ...proposal.template.identity, tier: "foundation" } })).toThrow(/tier/i);
  const optional = structuredClone(proposal.template);
  // Keep 80 achievable marks, so only the invented choice can fail here.
  const section = optional.sections[0];
  section.answerCount = section.groups.length;
  section.groups.push({ id: "extra", parts: [{ ...section.groups[0].parts[0], id: "extra-part", marks: 8 }] });
  expect(compileTemplate(optional).totalMarks).toBe(80);
  expect(() => prepareProfileSave(proposal, optional)).toThrow(/compulsory|optional|choice/i);
});
