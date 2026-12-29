# Log in, create an account and set up

The new log in, sign-up and three-step set-up screens. Set-up now goes subjects, exam names, summary.
The two database migrations below are required for setup and Google sign-up.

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
- Step 1 saves provisional subjects. Finishing saves colours, boards, levels and named exam profiles together with the completion flag. Retries preserve existing profiles and skip duplicate names.
- Curriculum and language are saved after step 2, as before. The account has room for one board and one level, so each is
  filled in only when every subject shares it.
- Country of residence is no longer asked during set-up. It is still in Settings.
- `GoalsForm` and `SubjectsSelection` were removed. `ProfileSetupStep` is no longer used, but `international-study-defaults.test.tsx` still tests it.

- Students, teachers and tutors clear the onboarding guard when they finish. Password reset and email confirmation remain unchanged.
- Name-only profiles show **Not finished** until the learner adds topics or a paper layout. Both the chooser and the generation service check readiness.
- Google sign-up reads the name from the provider. A one-use registration created by the new-user trigger permits a student, teacher or tutor choice. A delayed completion after 15 minutes defaults to student. Existing accounts have no registration to consume.
- The curriculum filters the available boards. A change in Settings asks before clearing conflicting subject boards. Saved exam profiles retain their own identity.
- Reviewed paper rules take precedence. Otherwise new attempts use the subject before the account defaults, and keep the chosen language for generation, repair and feedback.

## Release

Apply `20261230010000_subject_setup.sql` followed by `20261230020000_google_signup.sql` before testing new sign-ups or setup. Both files are in `supabase/migrations/`.

Deploy `upload-exam`, `extract-exam-questions`, `regenerate-question`, `generate-practice-questions`, `get-practice-questions`, `grade-practice-question` and `submit-exam`.

Run `npm run check`. The setup database tests use local PostgreSQL fixtures. Hosted Google redirects, provider name fields and deployed database permissions still need a preview smoke test with disposable accounts.
