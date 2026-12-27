# Test credits · Stage 1

Run these additive SQL files once, in order, through the project's migration tooling. No historical backfill is needed.

1. `supabase/migrations/20261228010000_provider_call_usage.sql`
2. `supabase/migrations/20261228020000_simulated_credits.sql`

Deploy the following bundles from the same commit, preserve authentication settings and rebuild the frontend preview. The shared provider wrapper is also used by background and read endpoints.

- ai-tutor-chat
- analyze-exam
- backfill-graph-questions
- classify-subject
- derive-exam-topics
- explain-answer
- extract-exam-questions
- extract-resource-pack
- generate-practice-questions
- generate-rationale
- generate-resource-pack
- get-practice-questions
- grade-practice-question
- polish-question
- profile-builder
- regenerate-question
- submit-exam
- suggest-subject-topics

## Configuration

`examly_credit_settings` has one row, editable only by an administrator. The initial UTC calendar month allowance is 250. Suggested prices for testing are 10 per generated exam or individual regeneration, 5 per AI-marked exam, 5 per AI-built profile proposal, 3 per generated practice set, 1 per AI-marked practice question and 1 per tutor message, explanation or polish. Set prices to zero for free actions. Automatic supporting operations such as classification and resource preparation are included. A completed cache hit, deterministic grading and student self-assessment are free. Existing technical caps and rate limits still apply.

The authenticated summary derives the balance from all charged actions and live holds for the current month. Settings displays the latest 100 actions across months. A new monthly allowance does not require a job. Negative balances are deliberately allowed. A failed worker releases its own hold, a lost worker's hold expires after one hour, and replayed successes cannot duplicate a charge. This simulation is advisory. Ledger RPCs retry an interrupted write once and log persistent failures without blocking learner work. The ledger is not a transactional billing system.

`provider_call_usage` records gateway attempts separately, including failures and observed costs. A null cost, served model or token count means the provider did not report it. Do not equate provider units, estimated legacy usage and simulated student credits. Reconcile by operation and run ID when available. No account data, prompts or answers are required for offline tests.

Run the credit, simulated-credit database, provider usage, mixed answer and optional submission suites with mocked providers. No live student records or production AI are required.
