import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { ExamPaperCover } from "@/components/wizard/ExamPaperCover";
import { examPageWords } from "@/lib/paper-page-model";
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

const saved = { owned: true, status: "published", createdAt: "2026-10-01", state: "not-started" as const, questions: 16, answered: 0, timed: true, minutes: 150, timeLabel: "2hr 30min", lastOpened: "Never", waiting: false };
const lines = (choices: ReturnType<typeof coverChoices>) => {
  const words = examPageWords({ ...saved, choices, totalMarks: choices ? 240 : null });
  return { facts: words.facts.map(fact => `${fact.value} ${fact.label}`), rules: words.rules.map(rule => [rule.title, rule.text].filter(Boolean).join(": ")) };
};

it("uses parent choices and achievable marks on the exam page", () => {
  const page = lines(coverChoices(JSON.parse(JSON.stringify(profileSnapshot("Geography")))));
  expect(page.facts).toEqual(["3 of 6 questions", "120 marks", "150 minutes"]);
  expect(page.rules.slice(0, 3)).toEqual([
    "Section A: Answer Question 1 (36 marks)", "Section B: Answer one question from Q2–Q4 (36 marks)", "Section C: Answer one question from Q5–Q6 (48 marks)",
  ]);
  expect(page.rules.join(" ")).not.toMatch(/Answer all/);
  expect(lines(coverChoices(profileSnapshot("History"))).facts.slice(0, 2)).toEqual(["3 of 4 questions", "80 marks"]);
  expect(lines(coverChoices(null))).toEqual({ facts: ["16 questions", "150 minutes"], rules: ["Answer all the questions.", "Show your working, as it can earn marks.", "You have 2 hours 30 minutes."] });
});

it("uses parent choices and achievable marks on the setup cover", () => {
  const view = render(<ExamPaperCover {...props} choices={coverChoices(profileSnapshot("Geography"))} />);
  expect(screen.getByText("3 of 6")).toBeInTheDocument();
  expect(screen.getByText("120")).toBeInTheDocument();
  expect(screen.getByText("150 min")).toBeInTheDocument();
  expect(screen.getByText("Section A").closest("li")).toHaveTextContent("Answer Question 1 (36 marks)");
  expect(screen.getByText("Section B").closest("li")).toHaveTextContent("Answer one question from Q2–Q4 (36 marks)");
  expect(screen.getByText("Section C").closest("li")).toHaveTextContent("Answer one question from Q5–Q6 (48 marks)");
  expect(view.container).not.toHaveTextContent(/Answer all questions|16 questions|240 marks/);

  view.rerender(<ExamPaperCover {...props} choices={coverChoices(profileSnapshot("History"))} />);
  expect(screen.getByText("3 of 4")).toBeInTheDocument();
  expect(screen.getByText("80")).toBeInTheDocument();
  expect(screen.getByText("Section B").closest("li")).toHaveTextContent("Answer two questions from Q2–Q4 (50 marks)");
  expect(screen.queryByText("Section C")).not.toBeInTheDocument();

  view.rerender(<ExamPaperCover {...props} choices={coverChoices(null)} />);
  expect(screen.getByText("16")).toBeInTheDocument();
  expect(screen.getByText("Answer all questions in the spaces provided.")).toBeInTheDocument();
  expect(screen.queryByText("Section B")).not.toBeInTheDocument();
});

it("does not show invalid choices or advise answering every alternative on a mismatched snapshot", () => {
  const snapshot = profileSnapshot("Geography");
  snapshot.plan!.choiceSections![0].answerCount = 2;
  const view = render(<ExamPaperCover {...props} choices={coverChoices(snapshot)} />);
  expect(view.container).toHaveTextContent("Check the question choices in the paper");
  expect(view.container).not.toHaveTextContent(/Answer all questions|Section B/);
  const page = lines(coverChoices(snapshot));
  expect(page.facts).toEqual(["150 minutes"]);
  expect(page.rules[0]).toBe("Check the question choices in the paper before you start.");
  expect(page.rules.join(" ")).not.toMatch(/Answer all|Section B/);
  delete snapshot.plan!.choiceSections;
  expect(coverChoices(snapshot)).toBe("unverified");
});
