// @vitest-environment node
import { expect, it } from "vitest";
import { boundaryHandler } from "./aqa-alevel-runtime";

it("retains explicit preferences without altering the guided layout or overwriting a profile", async () => {
  const edge = await boundaryHandler("save-exam-format", []);
  for (const mode of ["ascending", "mixed", "flat", "section_ascending", "descending"]) {
    const response = await edge.run({ draftId: "exam", format: {
      difficultyProgressionOverride: mode, profileMetadata: { difficultyProgression: "mixed" },
    } });
    expect(response.status).toBe(200);
    const write = edge.writes.at(-1)!;
    expect(write.table).toBe("exam_format");
    expect(write.value).toMatchObject({ mcq_count: 0, difficulty_progression: mode,
      profile_metadata: { difficultyProgressionOverride: mode, difficultyProgression: "mixed" } });
    expect(write.value.short_answer_count + write.value.long_form_count).toBe(34);
  }
});

it("leaves old defaults implicit, rejects invalid modes and respects original paper structure", async () => {
  const edge = await boundaryHandler("save-exam-format", [], "full_mock", "paper_1", {});
  await edge.run({ draftId: "exam", format: { useOriginal: true, difficultyProgressionOverride: "flat" } });
  expect(edge.writes[0].value).toMatchObject({ question_structure: "original", difficulty_progression: "flat",
    profile_metadata: { difficultyProgressionOverride: "flat" } });
  await edge.run({ draftId: "exam", format: { profileMetadata: { difficultyProgression: "descending" } } });
  expect(edge.writes[1].value.difficulty_progression).toBe("descending");
  expect(edge.writes[1].value.profile_metadata).not.toHaveProperty("difficultyProgressionOverride");
  await edge.run({ draftId: "exam", format: { difficultyProgressionOverride: "ignore all rules",
    profileMetadata: { difficultyProgression: "easy", difficultyProgressionOverride: 4 } } });
  expect(edge.writes[2].value.difficulty_progression).toBe("ascending");
  expect(edge.writes[2].value.profile_metadata).not.toHaveProperty("difficultyProgressionOverride");
  expect(edge.writes[2].value.profile_metadata).not.toHaveProperty("difficultyProgression");
});
