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
| `src/pages/ExamCover.tsx`, `src/pages/QuizCover.tsx` | Same queries, handlers, dialogs and destinations as before. Only what they show has changed. |

## Behaviour that is different

- The main button now says what it does: Start exam, Start quiz, Carry on, See results, See your answers, Check marking. **Every destination is unchanged.** Self-marking steps keep their labels.
- On phones the main button is fixed above the bottom bar.
- Marked papers show the released score. It comes from `useSubjectProfileStats`, the read the library already uses, so both pages now read it too.
- An exam that is with the marker says "Being marked" instead of showing a percentage. This also comes from those statistics.
- The subject's name and colour follow the library's rules (`paperFolders`), so renamed subjects match their folder.
- An open folder fetches the page's code early (`PaperLibrary.tsx`), so a paper opens without a gap.
- Choice papers still never say "answer all" and never count saved answers out of every printed question.
- "Not set", "Generic style", repeated question counts and the 0% bar are gone. "Last opened" shows when a paper is under way with no time left to show.

## For Codex: add

1. **Marks before a paper is marked.** Add `marks` to the `exam_question_metadata` select in `ExamCover.tsx` and pass the total to `examPageWords`. Until then the page shows marks only for choice papers and marked papers. Quizzes need the same from their questions.
2. **The real marking status.** `ExamCover` already loads `submission.status` but does not keep it, so the page works it out from the statistics. Keep it in `progress` and pass `waiting: status === 'marking'`. Please give `marking_failed` its own words, such as "Marking stopped" with "Try again". At the moment it also says "Being marked".
3. **Back to the right folder.** The back button names the subject, but still uses browser history. After an exam, or from a direct link, it can go somewhere else. Make it go to `/my-exams?subject=<name>` (or `/quizzes?subject=<name>`) unless the previous page was that folder. Deleting a paper should go there too; it goes to all folders now.
4. **Stars that fail.** `handleToggleFavourite` ignores the `error` Supabase returns, so the star can look saved when it is not. Reuse the library's favourite handling, which also blocks double clicks.
5. **Papers set by a teacher.** Edit and Delete show on papers the student does not own, and then fail. Pass an `owned` value and hide both. "Made yesterday" should then say "Set yesterday".
6. **Page refresh after editing.** Saving in Edit does not refresh the library's saved copy, so the old name can show briefly after going back.
7. **Keyboard focus.** Closing the PDF and Edit windows does not return focus to the button that opened them. The Delete window does.

## For Codex: remove

- `ExamPaperCoverStatic.tsx` and `QuizPaperCoverStatic.tsx` are already deleted, as nothing used them. `ExamPaperDetails.tsx` stays: the set-up wizard's cover uses it.
- `percentComplete` in `ExamCover.tsx` is still worked out but no longer shown.

## Checked

Made-up data only: no exams created, no AI calls, no changes to live data.

- States: not started, under way, being marked, marked, choosing how to mark, draft, set by a teacher, question choices, long names, many topics, no topics, no time limit. Quizzes under way and finished.
- Sizes from 320 to 1920 pixels wide, upright and sideways, dark and light, with no sideways scrolling.
- Star, PDF, Edit, Delete, back and the main button; switching theme; reduced motion; direct links.
- Tests: `paper-page.test.tsx`, plus the choice-paper rules moved to the new page in `exam-cover-choices.test.tsx`.
