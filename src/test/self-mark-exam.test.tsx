import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import SelfMarkExam from "@/pages/SelfMarkExam";
import { FrozenAnswer } from "@/components/exam/FrozenAnswer";
import { equation, joinAnswer, MIXED_FORMAT } from "../../supabase/functions/_shared/math-response";
import { responseFixture, responseQuestion } from "../../supabase/tests/response-foundation-fixtures";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));

const q = { id:"a", question_number:"1", question_text:"Explain your answer.", selfCriteria:"Correct reasoning",
  marks:2, scoreIncrement:0.5, answerPresent:true };
function load(overrides = {}) {
  const base = {
    questions:[q, {...q, id:"b", question_number:"2", answerPresent:false}],
    existingAnswers:[{question_id:"a", answer_text:joinAnswer("Simplify", equation("\\frac{1}{\\sqrt[3]{x^4}}") + " m"), answer_format:MIXED_FORMAT}],
    submission:{status:"submitted", marking_method:"self", self_marks:{}, self_mark_revision:0},
    selfTotalMarks:4,
  };
  invoke.mockResolvedValueOnce({data:{...base, ...overrides}});
  return render(<MemoryRouter initialEntries={["/exam/e/self-mark"]}>
    <Routes>
      <Route path="/exam/:examId/self-mark" element={<SelfMarkExam />} />
      <Route path="/exam/e/live" element={<p>Exam in progress</p>} />
      <Route path="/my-exams" element={<p>Saved for later</p>} />
      <Route path="/exam/e/review" element={<p>Review result</p>} />
    </Routes>
  </MemoryRouter>);
}
const click = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
const body = (n: number) => invoke.mock.calls[n][1].body;

