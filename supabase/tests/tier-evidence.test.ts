// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import fixture from "./fixtures/gcse/edexcel-maths-1ma1.json";
import retained from "./fixtures/gcse/edexcel-maths-1h-reader-reply.json";
import { advanceSourceJob, answerSourceJob, prepareSourceJob, type SourceJobDeps } from "../functions/_shared/profile-builder-jobs";
import { applySelectedTierEvidence, entryCodeTier, resolveSelectedTier, SelectedTierConflict, tierPassages } from "../functions/_shared/profile-tier-evidence";
import { assessmentTierPrompt } from "../functions/_shared/profile-context";
import { memoryJobStore, ownerKey } from "./profile-builder-jobs-fixtures";

// Excerpts by default; the whole public document when EDEXCEL_GCSE_PAGES points at its extracted pages.
const pages: string[] = process.env.EDEXCEL_GCSE_PAGES
  ? JSON.parse(readFileSync(process.env.EDEXCEL_GCSE_PAGES, "utf8"))
  : Array.from({ length: fixture.pageCount }, (_, i) => (fixture.pages as Record<string, string>)[String(i + 1)] ?? "");

type Tier = "foundation" | "higher";
const identityFor = (tier: Tier) => ({ country: "GB", educationSystem: "UK", stage: "Secondary", qualification: "GCSE", subject: "Maths GCSE",
  organisation: "Pearson Edexcel", course: "GCSE Maths GCSE", component: "Not verified", specificationVersion: "Not verified",
  sourceLanguage: "en", outputLanguage: "en", tier });

/** The reader's real reply to the failed build, re-addressed to the pages it is given now. */
function retainedReply(payload: any, change: (evidence: any) => void) {
  const reply = structuredClone(retained.reply) as any, evidence = reply.evidence;
  const rename = (id: string) => id.replace(retained.chunkId, payload.chunkId);
  evidence.identity = { ...payload.identity };
  for (const document of evidence.documents) {
    document.checksum = payload.documents[0].checksum;
    for (const location of document.locations) location.id = rename(location.id);
  }
  for (const claim of [...evidence.claims, ...reply.identityClaims]) claim.locationId = rename(claim.locationId);
  // The retained reply cited both printed codes for the paper it was reading.
  reply.identityClaims = reply.identityClaims.filter((claim: any) => claim.field !== "tier");
  change(evidence);
  return { value: reply, promptTokens: 1, completionTokens: 1 };
}

async function read(tier: Tier, component: string, change: (evidence: any) => void) {
  const owner = "95100000-0000-4000-8000-000000000011", requestId = crypto.randomUUID(), memory = memoryJobStore();
  const model = vi.fn(async (_system: string, payload: any) => retainedReply(payload, change));
  const deps: SourceJobDeps = { model: model as any, store: memory.store, parsePdf: async () => pages };
  const uploads = [{ contentType: "application/pdf" as const, base64: Buffer.from("%PDF-1.7 spec").toString("base64") }];
  const prepared = await prepareSourceJob(owner, { action: "prepare_source", requestId, identity: identityFor(tier), mode: "full_mock",
    specificationVersionIntent: "source", uploads, reviewAssessment: true } as any, deps);
  await answerSourceJob(owner, requestId, { revision: prepared.revision!, answers: { assessment: component } } as any, deps);
  const view = await advanceSourceJob(owner, requestId, deps);
  return { view, model, data: memory.records.get(ownerKey(owner, requestId))!.data };
}
const tierIssue = (view: any) => JSON.stringify([view.needs, view.validationIssues]);

