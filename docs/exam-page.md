# Exam and quiz page: design handover

The page behind every paper in the Practice Library (`/exam/:examId/cover` and `/quizzes/:setId/cover`). It now looks like the paper the student just picked, out of its folder, in front of the subject's colour and picture.

## Where things are

| File | What it does |
| --- | --- |
| `src/components/exam/PaperPage.tsx` | The page's look, shared by exams and quizzes. No data, no routing. |
| `src/lib/paper-page-model.ts` | Every word on the page (facts, instructions, state, main button). Pure functions. |
| `src/lib/paper-lift.ts` | Remembers where the clicked paper was for 2.5 seconds, so the page can grow from there. In memory only. |
| `src/styles/paper-page.css` | Its styles. The clear top bar is at the end of `src/styles/workspace.css`. |
| `src/components/shared/ScoreRing.tsx` | The circled score, moved out of `LibraryPaperCard` so both use one. |
| `src/pages/ExamCover.tsx`, `src/pages/QuizCover.tsx` | Load each paper, its marks and its progress. Both use `usePaperCover` for actions and folder navigation. |

## Behaviour that is different

- The main button now says what it does: Start exam, Start quiz, Carry on, See results, See your answers, Check marking. **Every destination is unchanged.** Self-marking steps keep their labels.
- On phones the main button is fixed above the bottom bar.
- Marked papers show the released score. It comes from `useSubjectProfileStats`, the read the library already uses, so both pages now read it too.
- The cover reads marking status directly from the submission. Active marking says "Being marked". Failed marking says "Marking stopped". "Try again" opens the existing locked attempt.
- The subject's name and colour follow the library's rules (`paperFolders`), so renamed subjects match their folder.
- An open folder fetches the page's code early (`PaperLibrary.tsx`), so a paper opens without a gap.
- Choice papers still never say "answer all" and never count saved answers out of every printed question.
- "Not set", "Generic style", repeated question counts and the 0% bar are gone. "Last opened" shows when a paper is under way with no time left to show.

## Cover behaviour after the handover

- Both pages read the available marks from paginated question metadata. Choice papers use the achievable total from the frozen plan. An unverified choice plan never falls back to adding all the alternatives.
- The quiz keeps three facts. The middle one gives the marks when available and the estimated duration otherwise.
- Back and successful deletion return to the paper’s current subject folder. If the paper opened directly from that folder, its history entry keeps the existing filters.
- The star ignores repeat clicks during a save. A failed save restores its previous state and shows an error.
- Only owners see Edit and Delete. Other students see when the paper was set. Successful edits refresh the retained list and invalidate stale reads.
- PDF and Edit return focus to their opening buttons.
- The unused percentage calculation and static covers are gone. The set-up wizard still uses `ExamPaperDetails`.

## Checked

Made-up data only: no exams created, no AI calls, no changes to live data.

- States: not started, under way, being marked, marked, choosing how to mark, draft, set by a teacher, question choices, long names, many topics, no topics, no time limit. Quizzes under way and finished.
- Sizes from 320 to 1920 pixels wide, upright and sideways, dark and light, with no sideways scrolling.
- Star, PDF, Edit, Delete, back and the main button; switching theme; reduced motion; direct links.
- Tests: `paper-page.test.tsx`, plus the choice-paper rules moved to the new page in `exam-cover-choices.test.tsx`.
