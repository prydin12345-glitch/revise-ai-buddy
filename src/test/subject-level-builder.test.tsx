import "./qa-launch";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { ExamProfileModal } from "@/components/stats/ExamProfileModal";
import { saveSubjectGradeGoal } from "@/lib/subject-grade-goals";
import { WorkspaceContext, WorkspaceStore } from "@/hooks/use-workspace-session";

vi.mock("@/lib/inspect-profile-attachments", () => ({ inspectProfileAttachments: vi.fn() }));
vi.mock("@/lib/profile-builder-client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/profile-builder-client")>()),
  readPendingBuilderJob: vi.fn(async () => null),
  rememberPendingBuilderJob: vi.fn(async () => {}),
  clearPendingBuilderJob: vi.fn(async () => {}),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() } } }));
// The account default is A-level with AQA, as in the reported case.
vi.mock("@/hooks/useUserPreferences", () => ({
  useUserPreferences: () => ({ preferences: { preferred_educational_level: "level3_a_level", preferred_exam_board: "aqa", curriculum_region: "GB" } }),
}));
const owner = "90000000-0000-4000-8000-000000000001", subject = "90000000-0000-4000-8000-000000000002";
afterEach(() => { cleanup(); localStorage.clear(); });

const open = (props: Partial<Parameters<typeof ExamProfileModal>[0]> = {}) => {
  render(<WorkspaceContext.Provider value={{ ownerId: owner, ready: true, store: new WorkspaceStore(owner) }}>
    <ExamProfileModal open onOpenChange={vi.fn()} subjectName="Maths GCSE" subjectColor="#3B82F6"
      examBoard="edexcel" subjectId={subject} availableTopics={[]} onSave={vi.fn()} {...props} />
  </WorkspaceContext.Provider>);
  fireEvent.click(screen.getByRole("button", { name: "Build profile for me" }));
  return within(screen.getByRole("complementary", { name: "Build summary" }));
};

it("starts a custom GCSE subject at GCSE with its Higher tier, not the account's A-level default", () => {
  saveSubjectGradeGoal(owner, subject, { scaleId: "gcse_9_1", tierId: "higher" });
  const summary = open();
  expect(summary.getByText("GCSE")).toBeVisible();
  expect(summary.queryByText("A-level")).not.toBeInTheDocument();
  expect(screen.getByLabelText("Tier")).toHaveValue("higher");
  expect(Array.from((screen.getByLabelText("Tier") as HTMLSelectElement).options).map(option => option.textContent))
    .toEqual(expect.arrayContaining(["Foundation", "Higher"]));
});

it("lets the level be changed and brings the tier choice back when it returns to GCSE", () => {
  saveSubjectGradeGoal(owner, subject, { scaleId: "gcse_9_1", tierId: "higher" });
  open();
  const level = screen.getByLabelText("Educational level");
  fireEvent.change(level, { target: { value: "A-level" } });
  expect(screen.queryByLabelText("Tier")).not.toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Educational level"), { target: { value: "GCSE" } });
  expect(screen.getByLabelText("Tier")).toHaveValue("higher");
  fireEvent.change(screen.getByLabelText("Tier"), { target: { value: "foundation" } });
  expect(screen.getByLabelText("Tier")).toHaveValue("foundation");
});

it("keeps the account default for a subject that states no level", () => {
  const summary = open({ subjectName: "Mathematics" });
  expect(summary.getByText("A-level")).toBeVisible();
  expect(screen.queryByLabelText("Tier")).not.toBeInTheDocument();
});