describe("Higher Paper 1 (1MA1/1H): the failed live read, replayed offline", () => {
  it("attempt 1: an added 'tier not applicable' marker is dropped and the tier is read from page 33", async () => {
    const { view, model, data } = await read("higher", "1MA1/1H", evidence => { evidence.identity.tierApplicability = "not_applicable"; });
    expect(model).toHaveBeenCalledTimes(1);
    expect(tierIssue(view)).not.toMatch(/tier/i);
    expect(data.evidence!.identity).toMatchObject({ tier: "higher", component: "1MA1/1H" });
    expect(data.evidence!.identity).not.toHaveProperty("tierApplicability");
    expect(data.evidence!.facts).toMatchObject({ tier: "higher", marks: 80, durationMinutes: 90, calculator: "not_allowed" });
    const claim = data.evidence!.claims.filter(c => c.field === "tier");
    expect(claim).toHaveLength(1);
    const location = data.evidence!.documents[0].locations.find(l => l.id === claim[0].locationId)!;
    expect(location.page).toBe(33);
    expect(claim[0].quote).toMatch(/Higher tier/);
    expect(pages[32]).toContain(claim[0].quote);
  });

  it("attempt 2: a tier repeated without a tier reference is confirmed from the source instead of rejected", async () => {
    const { view, model, data } = await read("higher", "1MA1/1H", () => {});
    expect(model).toHaveBeenCalledTimes(1);
    expect(tierIssue(view)).not.toMatch(/tier/i);
    expect(data.evidence!.facts.tier).toBe("higher");
  });

  it("Foundation Paper 1 (1MA1/1F) resolves to Foundation even when the reader answers Higher", async () => {
    const { view, data } = await read("foundation", "1MA1/1F", () => {});
    expect(tierIssue(view)).not.toMatch(/tier/i);
    expect(data.evidence!.identity.tier).toBe("foundation");
    expect(data.evidence!.facts).toMatchObject({ tier: "foundation", marks: 80, durationMinutes: 90 });
    expect(data.evidence!.claims.find(c => c.field === "tier")!.quote).toMatch(/Foundation/);
    // Nothing is taken from the Higher tier content section (PDF pages 24 to 32).
    const cited = [...data.evidence!.documents.flatMap(d => d.locations), ...(data.evidence!.topicDetails ?? []).flatMap(d => d.sources)];
    expect(cited.filter(source => source.page >= 24 && source.page <= 32)).toEqual([]);
    expect(JSON.stringify(data.evidence)).not.toMatch(/Higher tier knowledge/);
    expect(assessmentTierPrompt({ assessmentTier: "foundation", courseId: null } as any)).toMatch(/do not use Higher-tier-only material/);
  });

  it("a Foundation entry code with Higher selected is a conflict found before any reading call", async () => {
    const { view, model, data } = await read("higher", "1MA1/1F", () => {});
    expect(model).not.toHaveBeenCalled();
    expect(view.needs.join(" ")).toMatch(/Foundation tier entry, but Higher tier is selected/);
    expect(data.evidence ?? null).toBeNull();
  });
});

describe("tiers are resolved from literal source text for any board", () => {
  const page = (text: string, n = 1, documentId = "d") => ({ documentId, page: n, text });
  const both = "This qualification is tiered.\nFoundation tier: grades 1 to 5\nHigher tier: grades 4 to 9";

  it("names the tiers a document covers", () => {
    expect(tierPassages([page("Two tiers are available: Foundation and Higher (content is defined for each tier).")])[0].tiers.sort()).toEqual(["foundation", "higher"]);
    expect(tierPassages([page("1 hour 45 minutes (both Foundation and Higher tier papers)")])[0].tiers.sort()).toEqual(["foundation", "higher"]);
    expect(tierPassages([page("Higher education providers value this course.\nFoundation year entry is possible.")])).toEqual([]);
    expect(tierPassages([page("This paper is not available at Higher tier.")])).toEqual([]);
  });

  it.each([
    ["AQA-style science", "Paper 1 is offered at Foundation and Higher Tier.\n8461/1F and 8461/1H\n1 hour 45 minutes\n100 marks", "8461/1H", "higher"],
    ["AQA-style science", "Paper 1 is offered at Foundation and Higher Tier.\n8461/1F and 8461/1H\n1 hour 45 minutes\n100 marks", "8461/1F", "foundation"],
    ["language with tiered papers", "Paper 3: Reading\nFoundation tier 45 minutes; Higher tier 1 hour\n8658/RF or 8658/RH", "8658/RH", "higher"],
  ] as const)("%s: %s → %s", (_name, text, component, tier) => {
    const result = resolveSelectedTier([page(text, 7)], { selected: tier, component, paperPages: [{ documentId: "d", page: 7 }] });
    expect(result.status).toBe("supported");
  });

  it("numeric paper codes rely on the paper's own page: a Higher-only paper rejects Foundation", () => {
    const text = [page(both, 2), page("Paper 4 (Higher tier)\nJ560/04\n1 hour 30 minutes\n100 marks", 9)];
    const paperPages = [{ documentId: "d", page: 9 }];
    expect(resolveSelectedTier(text, { selected: "higher", component: "J560/04", paperPages }).status).toBe("supported");
    const wrong = resolveSelectedTier(text, { selected: "foundation", component: "J560/04", paperPages });
    expect(wrong.status).toBe("conflict");
  });

  it("an entry code decides only beside its printed sibling", () => {
    expect(entryCodeTier("1MA1/1H", ["1MA1/1F"])).toBe("higher");
    expect(entryCodeTier("8300/2F", ["8300/2H"])).toBe("foundation");
    expect(entryCodeTier("9PH0/01", ["9PH0/02"])).toBeNull();
    expect(entryCodeTier("H432/01", ["H432/02"])).toBeNull();
    expect(entryCodeTier("WCH11", [])).toBeNull();
    expect(entryCodeTier("1MA1/1H", ["1MA1/2F"])).toBeNull();
  });

  const evidence = (tier: Tier | null) => ({
    identity: { tier } as any, facts: { tier } as any, claims: [] as any[],
    documents: [{ id: "d", state: "active", locations: [] as any[] }] as any[],
  });

  it("a source naming only the other tier leaves the selected tier unknown, never confirmed", () => {
    const e = evidence("higher");
    const result = applySelectedTierEvidence(e, [page("Foundation tier\n1 hour 30 minutes\n80 marks")], { selected: "higher", component: "Paper 1" });
    expect(result.status).toBe("absent");
    expect(e.facts.tier).toBeNull();
    expect(e.claims).toEqual([]);
  });

  it("a paper described for the other tier only is a conflict", () => {
    expect(() => applySelectedTierEvidence(evidence("higher"), [page(both, 1), page("Paper 1F\nFoundation tier\n80 marks", 5)],
      { selected: "higher", component: "Paper 1F", paperPages: [{ documentId: "d", page: 5 }] })).toThrow(SelectedTierConflict);
  });

  it("an untiered qualification gains no tier and a superseded or curriculum-only source cannot supply one", () => {
    const aLevel = evidence(null);
    const text = [page("A-level Physics\nPaper 1\n2 hours\n85 marks\nHigher education and progression")];
    expect(resolveSelectedTier(text, { selected: "higher" }).status).toBe("absent");
    expect(aLevel.claims).toEqual([]);
    for (const change of [{ state: "superseded" }, { role: "curriculum" }]) {
      const e = evidence("higher"); Object.assign(e.documents[0], change);
      expect(applySelectedTierEvidence(e, [page(both)], { selected: "higher" }).status).toBe("absent");
      expect(e.facts.tier).toBeNull();
    }
  });

  it("writes one literal reference and replaces the reader's pick of another tier", () => {
    const e = evidence("foundation");
    e.documents[0].locations.push({ id: "l1", page: 1, section: "Tiers", text: "Foundation tier: grades 1 to 5" });
    e.claims.push({ field: "tier", documentId: "d", locationId: "l1", quote: "Foundation tier", rule: "mandatory" });
    applySelectedTierEvidence(e, [page(both)], { selected: "higher" });
    expect(e.facts.tier).toBe("higher");
    expect(e.claims).toEqual([{ field: "tier", documentId: "d", locationId: "source-tier-reference", quote: "Higher tier: grades 4 to 9", rule: "mandatory" }]);
    expect(both).toContain(e.documents[0].locations.at(-1).text);
  });
});

