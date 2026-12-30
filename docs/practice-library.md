# Practice Library

New look for `/my-exams` and `/quizzes`: papers filed in one folder per subject, on laptop, iPad and phone, in light and dark.
Presentation work. No table, query, exam generation, marking, saving or credit code was changed.
Approved design: https://claude.ai/artifact/C2mFxbbErDbL1Zg1t8pm2J

## Where things are

| Part | File |
| --- | --- |
| Data, search, sort, filters and every action | `src/pages/MyExams.tsx`, `src/pages/MyQuizzes.tsx` |
| Page layout, tabs and opening a folder | `src/components/library/PaperLibrary.tsx` |
| Closed, open and empty folders | `src/components/library/PaperFolder.tsx` |
| The front of a paper | `src/components/shared/LibraryPaperCard.tsx`, filled in by `ExamCard` and `PracticeSetCard` |
| Which folder and tab a paper is in, and the wording (pure functions) | `src/lib/paper-library-model.ts` |
| Styles | `src/styles/practice-library.css`, end of `src/styles/workspace.css` |
| Tests | `src/test/paper-library.test.tsx`, `src/test/practice-library.test.tsx` |

## Behaviour that is different from before

- Tabs are All, To do, Marked, Starred and Archive. They replace Published, Completed, Favourite, All and Archive.
  - All leaves out archived papers. Before, the page opened on Published, and All included the archive.
  - To do is anything published and not finished. Marked is finished work, except work with no released mark yet, which shows under All as "Being marked".
  - Exams still being created show under All as "Not ready", last in the folder.
- A subject with nothing in the chosen tab has no folder on the page. If its folder is already open, it shows as empty.
- The subject filter is gone, because folders do that job. Exam board, status, date and sort are kept behind two buttons next to the search.
- Unfinished papers come first when the sort is the default one. Any other sort applies to the whole folder.
- Star, archive and delete moved into one menu on each paper. They call the same functions, and delete still asks first.
- Scores come from `useSubjectProfileStats`, the shared statistics the dashboard uses, so only released marks show.
- Quiz search now also looks at the subject and subtopics, as exam search already did.
- The open folder is remembered while the student is signed in (`library:folder` in the workspace store), and is shared by Exams and Quizzes.
- Create exam from an empty folder passes `?subject=`, as the dashboard does.
- Also fixed: the dashboard, Edit subject and folders now recolour at once when the theme changes (`src/hooks/use-dark-mode.ts`).

## For Codex: add

1. **Being marked by AI.** `examLibraryQuery` turns a submission with status `marking` into "in progress", so a handed-in exam still sits under To do.
   Pass the status through, and set `waiting` for it in `MyExams.tsx`. The paper then says "Being marked" and leaves To do.
2. **Last used date.** `lastAccessed` is a dd/mm/yyyy string, which `new Date()` cannot read, so "Last accessed" does not sort correctly.
   Return the ISO date and format it on screen. `paperDate` already reads both.
3. **Exam length.** The query returns the time left, and "Completed" once finished. Return the timer length too, so finished papers can show it.
   They show the number of questions for now.
4. **The browser's Back button.** It leaves the library instead of closing the folder. Suggested: keep the open folder in the address, such as `?subject=Biology`.
5. **Last accessed filter.** The date filter offers "Last Accessed", but always checks the created date.
6. **Creating from a folder.** Confirm `/upload?subject=` and `/create-practice-questions?subject=` select the subject.
7. **Subject order.** Folders follow the order subjects were added. Use the saved dashboard order (`home_subject_order`) if it can be shared cheaply.

## For Codex: remove

Search once more before deleting.

- In `MyExams.tsx`: the Edit, Begin and Retake dialogs, the PDF modal, and their state and handlers. Nothing opens them. This was already so before this change.
- `filters.subjects` in `MyExams.tsx`, and `recoveredCount` in `MyQuizzes.tsx`. Neither does anything now.
- The `.examly-library-route` rules in `laptop-dashboard.css`, which the new page overrides.

Already removed here, because this design replaces them: `LibrarySubjectShelf`, `PracticeLibraryHeader`, `FavouriteControl` and their styles.
`MyWorkTabBar` stays, because the staff pages use it.

## Checked

Made-up data only: no exams made, no AI used, nothing written to the real database.
Dark and light; 320 to 1920px wide; every tab, search, filter, sort, star, archive, delete and cancel; opening, closing and returning to a folder;
no papers, long titles, work set in a subject the student has not added, reduced motion and the theme switch.
