# Stage 2 · Review and mark submitted exams

## Release order

Review this stage against the Stage 1 credit branch. Merge this stage into that branch first, then merge the combined credit branch into main after the combined checks pass. Use the same main commit for all migrations, functions and the frontend preview.

1. Apply the two [Stage 1 migrations](./simulated-credits.md) in order if they are pending.
2. Apply `supabase/migrations/20261228030000_frozen_exam_marking.sql` once. The migration adds a nullable marking method, a JSON object for self-awards, and a revision number to the existing submission. It extends the student metadata view, protects frozen answers and adds service-only operations for claiming, saving and completing the same submission. Leave historical methods null. No regrading, conversion of old records or second submission is needed.
3. Deploy `get-exam-questions` and `submit-exam`. With Stage 1 this is **19 distinct functions**. Deploy the 18 in the Stage 1 list plus `get-exam-questions`, including the latest `submit-exam` only once. Preserve all authentication settings.
4. Rebuild the preview from that commit. Keep the public site unpublished and payments and credit enforcement off.

## What to check in preview

Use isolated test fixtures with mocked providers. Avoid live AI calls and real student records.

- Confirm review shows the compulsory and selected questions, the correct achievable total and complete responses. Check Edit returns to the right part with the clock running. No solutions should be visible in an active student sitting.
- Let a timed attempt expire during review. It should lock without AI activity or a credit reservation and reopen at the marking decision. A failed save must be visible and retryable.
- Submit for self-marking. Check the original answers and optional selection are locked. Mark a partially correct answer at a permitted increment, leave and resume. Verify zero for blanks, the weighted language criterion where applicable and one self-marked result. Teacher-controlled unreleased criteria remain restricted.
- Request AI marking later. A failed call should release its hold and preserve the self grade. A successful retry updates the same result using the frozen responses. The self-awards remain on the submission. Check one charge for AI use and no second completion or streak. Duplicate requests and stale revisions must not override a newer result.
- Verify ordinary AI marking, deterministic zero-cost marking, locked drawing assessment and legacy completed attempts. The AI price is the maximum for a paper. Grading that uses no provider has no charge. Verify a negative simulated balance never blocks an action.

## Offline verification

The in-memory PostgreSQL tests exercise the migration against earlier submission and choice functions. Handler tests use a mocked Edge runtime. Browser checks use the offline server in `scripts/answer-editor` and its Python driver. None of these tests is a hosted migration, a live provider check or an assertion about an existing student's result.
