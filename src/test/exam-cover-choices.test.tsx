import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ExamPaperCover } from "@/components/wizard/ExamPaperCover";
import { ExamPaperCoverStatic } from "@/components/exam/ExamPaperCoverStatic";
import { coverChoices } from "@/lib/exam-cover-choices";
import { resolveProfileContext } from "@/lib/profile-context";
import { templateFixture } from "../../supabase/tests/profile-builder-fixtures";
import { prepareProfileSave } from "../../supabase/functions/_shared/profile-builder-service";

afterEach(cleanup);

function profileSnapshot(subject: "Geography" | "History") {
  const template = templateFixture();
  template.mode = "custom";
  template.identity.subject = subject;
  const seed = template.sections[0].groups[0].parts[0];
  const group = (id: string, marks: number[]) => ({
    id, parts: marks.map((value, i) => ({ ...seed, id: id + "-" + i, marks: value })),
  });
  const geography = subject === "Geography";
  template.marks = geography ? 120 : 80;
  template.sections = [
    { id: "compulsory", title: "Section A", groups: [group("first", geography ? [4, 6, 6, 20] : [30])] },
    { id: "middle", title: "Section B", answerCount: geography ? 1 : 2,
      groups: ["rivers", "coasts", "ice"].map(id => group(id, geography ? [16, 20] : [25])) },
  ];
  if (geography) template.sections.push({ id: "last", title: "Section C", answerCount: 1,
    groups: [group("hazards", [8, 20, 20]), group("ecosystems", [8, 20, 20])] });
  const saved = prepareProfileSave({ proposalVersion: 1, promptVersion: 1, template, origin: "model_knowledge_ai",
    evidence: null, evidenceVersion: null, presetId: null, profileSettings: null }, template);
  const ctx = resolveProfileContext({ subjectName: subject, profile: { id: "selected", ...saved.settings, profile_template: saved.context } });
  expect(ctx.configurationError).toBeNull();
  return ctx.profileTemplate!;
}

const props = {
  examName: "Practice", subjectId: "Geography", subjectColor: "#246746", boardLabel: "AQA", levelLabel: "A-level",
  totalQuestions: 16, timerEnabled: true, durationMinutes: 150, topics: [], useOriginalStructure: false, includeMCQ: false, notes: "",
};

it.each([ExamPaperCover, ExamPaperCoverStatic])("uses parent choices and achievable marks on %s", Cover => {
  const selected = profileSnapshot("Geography");
  const snapshot = Cover === ExamPaperCover ? selected : JSON.parse(JSON.stringify(selected));
  const view = render(<Cover {...props} choices={coverChoices(snapshot)} />);
  expect(screen.getByText("3 of 6")).toBeInTheDocument();
  expect(screen.getByText("120")).toBeInTheDocument();
  expect(screen.getByText("150 min")).toBeInTheDocument();
  expect(screen.getByText("Section A").closest("li")).toHaveTextContent("Answer Question 1 (36 marks)");
  expect(screen.getByText("Section B").closest("li")).toHaveTextContent("Answer one question from Q2–Q4 (36 marks)");
  expect(screen.getByText("Section C").closest("li")).toHaveTextContent("Answer one question from Q5–Q6 (48 marks)");
  expect(view.container).not.toHaveTextContent(/Answer all questions|16 questions|240 marks/);

  view.rerender(<Cover {...props} choices={coverChoices(profileSnapshot("History"))} />);
  expect(screen.getByText("3 of 4")).toBeInTheDocument();
  expect(screen.getByText("80")).toBeInTheDocument();
  expect(screen.getByText("Section B").closest("li")).toHaveTextContent("Answer two questions from Q2–Q4 (50 marks)");
  expect(screen.queryByText("Section C")).not.toBeInTheDocument();

  view.rerender(<Cover {...props} choices={coverChoices(null)} />);
  expect(screen.getByText("16")).toBeInTheDocument();
  expect(screen.getByText("Answer all questions in the spaces provided.")).toBeInTheDocument();
  expect(screen.queryByText("Section B")).not.toBeInTheDocument();
});

it("does not show invalid choices or advise answering every alternative on a mismatched snapshot", () => {
  const snapshot = profileSnapshot("Geography");
  snapshot.plan!.choiceSections![0].answerCount = 2;
  const view = render(<ExamPaperCoverStatic {...props} choices={coverChoices(snapshot)} />);
  expect(view.container).toHaveTextContent("Check the question choices in the paper");
  expect(view.container).not.toHaveTextContent(/Answer all questions|Section B/);
  delete snapshot.plan!.choiceSections;
  expect(coverChoices(snapshot)).toBe("unverified");
});
