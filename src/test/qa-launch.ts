// Existing unrestricted workflow fixtures represent internal QA accounts.
// Public behavior has its own routed browser and unauthorised handler tests.
import { vi } from "vitest";
vi.mock("@/launch", () => ({
  useLaunch: () => ({
    curriculum: true,
    documents: true,
    reference: true,
    resources: true,
    classes: true,
    chat: true,
  }),
}));
