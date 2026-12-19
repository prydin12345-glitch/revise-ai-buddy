import { beforeEach, expect, it, vi } from "vitest";
import { uploadExam } from "@/lib/upload-exam";
import { resolveProfileContext } from "@/lib/profile-context";

const { invoke, snapshotTemplate } = vi.hoisted(() => ({ invoke: vi.fn(), snapshotTemplate: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke } } }));
vi.mock("../../supabase/functions/_shared/profile-template-context", () => ({ snapshotTemplate }));
beforeEach(() => { vi.resetAllMocks(); });

const review = "Review this profile in Profile Builder. Add the selected option’s Part one and Part two headings.";

it("shows the saved profile review message before a full mock while allowing practice", () => {
  snapshotTemplate.mockImplementation((_profile, options) => {
    if (!options?.practice) throw new Error(review);
    return null;
  });
  const input = { subjectName: "History", profile: { id: "saved", profile_template: {} } };
  expect(resolveProfileContext(input).configurationError).toBe(review);
  expect(resolveProfileContext({ ...input, practice: true }).configurationError).toBeNull();
});

it("surfaces a server-side profile review message without retrying the upload", async () => {
  invoke.mockResolvedValue({ error: { context: new Response(JSON.stringify({ error: review }), { status: 422 }) } });
  await expect(uploadExam(new FormData())).rejects.toThrow(review);
  expect(invoke).toHaveBeenCalledOnce();
});

it("preserves transport failures and successful choice information", async () => {
  const error = { context: new Response("gateway failure", { status: 422 }) };
  const data = { draftId: "draft", hasQuestionChoices: true };
  invoke.mockResolvedValueOnce({ error }).mockResolvedValueOnce({ data });
  const form = new FormData();
  await expect(uploadExam(form)).rejects.toBe(error);
  await expect(uploadExam(form)).resolves.toEqual(data);
  expect(invoke).toHaveBeenLastCalledWith("upload-exam", { body: form });
});
