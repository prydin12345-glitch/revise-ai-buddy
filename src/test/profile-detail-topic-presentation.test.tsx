import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import ProfileDetail from "@/pages/ProfileDetail";
import { ProfileTopicGrid } from "@/components/subjects/ProfileTopicGrid";

const fixture = vi.hoisted(() => ({
  profile: null as Record<string, unknown> | null,
  queries: [] as Array<{ table: string; selection: string; filters: Array<[string, unknown]> }>,
}));

vi.mock("@/components/dashboard/DashboardLayout", () => ({
  DashboardLayout: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/subjects/ProfileScoreTrend", () => ({ ProfileScoreTrend: () => null }));
vi.mock("@/components/subjects/ProfileExamList", () => ({ ProfileExamList: () => null }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  auth: { getUser: async () => ({ data: { user: { id: "synthetic-owner" } } }) },
  from: (table: string) => {
    const read = { table, selection: "", filters: [] as Array<[string, unknown]> };
    fixture.queries.push(read);
    const query = {
      select: (selection: string) => { read.selection = selection; return query; },
      eq: (key: string, value: unknown) => { read.filters.push([key, value]); return query; },
      single: () => query, gte: () => query, lte: () => query, range: () => query,
      maybeSingle: () => query, abortSignal: () => query,
      in: () => query,
      not: () => query,
      order: () => query,
      then: (resolve: (value: unknown) => unknown) => {
        let data: unknown;
        switch (table) {
          case "subject_exam_profiles": data = read.selection.includes("identity:") ? [fixture.profile] : fixture.profile; break;
          case "exam_submission_metadata": data=[{id:"s",exam_id:"e",status:"graded",submitted_at:"2026-10-01",total_score:1,total_marks:4,exams:{subject_id:"Biology",profile_id:"synthetic-profile"}}]; break;
          case "exam_questions": data=[{id:"q",exam_id:"e",marks:4,topic_tag:canonical}]; break;
          case "practice_set_progress": data=[{set_id:"p",practice_question_sets:{id:"p",subject_id:"Biology",profile_id:"synthetic-profile"}}]; break;
          case "practice_questions": data=[{id:"qq",set_id:"p",marks:6,subtopic:canonical}]; break;
          case "subject_master_topics": case "revision_goals": case "revision_tasks": case "user_streaks": case "user_subjects": case "topic_aliases":
          case "exam_submissions":
          case "practice_question_sets": data = []; break;
          case "student_answers": data=[{question_id:"q",exam_id:"e",score:1}]; break;
          case "practice_question_answers": data=[{question_id:"qq",set_id:"p",submitted_at:"2026-10-02",score:2}]; break;
          default: throw Error(`Unexpected fixture read: ${table}`);
        }
        return Promise.resolve({ data, error: null }).then(resolve);
      },
    };
    return query;
  },
} }));

const canonical = "2.1.3 Enzyme Action (BIO101)";
const unstarted = "DNA & RNA";
const alias = "My Enzyme Revision";
const privateNote = "Private owner reminder, never part of quiz navigation.";
const profileTopics = [canonical, unstarted];

function freeze<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}

function Destination() {
  const location = useLocation();
  return <output aria-label="Quiz destination">{location.pathname + location.search}</output>;
}

function open() {
  return render(<MemoryRouter initialEntries={["/my-subjects/Biology/synthetic-profile"]}>
    <Routes>
      <Route path="/my-subjects/:subjectName/:profileId" element={<ProfileDetail />} />
      <Route path="/create-practice-questions" element={<Destination />} />
    </Routes>
  </MemoryRouter>);
}

beforeEach(() => {
  fixture.queries = [];
  fixture.profile = {
    id: "synthetic-profile", subject_name:"Biology", profile_name: "Synthetic profile", topics: [...profileTopics],
    question_count: 2, educational_tier: "level3", exam_board: "OCR", time_limit_minutes: 30,
    profile_template: { template: { topics: [...profileTopics], topicEdits: [{ topic: canonical, label: alias, notes: privateNote }] } },
  };
});
afterEach(cleanup);

describe("saved profile topic display", () => {
  it("renders the saved alias while combining canonical exam/quiz scores and navigating with the canonical topic and profile ID", async () => {
    fixture.profile = freeze(fixture.profile);
    const original = JSON.stringify(fixture.profile);
    open();
    const label = await screen.findByText(alias);
    const row = label.closest("button")!;
    expect(row).toBeEnabled();
    expect(within(row).getByText("30%")).toBeVisible();
    expect(within(row).getByText("Review needed")).toBeVisible();
    expect(within(row).getByTitle("exam + quiz")).toHaveTextContent("2×");
    expect(screen.queryByText(canonical)).toBeNull();
    expect(screen.queryByText(privateNote)).toBeNull();
    const untouched = screen.getByText(unstarted).closest("button")!;
    expect(untouched).toBeDisabled();
    expect(within(untouched).getByText("Not started")).toBeVisible();

    expect(fixture.queries.find(query => query.table === "student_answers")).toMatchObject({
      selection: "id, exam_id, question_id, score, submitted_at",
      filters: [["student_id", "synthetic-owner"]],
    });
    expect(fixture.queries.find(query => query.table === "practice_question_answers")).toMatchObject({
      selection: "id, set_id, question_id, score, submitted_at, updated_at",
      filters: [["user_id", "synthetic-owner"]],
    });
    expect(JSON.stringify(fixture.queries)).not.toContain(alias);
    expect(JSON.stringify(fixture.profile)).toBe(original);
    fireEvent.click(row);
    const destination = await screen.findByLabelText("Quiz destination");
    const url = new URL(destination.textContent!, "https://fixture.invalid");
    expect(url.pathname).toBe("/create-practice-questions");
    expect(Object.fromEntries(url.searchParams)).toEqual({ subject: "Biology", subtopic: canonical, profileId: "synthetic-profile" });
    expect(destination).not.toHaveTextContent(alias);
    expect(destination).not.toHaveTextContent(privateNote);
  });

  it.each(["unedited template", "legacy profile"])("preserves exact canonical labels and scores for an %s", async kind => {
    if (kind === "legacy profile") delete fixture.profile!.profile_template;
    else fixture.profile!.profile_template = { template: { topics: [...profileTopics] } };
    fixture.profile = freeze(fixture.profile);
    open();
    const row = (await screen.findByText(canonical)).closest("button")!;
    expect(within(row).getByText("30%")).toBeVisible();
    expect(screen.getByText(unstarted).closest("button")).toBeDisabled();
    expect(screen.queryByText(alias)).toBeNull();
    fireEvent.click(row);
    const destination = await screen.findByLabelText("Quiz destination");
    expect(new URL(destination.textContent!, "https://fixture.invalid").searchParams.get("subtopic")).toBe(canonical);
  });

  it("keeps the grid's callback optional for existing callers", async () => {
    render(<MemoryRouter><ProfileTopicGrid profileId="synthetic-profile" subjectName="Biology" profileTopics={profileTopics} /></MemoryRouter>);
    const row = (await screen.findByText(canonical)).closest("button")!;
    expect(within(row).getByText("30%")).toBeVisible();
    expect(screen.getByText(unstarted).closest("button")).toBeDisabled();
    expect(screen.queryByText(alias)).toBeNull();
  });
});
