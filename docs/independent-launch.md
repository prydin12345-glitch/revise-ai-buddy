# UK independent revision • release notes and verification

**Keep public access to minors on hold.** This change narrows the product and leaves legal, provider and safeguarding decisions open. No payment, price, AI model, marking rule, entitlement based on balance or new mandatory model call is part of this release.

## What students can use

| Page | Behaviour and main files |
| --- | --- |
| Home, Pricing, Auth | `index.html`, `LandingPage`, `landing/exam-examples`, `Pricing`, `Auth` and `CookieConsent` describe selected UK revision, remove plan and class marketing and restrict signup to students. Pricing redirects home. No waitlist submission. |
| Onboarding | `Onboarding`, `SubjectPicker` and `ExamNames` offer UK subjects and levels, then only matching boards. Students set up a reviewed paper later in My Subjects. Selecting a subject does not certify a paper. |
| My Subjects and Settings | `AddSubjectModal`, `EditSubjectModal`, `StudyDefaultsFields`, `ExamBoardList` and `AccountSection` restrict new setup. Residence stays independent. Custom subject creation and renaming are paused. Previous study settings can be unavailable. No automatic conversion of subjects, profiles or attempts. |
| Profiles | `ExamProfileModal` opens `ReviewedProfile` for public users. The existing builder proposes and saves an unchanged approved preset or validates an AI proposal against registered facts. The full editor and document reader remain behind grants. `ExamProfileCard`, `ExamProfileRow` and `ProfileDetail` label unavailable profiles and retain history. |
| Create Mock Exam | `SubjectSelector`, `CurriculumPromptModal`, `CreateExam` and `ReviewQuestions` require an eligible profile and preserve the order, locked structure, timing, topics, difficulty, review and fresh generation. The manual, original-file, separate resource-pack and unprofiled mock paths are paused. Inline planned visuals and profile booklet generation still follow the existing plan. |
| Create Practice Questions | `CreatePracticeQuestions` and `SubtopicSelector` offer standalone practice with the usual count, format, difficulty, notes and fresh option. Students can choose a reviewed profile or boardless UK topic practice. Public suggestions avoid account-wide topic lists that have no curriculum key. Neither file examples nor packs are accepted. |
| Dashboard, navigation, library and progress | `App`, `launch`, `DashboardLayout`, `MobileBottomNav`, `NotificationDropdown`, `StudentDashboardContent` and `StudentHome` gate deferred destinations including direct routes. No replacement dashboard, library or scoring model. Student history, grades, review, statistics and credit history keep their existing read and release rules. |
| Player and review | `ExamPreview`, `ExamReview`, `MarkedQuestion` and `OnDemandRationaleBox` hide chat, teacher contact and new on-demand AI explanations. Existing feedback, saved answers, optional-question choices, self-marking and credits remain. |

## Assessment boundary

`supabase/functions/_shared/launch-assessments.ts` consumes the existing UK approval ledger and registered source catalogue. `src/lib/launch-options.ts` derives UI choices. An allowed board preference alone cannot authorise a mock. The launch set at this revision has **24 approved Biology layouts** and **8 reviewed science evidence routes**.

| Evidence | Routes |
| --- | --- |
| Approved GCSE Biology, Foundation and Higher | AQA 8461 papers 1 and 2, Edexcel 1BI0 papers 1 and 2, OCR J247 first paper, OCR J257 breadth and depth, WJEC 3400 units 1 and 2 |
| Approved A-level Biology | AQA 7402 papers 1–3, OCR H420 papers 1–3 |
| Reviewed GCSE facts, AI layout still requires validation | AQA Physics 8463 and Chemistry 8462, papers 1 and 2 at Foundation and Higher. The profile builder retains document links, citations, evidence version and review warnings. |

