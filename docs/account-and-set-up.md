# Log in, create an account and set up

The new log in, sign-up and three-step set-up screens. Set-up now goes subjects, exam names, summary.
**Do not merge until item 1 below is done.** Until then, the exam board, level and exam names a student enters are shown but not saved.

## Files

| Part | Where |
| --- | --- |
| Log in, create account, emails | `src/pages/Auth.tsx`, `src/components/account/` |
| Set-up steps | `src/pages/Onboarding.tsx`, `src/components/onboarding/setup/` |
| Rules, with no server calls | `src/lib/account-setup.ts`, `src/lib/setup-colours.ts`, `src/lib/subject-letters.ts` |
| Styles | `src/styles/account.css` |

## What changed in behaviour

All of it was agreed with Prydin.

- One password box with a button to show it. "Confirm password" is gone. Under 8 characters, nothing is sent and a message says why.
- Goals are gone. Nothing used them: the score was saved in `target_metric`, while Stats reads `target_percentage`.
  Finishing still marks `goals_completed`, because the rest of the site checks it.
- Subjects are saved after step 1, and again at the end only if a colour changed.
- Curriculum and language are saved after step 2, as before. The account has room for one board and one level, so each is
  filled in only when every subject shares it.
- Country of residence is no longer asked during set-up. It is still in Settings.
- `GoalsForm` and `SubjectsSelection` were removed. `ProfileSetupStep` is no longer used, but `international-study-defaults.test.tsx` still tests it.

Unchanged: sign-in calls, Google sign-in, redirects, email confirmation, password reset, and the tutor steps, which only gained the new top bar.

## For Codex

1. **Save the exam board, level and exam names.** The place is marked in `handleFinish` in `Onboarding.tsx`.
   Everything is in `draft.subjects` (type `SetupSubject`).
   - Board: `user_subjects.exam_board` exists, but `saveUserSubjects` leaves it out.
   - Level: there is nowhere to keep it for a subject. An exam profile has `educational_tier`, but a subject with no named exam has no profile.
   - Exam names: each becomes a `subject_exam_profiles` row with the subject's board and level. A name alone is valid in the database.
   - `CUSTOM` and `NO_AUTHORITY` are choices in the form, not values to save. Use the typed text, or null.
   - Finishing twice, or trying again after an error, must not create copies.
2. **Endless jumping after set-up.** `OnboardingGuard` remembers "needs set-up" for 5 minutes and is not told when set-up finishes.
   Anyone who reaches the dashboard first (for example, by logging in with Google) jumps between `/dashboard` and `/onboarding`.
   A test on `main` counted 115 jumps in 6 seconds. Clear the remembered answer when set-up finishes, for tutors too.
3. **Unfinished exam profiles.** One with only a name has no questions or topics. Mark it "Not finished" and do not let an exam be made from it.
4. **Google sign-up ignores the role.** `handleGoogleSignIn` does not pass `selectedRole`, and `handle_new_user_signup` falls back to
   student. It also reads `first_name`, which Google does not send, so the name is blank. Do not let the browser grant itself a role on an existing account.
5. **Exam boards for each country.** Set-up follows the curriculum, through `boardChoices`. The rest of the site does not always:
   - `EditSubjectModal` lists every board, whatever the curriculum.
   - `getRegionBoards` returns every board when no curriculum is chosen.
   - Changing the curriculum in Settings leaves old boards on saved subjects. Ask before clearing them.
   - IB is missing for most countries and Cambridge International appears only for the UK. Both are used around the world.
6. **Use each subject's own board and level** when making exams and quizzes, before the account's defaults. Check that the chosen exam language is used too.
7. **Tutor steps** still have the old design. They have not been drawn yet.
