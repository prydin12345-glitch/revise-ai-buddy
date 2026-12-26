import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { DifficultyProgression } from "@/components/exam/DifficultyProgression";
import ReviewQuestions from "@/pages/ReviewQuestions";
import { readSetupDraft, writeSetupDraft } from "@/lib/setup-draft";

const exam = vi.hoisted(() => ({ paper_design: null as unknown }));
vi.mock("@/components/dashboard/DashboardLayout", () => ({ DashboardLayout: ({ children }) => children }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  from() {
    return {
      select() { return this; }, eq() { return this; },
      async order() { return { data: [{ id: "1", question_number: "1", question_type: "short_answer",
        question_text: "Identify the pattern.", marks: 1, difficulty_level: "easy" }] }; },
      async maybeSingle() { return { data: exam }; },
    };
  },
} }));
afterEach(() => { exam.paper_design = null; cleanup(); });

it("separates choosing an explicit progression from the old automatic default", () => {
  const change = vi.fn();
  const { rerender } = render(<DifficultyProgression value={null} onChange={change} saved="ascending" />);
  const select = screen.getByRole("combobox", { name: "Difficulty progression" });
  expect(select).toHaveValue("");
  fireEvent.change(select, { target: { value: "ascending" } });
  expect(change).toHaveBeenCalledWith("ascending");
  rerender(<DifficultyProgression value="ascending" onChange={change} saved="mixed" />);
  fireEvent.change(select, { target: { value: "" } });
  expect(change).toHaveBeenLastCalledWith(null);
  expect(screen.getByRole("option", { name: /Profile default/ })).toHaveTextContent("Mix easier and harder questions");
  rerender(<DifficultyProgression value="mixed" onChange={change} required="section_ascending" />);
  expect(select).toBeDisabled();
  expect(select).toHaveValue("section_ascending");
});

it("restores both old setup drafts and new exam preferences", () => {
  const item = "create-exam:profileId=1";
  const initial = { subject: "", difficultyOverride: null };
  writeSetupDraft(sessionStorage, "owner", item, { subject: "Science" });
  expect(readSetupDraft(sessionStorage, "owner", item, initial)).toEqual({ subject: "Science", difficultyOverride: null });
  const next = { subject: "Science", difficultyOverride: "descending" };
  writeSetupDraft(sessionStorage, "owner", item, next);
  expect(readSetupDraft(sessionStorage, "owner", item, initial)).toEqual(next);
});

function review() {
  render(<MemoryRouter initialEntries={["/review/draft"]}><Routes>
    <Route path="/review/:draftId" element={<ReviewQuestions />} />
  </Routes></MemoryRouter>);
}

it("labels the target in review and keeps variety advice non-blocking", async () => {
  exam.paper_design = { version: 1, varietyWarnings: ["Q3 and Q7 may repeat a method.", {}] };
  review();
  expect(await screen.findByText("Intended difficulty · easy")).toBeVisible();
  expect(screen.getByText("Q3 and Q7 may repeat a method.")).toBeVisible();
  expect(screen.getByRole("button", { name: "Save and Publish" })).toBeEnabled();
});

it("does not reinterpret a legacy difficulty value as planned", async () => {
  review();
  expect(await screen.findByText("Identify the pattern.")).toBeVisible();
  expect(screen.queryByText(/Intended difficulty/)).toBeNull();
});
