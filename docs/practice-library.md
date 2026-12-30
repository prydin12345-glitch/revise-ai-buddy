# Practice Library

New look for `/my-exams` and `/quizzes`: papers filed in one folder per subject, on laptop, iPad and phone, in light and dark.
The design and library behaviour are in this branch. Generation, marking and credit charging are unchanged.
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
- Unfinished exams come first on the initial view. Explicitly choosing Last accessed sorts the whole folder by timestamp, with never-visited exams last.
- Star, archive and delete moved into one menu on each paper. They call the same functions, and delete still asks first.
- Scores come from `useSubjectProfileStats`, the shared statistics the dashboard uses, so only released marks show.
- Quiz search now also looks at the subject and subtopics, as exam search already did.
- The open folder is in the address (`?subject=Biology`). Opening one adds a history entry, so Back and Forward work. Both student tabs keep the subject.
- Create exam from an empty folder passes `?subject=`, as the dashboard does.
- Also fixed: the dashboard, Edit subject and folders now recolour at once when the theme changes (`src/hooks/use-dark-mode.ts`).

## Functional handover

- The exam snapshot preserves the submission status, timer length and precise visit time. AI marking is waiting work. Retry, self-marking and upgrade routes remain available. Scores come only from the released statistics.
- The date filter compares inclusive local days using the selected date field. Finished timed papers show the original length, with question count as a fallback.
- Both creation pages already read the subject parameter. Saved profiles still offer the usual choice.
- The shelves use the saved dashboard subject IDs and respect alphabetical sorting. The dashboard’s recent and lowest-score views are activity filters, so the library uses the saved manual order for those. Subjects without an entry keep their relative order.
- Removed the unreachable exam dialogs, unused subject filter and recovery counter, and superseded laptop library overrides. Delete confirmation and staff navigation remain in use.

No migration or Edge Function deployment is needed for this branch. Account ordering uses the existing dashboard preference.

## Checked

Made-up data only: no exams made, no AI used, nothing written to the real database.
Dark and light; 320 to 1920px wide; every tab, search, filter, sort, star, archive, delete and cancel; opening, closing and returning to a folder;
no papers, long titles, work set in a subject the student has not added, reduced motion and the theme switch.
