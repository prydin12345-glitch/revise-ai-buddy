# Student dashboard

New student dashboard for laptop, iPad and phone, the numbers pop-up, the student menu and the Edit subject screen.
Presentation work. No table, query, exam generation, marking, saving or credit code was changed.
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

Phones and upright iPads: 1000px wide or less, or 1100px or less when upright. Everything else gets the side menu.
The same rule is in `use-home-layout.ts`, `student-home.css` and `workspace.css`. Change all three together.

## Behaviour that is different from before

- The page reads `useSubjectProfiles` and `useSubjectProfileStats`, which other pages already use, and no longer reads `useExamStats`.
- Study time is the total for the chosen subject. The old card added up this week only.
- The banner offers an unfinished exam first, then one not started, then one being marked, then the last one marked.
- Subject order and sort are saved in this browser only: `examly:home-subject-order:{ownerId}`.
- The side menu starts slim below 1280px until the student opens it.
- Join a class moved into the + menu. Upgrade moved into the account menu as "Plans".
- Edit subject blocks Save when a new colour is too close to another subject's. A clash that was already saved does not block other edits.
- A picture is stored in the existing `user_subjects.subject_icon`. `none` means no picture. Old values fall back to the subject name.
- Set work in a subject the student has not added gets its own tile in a free colour, worked out on the page and not saved.

## For Codex: add

1. **Questions answered.** Return `answered_count` on each exam in `studentDashboardQuery`: the number of questions with a saved answer.
   Until then the "4 of 12" line and its bar are hidden for unfinished exams. Nothing else needs changing.
2. **Time left.** Add `time_remaining_seconds` to the `exam_submission_metadata` columns in the same query. "38 minutes left" then appears.
3. **Question totals.** Confirm `exams.total_questions_extracted` is filled for every kind of exam. The line in item 1 needs it.
4. **Save the subject order to the account**, so it is the same on phone and laptop. Read and write it where `StudentHome.tsx` uses the browser key above.
5. **Class colours.** Each person only ever sees their own colours. When a student joins a class:
   - they already have the subject: keep the student's colour;
   - it is new and the teacher's colour is free: use the teacher's colour;
   - it is new and that colour is taken: use the next free one (`nextWheelPoint`).

   The student can change it at any time. That never changes the teacher's colour, and the teacher changing theirs never changes the student's.
6. **No two subjects with the same colour.** Set-up and Edit subject check this on screen. Add the same rule to Add subject, joining a class
   and the server. Use `wheelDistance` and `TOO_CLOSE` from `src/lib/setup-colours.ts`. Decide what to do with clashes already saved.
7. **Exam profile on past records.** Add `profile_id` to the exam history, and subject and profile to revision sessions.
   The pop-up can then filter older work by exam. Revision with no exam currently counts for the whole subject.
8. **Older quizzes.** The query returns the 10 newest practice sets, so older ones do not appear under their subject.
9. **Rename a subject.** Students cannot do this yet. Exams are linked by subject name, so it needs a safe update of the related records.

## For Codex: remove

Nothing in the app opens these any more. They were left in place so this change stays visual. Search once more before deleting.

- `src/components/dashboard/`: `ActivityAllModal`, `ActivityPanel`, `CreateBanner`, `DashboardContextCards`, `DashboardStatIcons`, `DashboardSummaryStrip`,
  `SidebarAccount`, `StatsDrilldownDrawer`, `StudentHomeLayout`, `StudyCorner`, `StudyWelcomeBanner`, `SubjectDonut`
- `src/components/dashboard/mobile/`: `ClassCarousel`, `MobileActivityStats`, `MobileDashboard`, `MobileStatsStrip`
- `src/components/dashboard/stats/`: `ExamShelfIllustration`, `ScoreBreakdownPanel`, `ScoreCalendar`
- `src/hooks/`: `use-study-period`, `useExamStats`, `useScoreCalendarSwipe`, `useStatsSwipe`
- `src/lib/`: `subject-profile-topics`, `subjectIcons`
- `src/styles/`: `home-dashboard-components.css`, `study-welcome.css`, `tablet-dashboard.css`, and the `student-home-*` and `laptop-home-*` rules in `laptop-dashboard.css`
- `DashboardShell` and `Topbar` were already unused, and import some of the files above.
- Tests that only cover those parts, in `laptop-dashboard`, `tablet-dashboard`, `mobile-home`, `study-welcome-banner`, `home-subject-statistics`,
  `dashboard-stats-controls` and `dashboard-stats-panels`. Keep the cases for `StudyHoursPanel`, `StreakPanel`, `StudyDateControls` and `MyWorkTabBar`, which are still used.

## Checked

Made-up data only: no exams made, no AI used, nothing written to the real database.
Dark and light; 360 to 1920px wide; dragging by mouse and finger, tap to move, swiping, saved order after a reload, the main buttons and links,
first visit, no subjects, and the other student pages with the new menu.