Only exact UK identities, tiers, components and versions in those records qualify. Keep pending, superseded, partial and uploaded alternatives outside the public list. To expand it, review a source, its permitted uses, identity, assessment rules and supported resources first. Add the reviewed record and regression fixtures and update the matching SQL preference guard in a new migration. Never infer coverage from a board name. GCSE Maths, History and Geography fixtures, including historical choices, are useful regressions but do not by themselves qualify those papers for public mocks. English, French and Spanish can be practised as subjects. The public interface uses English instructions and permits target-language tasks. Topic practice carries no official board claim.

## Capability inventory and server boundary

Public default is an empty grant list. Only an authorised operator in an isolated QA environment may set Auth **app metadata** `examly_qa` to an array containing the minimum necessary names. Use test accounts. Never expose a client setter. Remove the grant to revoke access and reload to refresh the shell. Staff tests use an existing authorised staff identity. Signup does not let a student promote an account.

| Grant | Internal use |
| --- | --- |
| `curriculum` | Additional curriculum combinations, manual setup and unprofiled generation. |
| `documents` | Together with curriculum, restores the full profile builder, source jobs and editor. |
| `reference` | Exam import, reference tools, analysis and legacy wizard routes. Use with curriculum for a non-profile import. |
| `resources` | Practice example files and resource packs. The separate mock pack UI requires reference as well. Its old disconnected behaviour is unchanged. |
| `classes` | Staff workspace, groups, invites, assignments and teacher threads, subject to existing roles and permissions. |
| `chat` | Tutor chat, explanation and rationale actions. |

`launch-policy.ts`, `launch-checks.ts`, `ai-request-guard.ts` and the migration enforce the boundary. Current Auth user data determines grants. New ordinary generation checks active student identity. The app scopes verified access by owner and refreshes on sign-in, token refresh and focus. Legacy draft keys are separate. Public restore clears reference state. Grade and credit history do not require a new eligible profile.

The profile handler denies unreviewed proposals, edits and resumed document jobs before provider work. Mock upload checks ownership and saved provenance, then restricts topic overrides to that paper. Saving format, extraction (including handovers) and draft publication check the protected server snapshot. Both practice HTTP aliases check the owned set before claiming a worker. Boardless practice ignores international account defaults and has a separate cache identity. Existing technical request limits can still count rejected HTTP requests. Restrictions do not stop provider work already in flight. Drain workers before enabling this release.

The migration adds restrictive RLS, storage write restrictions, live grant checks and guards for signup, Google completion, invitations and changes through setup RPCs. Preserve all earlier ownership, service-role, immutable snapshot and release checks. No backfill, bulk conversion, file cleanup or regrade. Do not remove past attempts to test the feature switches.

## Content and reporting

* The default source is original practice material. Use newly written reading passages. For literature use analysis and references to the student's own copy. A work title, word count or a historical author's date cannot approve an edition. No new edition has been cleared here. Before adding text require a documented licence or verified public-domain edition for the relevant territory and usage, including provider processing and exports. Keep URL, edition, rights basis, attribution, permitted uses, review date and content hash with the reviewed asset. Retain the existing reviewed visual library checks.
* `copyright-rules.ts`, `insert-figures.ts`, `guided-stimulus.ts`, `practice-generation.ts`, `CopyrightNotice`, `publicDomainWorks` and `literaryTextRules` separate original writing from supplied evidence. Newly generated booklet tables carry an illustrative data note. A repeated twelve-word sequence from quiz notes is a detection signal. It is no permission threshold. Similarity checks only see available inputs and cannot guarantee originality, detect every paraphrase or verify every generated attribution.
* Report suspected copying to the existing Examly contact with the paper and question number, source link and reason. Do not send student responses or copyrighted documents. Verify that mailbox is monitored before launch. Record the affected IDs privately, pause distribution, cache reuse, export and further use of the affected content pending review. If necessary withdraw the affected route. A designated reviewer checks provenance, licence and similarity, records the decision and authorises reinstatement or removal from future use. Restrict access to affected originals where required. Preserve submitted work and scores. Never rewrite a finished attempt. This is a manual incident procedure. A dedicated quarantine console is outside this release.

