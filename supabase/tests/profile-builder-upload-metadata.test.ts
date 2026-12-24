// @vitest-environment node
import { expect, it } from "vitest";
import { advanceSourceJob } from "../functions/_shared/profile-builder-jobs";
import type { ProfileEvidence } from "../functions/_shared/profile-evidence";
import { verifiedExercises } from "../functions/_shared/profile-assessment-facts";
import { sourceTextIncludes } from "../functions/_shared/source-text-match";
import { buildProfile, exercises, prepareFrenchRequest } from "./international-french-fixture";
import { ownerKey } from "./profile-builder-jobs-fixtures";
import source from "./fixtures/international/written-maths.json";

// Recreate the reported fields using public excerpts and synthetic IDs. The
// source credit may precede the selected heading and its indexed passages.
async function simulateRead(change: (evidence: ProfileEvidence) => void) {
  const job = await prepareFrenchRequest("Source: " + source.noticeUrl + "\n" + source.notice);
  const respond = job.model.getMockImplementation()!;
  job.model.mockImplementation(async (...args) => {
    const reply = await respond(...args);
    if (args[3] === "extraction") change((reply.value as { evidence: ProfileEvidence }).evidence);
    return reply;
  });
  return job;
}

it.each(["roles and printed URL", "printed URL alone", "roles alone"])(
  "reaches Review and save in one read and one draft despite echoed %s",
  async (variant) => {
    const job = await simulateRead((e) => {
      if (variant !== "printed URL alone") e.documents.forEach((d) => d.role = "curriculum");
      const assessment = e.documents.find((d) => d.id === "upload-2")!;
      if (variant !== "roles alone") assessment.url = source.noticeUrl;
      const text = source.notice.split("Structure\n")[1].split("\nNotation")[0];
      assessment.locations.push({ id: "structure", page: 1, section: "Structure", text });
      for (const field of ["formats", "selection", "calculator"]) {
        e.claims.push({
          field,
          documentId: assessment.id,
          locationId: "structure",
          rule: "observed",
          quote: text.split("\n")[field === "calculator" ? 2 : 0],
        });
      }
    });
    const { review, plan, model } = await buildProfile(job);
    expect(model.mock.calls.map((c) => c[3])).toEqual(["extraction", "draft"]);
    const evidence = review.proposal!.evidence!;
    expect(evidence.documents.map((d) => [d.id, d.role, d.authority, d.url])).toEqual([
      ["upload-1", "curriculum", "owner_supplied", null],
      ["upload-2", undefined, "owner_supplied", null],
    ]);
    expect(evidence.facts).toMatchObject({
      topics: source.topics,
      formats: [],
      selection: "all_compulsory",
      calculator: "unknown",
    });
    expect(plan).toMatchObject({
      parentCount: 4,
      totalMarks: 20,
      durationMinutes: 240,
      exercises,
      profileIdentity: { outputLanguage: "fr" },
    });
  },
);

it("advertises only the metadata an upload reader may supply", async () => {
  const { model } = await buildProfile();
  const [system, payload] = model.mock.calls[0];
  const doc = (payload as any).schema.properties.evidence.properties.documents.items;
  expect(doc.properties).not.toHaveProperty("role");
  expect(doc.properties.url).toEqual({ type: "null" });
  expect(doc.properties.authority.const).toBe("owner_supplied");
  expect(system).toContain("Do not emit claims");
});

it("treats label spacing as typography without collapsing punctuation or changing numerical ratios", () => {
  expect(sourceTextIncludes("DURACIÓN\u00a0: 90 minutos", "Duración: 90 minutos")).toBe(true);
  expect(sourceTextIncludes("Durée : 4 heures", "Durée 4 heures")).toBe(false);
  expect(sourceTextIncludes("2 : 1", "2: 1")).toBe(false);
  expect(sourceTextIncludes("https ://example.edu", "https://example.edu")).toBe(false);
});

it.each(["French label spacing", "decimal page strings", "uppercase checksum"])(
  "accepts %s without an extra read and preserves the source exercise rules",
  async (variant) => {
    const job = await simulateRead((e) => {
      const assessment = e.documents[1];
      if (variant === "French label spacing") {
        const duration = e.claims.find((c) => c.field === "durationMinutes")!;
        duration.quote = "Durée: 4 heures";
        assessment.locations.find((l) => l.id === duration.locationId)!.text = "Dure\u0301e: 4\u202fheures";
      }
      if (variant === "decimal page strings") {
        for (const doc of e.documents) {
          for (const location of doc.locations) Object.assign(location, { page: String(location.page) });
        }
      }
      if (variant === "uppercase checksum") assessment.checksum = assessment.checksum.toUpperCase();
    });
    await job.select();
    const ready = await advanceSourceJob(job.owner, job.requestId, job.deps);
    const { data } = job.memory.records.get(ownerKey(job.owner, job.requestId))!;
    expect(ready.stage, data.extractionError).toBe("ready");
    expect(job.model).toHaveBeenCalledTimes(1);
    expect(data.evidence!.facts).toMatchObject({ marks: 20, durationMinutes: 240, topics: source.topics });
    expect(verifiedExercises(data.evidence!)).toEqual(exercises);
    for (const doc of data.evidence!.documents) {
      expect(doc.checksum).toBe(data.documents.find((d) => d.id === doc.id)!.checksum);
      expect(doc.locations.every((l) => Number.isInteger(l.page))).toBe(true);
    }
  },
);

