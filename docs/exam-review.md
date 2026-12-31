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

## For Codex: check

1. **Tick tables may use two different column numbers.** `submit-exam` compares the student's saved columns with the key directly. `TableGridQuestion` takes one off before colouring them. So an answer marked right can be coloured wrong. It was like this before; only the marking code should decide which is right.
2. The tutor's page (`StudentExamReview`) was not touched.

## For Codex: add

### 1. Marks for each mark scheme point

- Save them beside the score, for new exams only, as `mark_points: [{ text, earned, worth }]` on each answer returned by `get-exam-questions`.
- They must add up to the released score. If they do not, the page ignores them.
- Do not change the feedback wording, and do not send them while scores are hidden.
- Nothing to change on the page: it shows `1/2` as soon as they arrive.

### 2. "Marked wrong?" reports

The flag is built but hidden. Pass a `MarkReports` object where `reports` is `undefined` in `ExamReview.tsx` to show it.

**Keep the two kinds of flag separate.**

- **Exam flags** are set while sitting the exam. They go in with the exam when it is handed in, even if the teacher has not released marks yet.
- **Reports** are made on this page about a mark, one for each student and question, with an optional note.

Rules for reports:

- Save each one as a draft straight away, so nothing is lost if the tab closes. The student can change or undo it.
- Send all drafts together when the student leaves the page. Cover closed tabs and lost connections too, for example by having the server send old drafts.
- After sending, let the student change or undo a report until someone has opened it.
- Teacher-set papers go to that teacher. Papers the student made go to the owner of Examly.
- A report never changes a mark by itself.

Please investigate before building:

- A teacher can set a date for marks to be released. The student cannot see this page until then, so the server must refuse reports before it. Exam flags must still arrive when the exam is handed in.
- Marks hidden again after a report, papers marked again, self-marked papers and drawings, questions the student did not choose, "Review advised" warnings, the same report sent twice, and deleted exams.

## For Codex: remove

Nothing. The old side bar, pen marks and "Save to Dashboard" code went with this change.

## Checked

Made-up data only: no exams created, no AI calls, no changes to live data.

- Written, multiple choice, maths, working and final answer, tables, tick tables, charts, plotted and transformed graphs, drawings, code, and answers marked in parts.
- AI marked, self-marked, upgrading, failed upgrade, hidden scores, teacher-set, "Review advised", questions not chosen, language marks, blank answers.
- Sizes from 320 to 1920 pixels wide, upright and sideways, dark and light, with no sideways scrolling.
- Tests: `marked-paper.test.tsx`, and `exam-choice-review.test.tsx` updated for the new wording with the same rules.