## Separate launch blockers

1. Obtain written confirmation of under-18 use, model and gateway terms, DPA, subprocessors, inference regions and international transfers. Decide age assurance, DPIA, privacy notices, safeguarding, reporting owners and escalation paths with qualified reviewers.
2. Review the terms, privacy text, all public claims, edition and asset rights, provider processing permissions and accessible keyboard, screen-reader and touch flows. Hiding staff tools does not establish compliance.
3. Audit account export and deletion end to end. `export-user-data` enumerates selected tables. Verify coverage for credit actions, chat, reports, profiles, answer attachments, provider logs and builder checkpoints. Verify deletion cascades, storage, queues and retention exceptions independently.
4. The reported 332 files are unverified. `cleanup-expired-files` reads at most 100 rows per primary source table, uses `neq.null` filters and does not enumerate the bucket. Check null filtering, query errors, schedule, failed removals, signed URL formats and shared references. `cleanup-deleted-content` processes an owner queue separately. Neither constitutes an orphan inventory. `scripts/independent-launch-storage-audit.sql` only counts objects, age and known references. Its dry run uses synthetic PostgreSQL fixtures. Before any separately authorised live cleanup, reconcile encoded paths, JSON and nested references, other buckets, backups and holds with owners. A missing match never authorises deletion.

## Offline verification

Use local dependencies, a synthetic user, stubbed Auth and provider fixtures, and a free port 4173. The browser script intercepts requests, rejects unexpected Edge Functions and stops before any generation. It expects Python Playwright and Chromium (override `CHROMIUM` for another executable).

```sh
EXAMLY_FIXTURE_OUT=/tmp/paper.json node_modules/.bin/vitest run --maxWorkers=1 supabase/tests/independent-launch*.test.ts
VITE_SUPABASE_URL=https://offline.invalid VITE_SUPABASE_PUBLISHABLE_KEY=offline npm run build
node_modules/.bin/vite preview --host 127.0.0.1 --port 4173
# In another shell
EXAMLY_FIXTURE_OUT=/tmp/paper.json python scripts/uk-launch-browser.py
```

The walkthrough exercises signup, onboarding, dashboard, restricted deep links, residence in France with UK study settings, reviewed profile selection and saving, the four mock steps and the quiz form. Browser results concern the real frontend with stubbed services. Handler tests independently validate approval and evidence decisions. The SQL tests use isolated PGlite tables and synthetic rows. Existing unrestricted workflow fixtures explicitly enable QA access in the test process only. Run `npm run check` for the whole repository. Test deployment-specific grants, RLS interactions, auth refresh, protected storage and release dates on an isolated staging copy before any public release.

## Deployment requirements for an authorised private preview

Keep traffic restricted during rollout. Confirm existing migration history through marked review and reports. Apply `supabase/migrations/20261231030000_independent_revision.sql` once, transactionally. Preserve existing JWT configuration. Deploy these **21** functions from the same reviewed revision, including consumers of changed shared modules.

* Profile and mock flow — `profile-builder`, `upload-exam`, `save-exam-format`, `extract-exam-questions`, `publish-exam`.
* Practice and shared booklet readers — `generate-practice-questions`, `get-practice-questions`, `generate-student-pdf`, `submit-exam`. Submission consumes the shared booklet schema. No change to grading or credit logic.
* Restricted tools — `ai-tutor-chat`, `analyze-exam`, `classify-subject`, `complete-tutor-onboarding`, `derive-exam-topics`, `explain-answer`, `extract-resource-pack`, `generate-rationale`, `generate-resource-pack`, `polish-question`, `regenerate-question`, `suggest-subject-topics`.

Check a new public fixture and a separately authorised QA fixture. Confirm no ordinary account has QA grants. Do not publish, start generation, regrade, run cleanup or enable billing as a release check. If rollback is necessary, keep access private, revert application and functions together and have the database owner review policies and signup functions before changing access. No destructive data migration is required for QA.
