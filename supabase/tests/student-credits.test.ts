// @vitest-environment node
import { expect, it, vi } from "vitest";
import { StudentCredits, creditKey } from "../functions/_shared/student-credits";
import { runMarker } from "./marking-runtime-fixture";

const row = { marks: 3, question_text: "Explain the difference.", correct_answer: "Reason", answer: "My reason" };
const ledger = (calls: {name: string; args: any}[]) => calls.filter(c => c.name === "examly_credit_action").map(c => c.args);

it("reserves once per paper even with multiple provider responses and commits after grades", async () => {
  const { calls, response, requests } = await runMarker("submit-exam", {
    rows: [row, row], grade: () => ({score: 2, feedback: "Good.", isCorrect: false}),
  });
  expect(response.status).toBe(200);
  expect(requests).toHaveLength(2);
  const events = ledger(calls);
  expect(events.map(e => e.p_status)).toEqual(["reserved", "charged"]);
  expect(events[0]).toMatchObject({ p_action: "exam_marking", p_attempt: "synthetic-token" });
  expect(calls.findIndex(c => c.name === "finish_exam_responses")).toBeLessThan(calls.findIndex(c => c.args.p_status === "charged"));
});

it.each(["submit-exam","grade-practice-question"] as const)("refunds %s if paid grading fails before commit", async entry => {
  const { response, calls, grades } = await runMarker(entry, {rows:[row],grade: () => new Response("offline failure",{status:503})});
  expect(response.ok).toBe(false);
  expect(grades).toHaveLength(0);
  const events = ledger(calls);
  expect(events.map(e => e.p_status)).toEqual(["reserved", "refunded"]);
  expect(events[0].p_key).toBe(events[1].p_key);
});

it("charges a successful AI practice grade once", async () => {
  const { calls, response } = await runMarker("grade-practice-question", {
    rows:[row], grade: () => ({score: 1, feedback: "Try again.", is_correct: false}),
  });
  expect(response.ok).toBe(true);
  expect(ledger(calls).map(e => e.p_status)).toEqual(["reserved","charged"]);
});

it("does not reserve for blank, deterministic or previously graded exams", async () => {
  for (const scenario of [
    {rows: [{...row, answer:""}]}, {rows:[row],graded:true},
    {rows:[{...row, question_type:"mcq", marks:1, options:["A","B"], correct_answer:"A",answer:"A"}]},
  ]) {
    const { calls, requests, response } = await runMarker("submit-exam", scenario);
    expect(response.ok).toBe(true);
    expect(requests).toHaveLength(0);
    expect(ledger(calls)).toEqual([]);
  }
});

it("reuses fingerprints and RPC IDs after a lost acknowledgement without storing message text", async () => {
  const key = await creditKey("tutor","private message");
  expect(key).toBe(await creditKey("tutor","private message"));
  expect(key).not.toContain("private");
  const rpc = vi.fn().mockRejectedValueOnce(new Error("network")).mockResolvedValue({error:null});
  const attempt = new StudentCredits({rpc}, "user", "tutoring", key);
  await Promise.all([attempt.reserve(), attempt.reserve()]);
  await attempt.finish(true);
  await attempt.finish(false);
  expect(rpc.mock.calls[0]).toEqual(rpc.mock.calls[1]);
  expect(rpc.mock.calls.map(c => c[1].p_status)).toEqual(["reserved","reserved","charged"]);
});
