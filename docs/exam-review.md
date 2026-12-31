# Marked paper (exam review): design handover

The page a student sees after an exam is marked (`/exam/:examId/review`). It now looks like the marked paper: the question and answer on the left, the marks, feedback and mark scheme on the right.

## Where things are

| File | What it does |
| --- | --- |
| `src/pages/ExamReview.tsx` | Loads the paper, redirects, AI marking upgrade, filters and moving between questions. |
| `src/components/review/MarkedQuestion.tsx` | One question or part. |
| `src/components/review/ReviewSummary.tsx` | Side bar and sheet: score, filter, question grid, topics. Also the strip for phones and upright iPads. |
| `src/components/review/ReviewBoxes.tsx` | "Explain this to me", and the "Marked wrong?" box (hidden, see below). |
| `src/components/review/ReviewFigures.tsx`, `ReviewAnswer.tsx`, `ReviewKey.tsx` | The figures, answers and mark scheme that used to be inside the page. Moved, not rewritten. |
| `src/lib/exam-review-model.ts`, `src/lib/mark-scheme-points.ts` | Pure functions: filters, lost marks by topic, and splitting a mark scheme into points. |
| `src/styles/marked-paper.css` | Its styles. |

## What did not change

Loading, redirects, hidden scores, choice papers, self-marking, "Request AI marking", credit quotes, the "Review advised" rule, `?q=` links, and the request sent to `explain-answer`. **Feedback is shown exactly as it was saved.**

## Behaviour that is different

- Laptops and sideways iPads keep one long scroll. Phones and upright iPads show one question with its parts, chosen from the strip at the top.
- The mark scheme now also shows on written questions with full marks. Before, it only showed when marks were lost.
- Mark schemes split into points only when every mark is accounted for. Otherwise they show as written. Full marks and zero show `1/1` or `0/1` for each point. Anything between shows what the point is worth, because nobody saved which points were earned.
- Questions flagged during the exam show a red flag (`student_answers.is_flagged`, which was already sent). There is a "Flagged" filter.
- "Lost marks" covers part marks and zero. "Next mistake" is gone: it always went to the first mistake.
- "Save to Dashboard" is gone. It only showed a message and moved page; the result was already saved.
- Back goes to the paper's subject folder. The page reads two more columns for this and for the title: `exams.title` and `exams.subject_id`.
- Plotted graphs and bearings show through `FrozenAnswer`. They used to show as raw saved data. Raw graph data is no longer shown as a mark scheme.
- A student's drawing sits under "Your answer". The model diagram and its criteria now wait until marks are released. Before, they also showed while a teacher was still hiding scores.
- An answer row with no score says "Not marked" and is not counted as a mistake.
- `ResponseReview` has an optional `show` prop. Pages that leave it out look the same.
- Library and exam page papers are now navy in dark mode, to match.

## Marked review implementation

Full exam tick tables keep the row label at header position zero. The first selectable column is 1. Both full-exam review surfaces use the same positions as `submit-exam`. Practice strips the label before grading and retains zero-based keys.

The marker and the page share `supabase/functions/_shared/mark-scheme-points.ts`. For an unambiguous multi-point written scheme the existing grading call returns an ordered list of awards. Only the server supplies the point text and maxima. It saves valid allocations alongside the grade in the existing marking transaction. The database and the read endpoint check both totals. There is no additional model call, grade rewrite or feedback reformatting. If the scheme cannot be split safely or a partial allocation fails validation, the original scheme or its point values remain available without guessed awards. Structured responses retain their own marked units. Historical grades are never backfilled.

## Release and reports

- The teacher forms currently set the exam opening date (`release_date`) and manual grade flags. The generated database types also contain `marks_release_date`. A graded student can load a paper with hidden marks. Server access now requires the existing release permission and no future marks date among the student's active matching assignments. Reaching the date alone cannot override a manual hold. Managers retain their existing access.
- The sitting flag writes only flag fields, including on blank and structured parts. The submission transaction applies the final snapshot under the same lock as the saved choices. Retries cannot replace it. Flags do not depend on grade release.
- Reporting requires a released, current, graded result with a recorded score on a counted question. Student self-grades and self-assessed drawings are excluded. An AI upgrade can enable reports. “Review advised” is independent. The student must explicitly press Report or Save. Cancelled typing is never sent.
- The client saves changes immediately, queues unacknowledged requests by account in browser storage, and sends the batch when leaving. An open tab renews its drafts once a minute. Ten minutes after the last server contact the server treats pending reports as delivered even if the exit signal was lost. No background worker is required. A device that never reached the server must reconnect as the same account with its local storage intact.
- A recipient sees summaries under Notifications and Feedback. Only opening an individual item locks it. Reading the list, exporting ordinary notifications and marking them all read do not open reports. Saving, sending, opening and undoing do not write grades. Hiding marks suspends access, regrading invalidates old versions and deleting the exam cascades its reports.
- The server resolves an active assigning teacher. Ambiguous teacher assignments fail closed. Personal reports enter a private queue. Only the configured owner can read that queue. No owner is inferred from a name, email, signup, role or the first account.

## Deployment after merge

1. Apply `supabase/migrations/20261231010000_marked_review.sql` then `supabase/migrations/20261231020000_mark_reports.sql` once, each in a transaction. These follow the existing optional-choice and frozen-marking migrations.
2. Configure the single owner in `public.mark_report_owner` using privileged SQL and the operator-confirmed Auth UUID. If it has not been confirmed, leave the table empty. The private queue retains reports pending configuration. Check for an existing mapping before inserting. Do not change user roles.

   ```sql
   SELECT user_id FROM public.mark_report_owner;
   -- Only for an empty table, after verifying the intended recipient
   INSERT INTO public.mark_report_owner(user_id) VALUES ('<confirmed Examly owner Auth UUID>'::uuid);
   ```

3. Deploy `get-exam-questions` and `submit-exam` with the shared module and existing authentication settings. No secrets, cron jobs, paid calls, publishing or changes to existing results are needed.
4. Confirm using the offline suites for marked paper, mark reports, exam response flow, choice handlers, frozen marking database and interactive marking.

## For Claude

The marked-paper layout and stylesheet are unchanged. Opened reports use the existing disabled flag and tooltip. Recipient summaries use the existing bell and a standard dialog with a plain-text snapshot of the one reported question. A dedicated report history, recipient sorting or richer rendering for structured answers would need separate design work. No scheduling control has been added to the teacher forms.

## Checked

Made-up data only: no exams created, no AI calls, no changes to live data.

- Written, multiple choice, maths, working and final answer, tables, tick tables, charts, plotted and transformed graphs, drawings, code, and answers marked in parts.
- AI marked, self-marked, upgrading, failed upgrade, hidden scores, teacher-set, "Review advised", questions not chosen, language marks, blank answers.
- Sizes from 320 to 1920 pixels wide, upright and sideways, dark and light, with no sideways scrolling.
- Tests: `marked-paper.test.tsx`, and `exam-choice-review.test.tsx` updated for the new wording with the same rules.
