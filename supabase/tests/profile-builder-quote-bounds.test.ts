// @vitest-environment node
import { expect, it, vi } from "vitest";
import { advanceSourceJob, prepareSourceJob, type SourceJobDeps } from "../functions/_shared/profile-builder-jobs";
import { validateEvidence } from "../functions/_shared/profile-evidence";
import { foldSourceText } from "../functions/_shared/source-text-match";
import { ownerEvidence, syllabus, universityIdentity } from "./profile-builder-fixtures";
import { memoryJobStore, ownerKey } from "./profile-builder-jobs-fixtures";

const ownerId = "96000000-0000-4000-8000-000000000009";
const context = Array.from({ length: 15 }, (_, index) => `Context item ${index + 1} introduces background and planning for this assessment.`);
const topicQuote = [...context.slice(10), "Cells and Enzymes"].join("\n");
const identityQuote = [...context.slice(11), "BIO101 Final."].join("\n");
const source = [context.slice(0, 10).join("\n"), topicQuote, identityQuote, syllabus].join("\n");

async function readBrief({ quote = topicQuote, discoverCourse = false, identityCitation = identityQuote, formatClause = "" } = {}) {
  const evidenceText = formatClause ? `${source}\n${formatClause}` : source;
  const memory = memoryJobStore();
  const requestId = crypto.randomUUID();
  const model = vi.fn<SourceJobDeps["model"]>(async (_system, payload) => {
    const { identity, documents: [document] } = payload as {
      identity: typeof universityIdentity;
      documents: Array<{ id: string; checksum: string }>;
    };
    const evidence = await ownerEvidence();
    evidence.identity = { ...identity, ...(discoverCourse ? { course: "BIO101" } : {}) };
    evidence.documents[0] = {
      ...evidence.documents[0], id: document.id, checksum: document.checksum,
      locations: [{ id: "brief", page: 1, section: "Assessment brief", text: evidenceText }],
    };
    if (formatClause) evidence.facts.formats = ["long_form"];
    evidence.claims = evidence.claims.map(claim => ({
      ...claim, documentId: document.id,
      quote: claim.field === "topics" ? quote : claim.field === "formats" && formatClause ? formatClause : claim.quote,
    }));
    const identityClaims = discoverCourse
      ? [{ field: "course", documentId: document.id, locationId: "brief", quote: identityCitation }]
      : [];
    return { value: { evidence, identityClaims }, promptTokens: 1, completionTokens: 1 };
  });
  const deps: SourceJobDeps = { store: memory.store, model };
  await prepareSourceJob(ownerId, {
    action: "prepare_source", requestId, mode: "full_mock",
    identity: { ...universityIdentity, ...(discoverCourse ? { course: "Not verified" } : {}) },
    uploads: [{ contentType: "text/plain", base64: Buffer.from(evidenceText).toString("base64") }],
  }, deps);
  const job = await advanceSourceJob(ownerId, requestId, deps);
  return { job, evidence: memory.records.get(ownerKey(ownerId, requestId))!.data.evidence, model };
}

it("preserves an oversized literal claim across bounded locations without another model call", async () => {
  expect(topicQuote.length).toBeGreaterThan(200);
  expect(source.length).toBeGreaterThan(1000);
  const { job, evidence, model } = await readBrief();
  expect(job.stage).toBe("ready");
  const stored = validateEvidence(evidence);
  const claims = stored.claims.filter(claim => claim.field === "topics");
  expect(claims).toHaveLength(3);
  expect(new Set(claims.map(claim => claim.locationId)).size).toBe(2);
  expect(foldSourceText(claims.map(claim => claim.quote).join(" "))).toBe(foldSourceText(topicQuote));
  expect(stored.facts.topics).toEqual(["Cells", "Enzymes"]);
  expect(model).toHaveBeenCalledOnce();
});

it("rejects an invented suffix in a long quote even when the copied prefix resolves", async () => {
  const { job, evidence, model } = await readBrief({ quote: `${topicQuote} and a separately assessed topic` });
  expect(job.validationIssues).toEqual([expect.objectContaining({ code: "unmatched_quote" })]);
  expect(evidence).toBeNull();
  expect(model).toHaveBeenCalledOnce();
});

it("checks the full oversized identity citation before using its course code", async () => {
  expect(identityQuote.length).toBeGreaterThan(200);
  const { job, evidence, model } = await readBrief({ discoverCourse: true });
  expect(job).toMatchObject({ stage: "ready", identity: { course: "BIO101" } });
  expect(validateEvidence(evidence).identity.course).toBe("BIO101");
  expect(model).toHaveBeenCalledOnce();

  const invalid = await readBrief({ discoverCourse: true, identityCitation: `${identityQuote} Invented course wording.` });
  expect(invalid.evidence).toBeNull();
  expect(invalid.job.identity.course).toBe("Not verified");
});

it.each([true, false])("respects the original response-format instruction before splitting (%s)", async permitted => {
  const formatClause = `This paper ${permitted ? "assesses" : "does not assess"} ${"contextual material and referenced concepts, ".repeat(24)} or essay questions.`;
  expect(formatClause.length).toBeGreaterThan(1000);
  const { job, evidence } = await readBrief({ formatClause });
  if (permitted) {
    expect(job.stage).toBe("ready");
    expect(validateEvidence(evidence).facts.formats).toEqual(["long_form"]);
  } else {
    expect(job.stage).not.toBe("ready");
    expect(evidence).toBeNull();
  }
});
