import { expect, it } from "vitest";
import { practiceMedia, practicePlan } from "../functions/_shared/practice-plan";
import { practiceCacheKey, takeUnusedQuiz } from "../functions/_shared/practice-cache";

const quiz = {
  question_count: 4,
  question_format: "mixed",
  mcq_count: 1,
  difficulty_mode: "mixed",
  profile_id: "p",
  subtopics: ["Energy"],
  notes: "Work",
  generation_context: { course_id: "c", resolved_at: "today" },
};
it("reconciles exact format counts and per-slot levels without changing historical rows", () => {
  expect(practicePlan(quiz)).toMatchObject({ mcq: 1, written: 3, count: 4 });
  expect(practicePlan(quiz).slots.map((s) => s.difficulty)).toEqual(["medium", "easy", "hard", "medium"]);
  expect(practicePlan({ ...quiz, question_format: "mcq_only" })).toMatchObject({ mcq: 4, written: 0 });
  expect(practicePlan({ question_count: 3, difficulty_level: "mixed" }).slots[0].difficulty).toBeUndefined();
  for (const mcq_count of [-1, 0, 1.1, 4, 5]) expect(() => practicePlan({ ...quiz, mcq_count })).toThrow();
  expect(() => practicePlan({ ...quiz, difficulty_mode: "legacy" })).toThrow();
});
it("permits standalone coordinate graphs and data tables only where relevant", () => {
  expect(practiceMedia(["Coordinate geometry"])).toEqual({ include_graphs: true, include_tables: false });
  expect(practiceMedia(["History"], "analyse the data")).toEqual({
    include_graphs: false,
    include_tables: true,
  });
  expect(practiceMedia(["History"])).toEqual({ include_graphs: false, include_tables: false });
});
it("isolates cache identity by learner, curriculum, settings, revision and resource inputs", async () => {
  const base = {
    subject: "Science",
    examBoard: "Exam",
    educationalLevel: "GCSE",
    topics: quiz.subtopics,
    difficulty: "mixed",
    questionFormat: "mixed",
    questionCount: 4,
  };
  const key = (change = {}, owner = "owner", rev = "r1") =>
    practiceCacheKey(base, owner, { ...quiz, ...change }, "uk", rev);
  const original = await key();
  expect(original).toBeTruthy();
  expect(await key({ generation_context: { course_id: "c", resolved_at: "yesterday" } })).toBe(original);
  const keys = await Promise.all([
    key({}, "other"),
    key({}, "owner", "r2"),
    ...[
      { notes: "other" },
      { mcq_count: 2 },
      { difficulty_mode: "increasing" },
      { profile_id: "other" },
      { resource_pack_id: "pack" },
      { include_graphs: true },
      { generation_context: { course_id: "different" } },
    ].map((change) => key(change)),
  ]);
  expect(new Set([original, ...keys]).size).toBe(keys.length + 1);
});
it("cannot reuse a deleted, archived, attempted, resumed or foreign quiz", async () => {
  const original = {
    id: "old",
    user_id: "owner",
    profile_id: "p",
    status: "ready",
    extraction_status: "completed",
    practice_questions: [{ id: "q", question_number: "1" }],
    practice_question_answers: [],
    practice_set_progress: [],
  };
  for (
    const data of [
      null,
      { ...original, status: "archived" },
      { ...original, user_id: "other" },
      { ...original, practice_question_answers: [{}] },
      { ...original, practice_set_progress: [{}] },
      original,
    ]
  ) {
    const db = {
      from: (name: string) => ({
        select() {
          return this;
        },
        eq() {
          return this;
        },
        gt() {
          return this;
        },
        delete() {
          return this;
        },
        maybeSingle: async () => ({
          data: name === "practice_question_sets" ? data : { id: "entry", questions: { source: "old" } },
        }),
      }),
    };
    expect(await takeUnusedQuiz(db, "key", "owner", "new", "p")).toEqual(
      data === original ? [{ question_number: "1", set_id: "new", profile_id: "p" }] : undefined,
    );
  }
});