describe("the single-upload path follows the same rule", () => {
  it("confirms the selected tier from a source that covers both tiers, whatever the reader adds", async () => {
    const { proposeProfile, builderRequestSchema } = await import("../functions/_shared/profile-builder-service");
    const { checksum } = await import("../functions/_shared/profile-template");
    const { ownerEvidence, templateFixture, syllabus } = await import("./profile-builder-fixtures");
    const text = syllabus.replace("This assessment is untiered.", "Two tiers are available: Foundation and Higher.");
    const identity = { ...templateFixture().identity, tier: "higher" as const };
    const evidence = await ownerEvidence() as any;
    evidence.identity = { ...identity, tier: "foundation", tierApplicability: "not_applicable" };
    evidence.documents[0].checksum = await checksum(text);
    evidence.documents[0].locations[0].text = text;
    evidence.facts.tier = "higher";
    evidence.claims = evidence.claims.filter((claim: any) => claim.field !== "tier");
    const template = templateFixture(); template.identity = identity;
    const replies: unknown[] = [evidence, template], requests = new Map<string, any>();
    const deps: any = {
      claim: async (owner: string, key: string, hash: string) => requests.has(owner + key) ? requests.get(owner + key) : (requests.set(owner + key, { state: "claimed", hash }), { state: "claimed" }),
      reserve: async () => {}, beginCall: async () => {}, usage: async () => {}, finish: async () => {},
      model: async () => ({ value: replies.shift(), promptTokens: 1, completionTokens: 1 }),
    };
    const result = await proposeProfile("owner", builderRequestSchema.parse({ action: "propose", requestId: crypto.randomUUID(), identity,
      mode: "short_practice", unverified: false, upload: { contentType: "text/plain", base64: Buffer.from(text).toString("base64") } }), deps);
    expect(result.evidence!.identity.tier).toBe("higher");
    expect(result.evidence!.identity).not.toHaveProperty("tierApplicability");
    expect(result.evidence!.facts.tier).toBe("higher");
    const quotes = result.evidence!.claims.filter(claim => claim.field === "tier").map(claim => claim.quote);
    expect(quotes).toHaveLength(1);
    expect(quotes[0]).toMatch(/tiers are available: Foundation and Higher/);
    expect(text).toContain(quotes[0]);
  });
});
