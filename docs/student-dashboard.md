# Student dashboard

New student dashboard for laptop, iPad and phone, the numbers pop-up, the student menu and the Edit subject screen.
This branch includes dashboard data, navigation and subject management. Exam generation, marking and credits are unchanged.
Approved design: https://claude.ai/artifact/TzuoExEyScfNNJn3cETSN4

## Where things are

| Part | File |
| --- | --- |
| Data and where each action leads | `src/components/dashboard/StudentDashboardContent.tsx` |
| Everything visual | `src/components/dashboard/home/`, `src/styles/student-home.css` |
| What is shown and in what order (pure functions) | `src/lib/student-home-model.ts` |
| 18 subject pictures and name matching | `src/lib/subject-art.ts`, `src/assets/subject-art/` |
| Colours made from a subject's own colour | `src/lib/subject-look.ts`, `src/lib/setup-colours.ts` |
| Edit subject | `src/lib/EditSubjectModal.tsx`, `src/styles/edit-subject.css` |
| Student menu and top bar | `DashboardLayout.tsx`, end of `src/styles/workspace.css` |
| Tests | `src/test/student-home-model.test.ts`, `src/test/edit-subject.test.tsx` |

Touch tablets and phones use the bottom bar in both orientations. More includes the remaining sidebar destinations and account controls. With a fine pointer the sidebar follows the existing laptop breakpoints. Dashboard card layouts still use the original width and orientation rules.

## Behaviour that is different from before

- The page reads `useSubjectProfiles` and `useSubjectProfileStats`, which other pages already use, and no longer reads `useExamStats`.
- Study time is the total for the chosen subject. The old card added up this week only.
- The banner offers an unfinished exam first, then one not started, then one being marked, then the last one marked.
- Subject order and sort save to user_preferences.home_subject_order. The old browser key is a fallback until the first account save.
- The side menu starts slim below 1280px until the student opens it.
- Join a class moved into the + menu. Upgrade moved into the account menu as "Plans".
- Edit subject blocks Save when a new colour is too close to another subject's. A clash that was already saved does not block other edits.
- A picture is stored in the existing `user_subjects.subject_icon`. `none` means no picture. Old values fall back to the subject name.
- Joining a class keeps the student’s existing colour. For a new subject, the class colour is copied once when available. Legacy assignments without a saved subject still get a fallback tile.

## Release and verification

Apply these migrations in order before testing the new reads.

1. `20261230150000_dashboard_progress.sql` adds a private progress view for the signed-in student's accessible exams. It counts actual question rows and uses eligible parents on choice papers. Remaining time comes from submission metadata.
2. `20261230151000_subject_colours.sql` adds account ordering, former subject names, the colour check and the class join trigger. Among existing conflicts, the earliest saved colour wins. Later clashes receive a free colour where available.
3. `20261230152000_rename_subject.sql` adds a single owner-scoped rename transaction. It updates name-based links, keeps stable IDs and records a previous name for assigned work.

The numbers dialog uses saved profile links for exams and linked revision. Unlinked study stays at subject level. Quiz history and progress load in pages. Retired dashboard components, styles and their dedicated tests have been removed. No Edge Function deployment is required.

## Checked

Made-up data only: no exams made, no AI used, nothing written to the real database.
Dark and light; 360 to 1920px wide; dragging by mouse and finger, tap to move, swiping, saved order after a reload, the main buttons and links,
first visit, no subjects, and the other student pages with the new menu.
