// @vitest-environment node
import { beforeAll, expect, it } from "vitest";
import { eligibleProfile, launchPapers } from "../functions/_shared/launch-assessments";
import { capabilities, launchAccess } from "../functions/_shared/launch-policy";
import { allowedExam, allowedQuiz, canCreateRevision, permittedContext } from "../functions/_shared/launch-checks";
import { resolveSavedTemplate, snapshotTemplate } from "../functions/_shared/profile-template-context";
import { templateFromPreset } from "../functions/_shared/profile-builder-service";
import { resolveRegisteredSource } from "../functions/_shared/profile-source-registry";
import { evidenceFingerprint } from "../functions/_shared/profile-evidence";
import { buildHandlerFixture, handlerRuntime } from "./profile-builder-handler-runtime";
import { buildLiteraryTextInstructions, repeatsSource } from "../functions/_shared/copyright-rules";
import { writeFileSync } from "node:fs";
beforeAll(buildHandlerFixture);
it("grants individual QA capabilities only from Auth app metadata", () => {
  expect(launchAccess({ user_metadata: { examly_qa: capabilities }, role: "teacher" } as any)).toEqual(
    launchAccess(),
  );
  for (const flag of capabilities) {
    expect(Object.keys(launchAccess()).filter((k) => launchAccess({ app_metadata: { examly_qa: [flag] } })[k]))
      .toEqual([flag]);
  }
});
it("fails closed for missing or staff roles before new work, unless explicitly authorised", async () => {
  for (
    const roles of [[], [{ role: "teacher" }], [{ role: "student" }, {
      role: "tutor",
      metadata: { is_primary: true },
    }]]
  ) {
    const query: any = { select: () => query, eq: () => query, then: (resolve: any) => resolve({ data: roles }) };
    const db = { from: () => query };
    expect(await canCreateRevision(db, "owner", launchAccess())).toBe(false);
    expect(await canCreateRevision(db, "owner", { ...launchAccess(), classes: true })).toBe(true);
  }
});
it("rejects documents, restored jobs, forged identities and unsupported proposals before billing", async () => {
  const r = handlerRuntime([], "student", undefined, []);
  const paper = launchPapers[0];
  const request = {
    action: "propose",
    identity: paper.identity,
    mode: "full_mock",
    requestId: crypto.randomUUID(),
    presetId: paper.id,
  };
  for (
    const patch of [
      { action: "advance_source" },
      { upload: {} },
      { unverified: true },
      { identity: { ...paper.identity, country: "FR" } },
      { mode: "custom" },
      { sourceUrl: "https://example.org" },
      { action: "duplicate" },
    ]
  ) {
    expect((await r.call({ ...request, ...patch })).status).toBe(403);
  }
  expect(r.quotas).toBe(0);
  expect(r.provider).toEqual([]);
});
it("reopens only reviewed GCSE tiers and A-level layouts with exact server provenance", async () => {
  const r = handlerRuntime([], "student", undefined, []);
  expect(launchPapers.filter((p) => p.kind === "preset")).toHaveLength(24);
  expect(launchPapers.filter((p) => p.kind === "facts")).toHaveLength(8);
  expect(launchPapers.some((p) => p.identity.qualification === "A-level")).toBe(true);
  let optional = false;
  for (const p of launchPapers) {
    expect(p.identity.country).toBe("GB");
    if (p.kind === "facts") {
      const evidence = resolveRegisteredSource(p.id);
      expect(evidence.identity).toEqual(p.identity);
      const c = {
        template: { identity: p.identity, mode: "full_mock" },
        resolved_by: "server",
        origin: "source_backed_ai",
        evidence,
        evidenceVersion: await evidenceFingerprint(evidence),
      };
      expect(permittedContext(c)).toBe(true);
      expect(permittedContext({ ...c, evidence: { ...evidence, documents: [] } })).toBe(false);
      continue;
    }
    const requestId = crypto.randomUUID();
    const proposed = await r.call({
      action: "propose",
      mode: "full_mock",
      identity: p.identity,
      presetId: p.id,
      requestId,
    });
    expect(proposed.status, p.id + JSON.stringify(proposed.body.error)).toBe(200);
    const template = templateFromPreset(p.id).template;
    const body = {
      action: "save",
      profileName: "Revision",
      proposalId: requestId,
      template,
      subjectName: p.identity.subject,
    };
    expect((await r.call({ ...body, template: { ...template, marks: template.marks + 1 } })).status).toBe(403);
    const saved = await r.call(body);
    expect(saved.status, p.id + JSON.stringify(saved.body.error)).toBe(200);
    const row = r.profiles.get(saved.body.profile.id);
    expect(eligibleProfile(row)).toBe(true);
    expect(eligibleProfile({
      ...row,
      profile_template: { ...row.profile_template, profileSettingsCanonical: "changed" },
    })).toBe(false);
    const snapshot = snapshotTemplate(row)!;
    const plan = resolveSavedTemplate(row, true)!.plan;
    optional ||= !!plan.choiceSections?.length || plan.parts.some((p) => p.resource === "essay_choice");
    const query: any = { select: () => query, eq: () => query, maybeSingle: () => ({ data: row }) };
    expect(
      await allowedQuiz(
        { from: () => query },
        "student",
        { profile_id: row.id, subject_id: p.identity.subject },
        launchAccess(),
      ),
      p.id,
    ).toBe(true);
    const exam = {
      profile_id: row.id,
      subject_id: p.identity.subject,
      generation_context: {
        profile_id: row.id,
        subject_name: p.identity.subject,
        resolved_by: "server",
        profile_template: snapshot,
      },
    };
    expect(allowedExam(exam, launchAccess())).toBe(true);
    for (
      const patch of [{ profile_id: null }, { file_url: "old" }, { resource_pack_id: "old" }, {
        exam_format: [{ use_original_structure: true }],
      }]
    ) expect(allowedExam({ ...exam, ...patch }, launchAccess())).toBe(false);
    if (process.env.EXAMLY_FIXTURE_OUT && p.identity.tier === "higher") {
      writeFileSync(process.env.EXAMLY_FIXTURE_OUT, JSON.stringify({ ...row, subject_name: p.identity.subject }));
    }
  }
  expect(optional).toBe(true);
  expect(r.provider).toEqual([]);
});
it("keeps boardless language practice separate and blocks stale quiz references", async () => {
  const row = { subject_id: "French", educational_tier: "level2_gcse", resource_mode: "none" };
  expect(await allowedQuiz(null, "owner", row, launchAccess())).toBe(true);
  for (
    const patch of [
      { exam_board: "AQA" },
      { example_questions_file_url: "old" },
      { resource_mode: "uploaded" },
      { educational_tier: "university" },
      { subject_id: "My course" },
      { generation_context: { resolved_by: "server", country: "ES" } },
    ]
  ) {
    expect(await allowedQuiz(null, "owner", { ...row, ...patch }, launchAccess())).toBe(false);
  }
});
it("does not grant excerpt rights by title and detects prose copied from notes", () => {
  for (const title of ["An Inspector Calls", "Macbeth"]) {
    expect(buildLiteraryTextInstructions(title)).toContain("Never reproduce");
  }
  const passage = "At the turning of the tide the captain heard the wind sing above the hollow hills";
  expect(repeatsSource(passage.toUpperCase() + "! Explain.", passage)).toBe(true);
  expect(repeatsSource("Explain how the tide turns.", passage)).toBe(false);
});