beforeEach(() => { invoke.mockReset(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("shows the full frozen equation, scores blanks zero and drains edits before a single final submission", async () => {
  const { container } = load();
  expect(await screen.findByText("Unanswered · 0 marks")).toBeInTheDocument();
  expect(screen.getByText("Simplify")).toBeInTheDocument();
  expect(container.querySelector("mfrac mroot")).toBeTruthy();
  expect(screen.getByRole("button",{name:"Finish self-marking"})).toBeDisabled();
  expect(body(0)).toEqual({examId:"e",selfMarking:true});
  let release!: () => void;
  invoke.mockReturnValueOnce(new Promise(resolve => { release = () => resolve({ data: { success:true, revision:1 } }); }))
    .mockResolvedValueOnce({data:{success:true,revision:2}}).mockResolvedValueOnce({data:{success:true}});
  click("Q1 · 0.5 marks");
  click("Q1 · 1.5 marks");
  const finish = screen.getByRole("button", {name:"Finish self-marking"});
  fireEvent.click(finish);
  fireEvent.click(finish);
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(body(1)).toEqual({examId:"e",method:"save_self",revision:0,marks:{a:0.5,b:0}});
  await act(async () => release());
  expect(await screen.findByText("Review result")).toBeInTheDocument();
  expect(body(2)).toEqual({examId:"e",method:"save_self",revision:1,marks:{a:1.5,b:0}});
  expect(body(3)).toEqual({examId:"e",method:"finish_self",revision:2});
  expect(invoke).toHaveBeenCalledTimes(4);
});

it("resumes the saved revision and replays an ambiguous save before finishing", async () => {
  load({submission:{status:"submitted",marking_method:"self",self_marks:{a:1,b:0},self_mark_revision:4}});
  expect(await screen.findByText("Total 1 / 4")).toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Q1 · 1 marks"})).toHaveAttribute("aria-pressed","true");
  invoke.mockRejectedValueOnce(new Error("Lost acknowledgement")).mockResolvedValueOnce({data:{success:true,revision:5}});
  click("Q1 · 2 marks");
  expect(await screen.findByText("Retry saving")).toBeInTheDocument();
  click("Save and exit");
  expect(await screen.findByText("Saved for later")).toBeInTheDocument();
  expect(body(1)).toEqual(body(2));
  expect(body(2)).toMatchObject({revision:4,marks:{a:2,b:0}});
});

it("blocks stale self-marking drafts after a revision conflict", async () => {
  load();
  await screen.findByText("Total 0 / 4");
  invoke.mockResolvedValueOnce({error:{context:{status:409}}});
  click("Q1 · 0 marks");
  expect(await screen.findByRole("alert")).toHaveTextContent("another session");
  expect(screen.getByRole("button",{name:"Finish self-marking"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"Q1 · 2 marks"})).toBeDisabled();
});

it("includes paper-wide language marks only once", async () => {
  load({questions:[{...q,marks:20,scoreIncrement:1}],languageMarks:2,selfTotalMarks:20});
  await screen.findByText("Language quality across the paper");
  invoke.mockResolvedValueOnce({data:{success:true,revision:1}}).mockResolvedValueOnce({data:{success:true,revision:2}});
  fireEvent.change(screen.getByLabelText("Marks for Q1"),{target:{value:"15"}});
  click("Language quality · 2 marks");
  expect(screen.getByText("Total 15.5 / 20")).toBeInTheDocument();
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(3));
  expect(body(2).marks).toEqual({a:15,__language:2});
});

it("never displays a key when the server has not confirmed a locked self-marking attempt", async () => {
  load({submission:{status:"in_progress"}});
  expect(await screen.findByText("Exam in progress")).toBeInTheDocument();
  expect(screen.queryByText("Correct reasoning")).toBeNull();
});

it("shows saved table cells, drawings, graph responses and structured input without keys", () => {
  vi.stubGlobal("ResizeObserver", class { observe(){} unobserve(){} disconnect(){} });
  const f = responseFixture("text");
  const { rerender } = render(<FrozenAnswer question={{...q,id:responseQuestion,response_definition:f.definition,response_key:f.key}}
    answer={{answer_text:JSON.stringify(f.envelope)}} />);
  expect(screen.getByText("Glucose is absorbed.")).toBeInTheDocument();
  expect(screen.queryByText(/PRIVATE/)).toBeNull();
  rerender(<FrozenAnswer question={q} answer={{table_answers:{salinity:0,temperature:12}}} />);
  expect(screen.getByText("0")).toBeInTheDocument();
  expect(screen.getByText("12")).toBeInTheDocument();
  rerender(<FrozenAnswer question={q} answer={{answer_text:"drawing:data:image/svg+xml;base64,PHN2Zy8+"}} />);
  expect(screen.getByAltText("Your saved drawing")).toHaveAttribute("src","data:image/svg+xml;base64,PHN2Zy8+");
  rerender(<FrozenAnswer question={q} answer={{answer_text:"drawing:https://example.test/image"}} />);
  expect(screen.queryByRole("img")).toBeNull();
  rerender(<FrozenAnswer question={q} answer={{answer_text:JSON.stringify({_type:"graph_interpretation",answers:{x:0,y:false}})}} />);
  expect(screen.getByText("false")).toBeInTheDocument();
  rerender(<FrozenAnswer question={q} answer={{answer_text:JSON.stringify({_type:"graph_plotting",points:[{x:2,y:3}]})}} />);
  expect(screen.getByText(/\(2, 3\)/)).toBeInTheDocument();
});

it.each(["graded", "marking"])("sends stale %s self-marking links to review", async status => {
  load({submission:{status}});
  expect(await screen.findByText("Review result")).toBeInTheDocument();
  expect(screen.queryByText("Correct reasoning")).toBeNull();
  expect(invoke).toHaveBeenCalledTimes(1);
});

it("never awards script language marks for choice-only answers", async () => {
  load({
    questions:[{...q,question_type:"mcq",options:["A. Alpha","B. Beta"]}],
    existingAnswers:[{question_id:"a",answer_text:"B"}],
    selfTotalMarks:20,languageMarks:2,writtenLanguageEvidence:false,
  });
  await screen.findByText("No written responses · 0 marks");
  expect(screen.queryByRole("group",{name:"Award marks for Language quality"})).toBeNull();
  invoke.mockResolvedValueOnce({data:{success:true,revision:1}});
  click("Q1 · 2 marks");
  expect(await screen.findByText("Marks saved")).toBeInTheDocument();
  expect(body(1).marks).toEqual({a:2,__language:0});
});

it("makes the original shared booklet available alongside the locked work", async () => {
  load({insertFigures:[{type:"passage", figureNumber:1, title:"Shared text", lines:["An observation from the passage."]}]});
  fireEvent.click(await screen.findByText("View the resource booklet"));
  expect(screen.getByText("An observation from the passage.")).toBeVisible();
  expect(invoke).toHaveBeenCalledTimes(1);
});