it("can validate an older pending extraction locally before reserving a repair", async () => {
  const job = await simulateRead((e) => {
    e.documents.forEach((d) => d.role = "curriculum");
    e.documents[1].url = "https://example.edu/invalid";
  });
  await job.select();
  const advance = () => advanceSourceJob(job.owner, job.requestId, job.deps);
  expect((await advance()).stage).toBe("identifying");
  // Reproduce the pending checkpoint written by a reader that rejected both roles.
  const record = job.memory.records.get(ownerKey(job.owner, job.requestId))!;
  const pending = record.data.invalidExtraction as { evidence: ProfileEvidence };
  pending.evidence.documents[1].url = source.noticeUrl;
  record.data.extractionError = "Source document roles are assigned only by the reader.";
  expect((await advance()).stage).toBe("ready");
  expect(job.model).toHaveBeenCalledTimes(1);
});

it.each([
  "wrong upload",
  "URL prefix",
  "foreign URL",
  "authority",
  "checksum",
  "changed uppercase checksum",
  "wrong page",
  "partial page number",
  "fractional page",
  "changed duration",
  "changed identity",
  "missing document",
  "curriculum marks",
  "invented claim",
  "invented role",
  "extra key",
])(
  "continues to block %s after a bounded repair",
  async (issue) => {
    const job = await simulateRead((e) => {
      const [curriculum, assessment] = e.documents;
      assessment.role = "curriculum";
      assessment.url = source.noticeUrl;
      if (issue === "wrong upload") curriculum.url = source.noticeUrl;
      if (issue === "URL prefix") assessment.url = new URL(source.noticeUrl).origin;
      if (issue === "foreign URL") assessment.url = "https://example.edu/other";
      if (issue === "authority") assessment.authority = "official_registered";
      if (issue === "checksum") assessment.checksum = "0".repeat(64);
      if (issue === "changed uppercase checksum") assessment.checksum = "F".repeat(64);
      if (issue === "wrong page") Object.assign(assessment.locations[0], { page: "2" });
      if (issue === "partial page number") Object.assign(assessment.locations[0], { page: "1 page" });
      if (issue === "fractional page") Object.assign(assessment.locations[0], { page: "1.0" });
      if (issue === "changed duration") {
        const duration = e.claims.find((c) => c.field === "durationMinutes")!;
        duration.quote = "Durée: 5 heures";
        assessment.locations.find((l) => l.id === duration.locationId)!.text = duration.quote;
        e.facts.durationMinutes = 300;
      }
      if (issue === "changed identity") e.identity = { ...e.identity, component: "II. Épreuve orale de contrôle" };
      if (issue === "missing document") e.documents.shift();
      if (issue === "curriculum marks") {
        e.claims.push({ ...e.claims[0], field: "marks", documentId: curriculum.id });
      }
      if (issue === "invented claim") {
        e.claims.find((c) => c.field === "marks")!.quote = "La note est donnée sur 80 points.";
      }
      if (issue === "invented role") Object.assign(assessment, { role: "official" });
      if (issue === "extra key") Object.assign(assessment, { approved: true });
    });
    await job.select();
    const advance = () => advanceSourceJob(job.owner, job.requestId, job.deps);
    expect((await advance()).stage).toBe("identifying");
    const result = await advance();
    expect(result.stage).toBe("failed");
    expect(result.proposal).toBeUndefined();
    // Wrong pages and invented quotes cannot be repaired by replacing the passage.
    const calls = ["wrong page", "changed duration"].includes(issue) ? 1 : 2;
    expect(job.model.mock.calls.map((c) => c[3])).toEqual(Array(calls).fill("extraction"));
    if (["foreign URL", "authority", "checksum"].includes(issue)) {
      const record = job.memory.records.get(ownerKey(job.owner, job.requestId))!;
      const field = issue === "foreign URL" ? "url" : issue;
      const failures = record.data.validationIssues!;
      expect(failures).toHaveLength(2);
      for (const failure of failures) {
        expect(failure.code).toBe("source_identity");
        expect(failure.detail).toBe("Upload ownership check failed for evidence.documents[1]." + field);
      }
    }
    expect(JSON.stringify(result)).not.toContain(source.noticeUrl);
  },
);
