# Fix plan for Codex: History assessment read and Maths tier check

## What happened (from today's build attempts on prydin12345@gmail.com)

### 1. AQA A-level History: no papers found
- Three History builds (20:42, 21:02, 21:03 UTC) all ended with zero assessment choices and the question "What is the assessment name shown in your syllabus?"
- The two later ones also said: "The source has AS/A-level assessment rows that could not be safely separated."
- Cause: the AQA History specification (7041 AS / 7042 A-level, v1.6) is one combined AS and A-level document. It shows the AS and A-level assessment details side by side. The safety check in `supabase/functions/_shared/profile-document-index.ts` (`adjacentQualificationColumns`, plus the row check around line 255) sees AS and A-level headings next to each other with "Component 1/2/3" text after them. It then marks the whole document as unsafe and throws away every assessment row, A-level ones included. No choices are left, so nothing can be filled in automatically.
- Second issue: AQA History components are lettered options (Component 1 = Breadth study 1A–1L, Component 2 = Depth study 2A–2T, Component 3 = Historical investigation, NEA). Each option has its own code and title, such as "1C The Tudors: England, 1485–1603". The choice builder only recognises "Paper/Unit/Component N". Even after a successful split, it would not offer the option the student actually sits.
- Also, the course code was never picked up. The identity stayed "A-level History" instead of 7042.

### 2. Pearson Edexcel A-level Maths: "could not verify the assessment tier"
- In the 21:04 job, the identity was read correctly (Pearson Edexcel, A-level, Paper 1 — Pure Mathematics 1, Issue 4), but `tier` was null.
- `evidenceSourceQuestions` in `supabase/functions/_shared/profile-builder-jobs.ts` (~line 802) blocks every full mock whose tier is null. It asks for a source that "confirms the course is untiered".
- UK A-levels and AS levels are never tiered, so specifications almost never say "untiered". That evidence can never be found, so this message appears for every A-level full mock. The exceptions are courses with a hard-coded catalogue entry, such as Biology. Business worked only because its saved choices already carried `tier: not_tiered`.
- Here too, the course code 9MA0 is on page 1, but the identity kept "A-level Mathematics" as the course.

## Fixes

### Fix A: tier rule for qualifications that are never tiered
1. Add a small shared rule, for example `_shared/tier-policy.ts`: `inherentTier({ country, educationSystem, qualification })` returns `not_tiered` for UK/GB A-level and AS (and any similar entries Codex confirms, such as IB, Scottish Higher or Advanced Higher). Otherwise it returns null.
2. In the identity step and in `evidenceSourceQuestions`, when `facts.tier` is null and `inherentTier` returns `not_tiered`, record tier as `not_tiered` with provenance `qualification_rule`, not as a quoted source claim. Do not raise the tier question in that case.
3. Keep the existing behaviour for tiered qualifications (GCSE, IGCSE and others): tier still has to be proven by the source or chosen by the user.
4. If the source contradicts the rule (it states Foundation/Higher), keep it as a conflict and ask the user.
5. Tests: Edexcel 9MA0 Paper 1 full mock with no tier text reaches Review with no tier question. GCSE Maths with no tier text still asks. An A-level source that mentions Higher raises a conflict.

### Fix B: split combined AS/A-level documents instead of rejecting them
1. In `profile-document-index.ts`, change `adjacentQualificationColumns` and the row check. When AS and A-level details sit side by side, try to separate them by column first. The page text has layout gaps and the column order follows the headings, and the existing two-column quote matching from earlier fixes can be reused. Keep only the fragments for the chosen qualification.
2. Reject the document only when a fragment really holds mixed rows that cannot be assigned. Even then, keep every row that was clearly assigned, rather than throwing everything away.
3. When the AS/A-level split fails, still use the course code to work out the qualification (7041 = AS, 7042 = A-level, and the same pattern for other boards: Edexcel 8xx0 = AS, 9xx0 = A-level; OCR H0xx = AS, H4xx = A-level). Only that qualification's rows should be offered.
4. Tests: an offline fixture built from the AQA 7041/7042 overview pages gives three A-level component choices and no AS choices. Choosing AS gives the two AS components.

### Fix C: options inside a component (History, English Literature, RS and similar)
1. Extend choice detection to "Component N" followed by lettered options (`1A`, `2T`, etc.) with titles. Model each one as `kind: "option"` under its parent component.
2. In the Assessment step, the student picks the component, then the option, both in the same step. Store the component code as well as the option code/title (for example "7042/1C"), keeping the option title separate from the code.
3. For NEA/coursework components (History Component 3), show them as not suitable for exam generation, or hide them for full mocks.
4. Topic reading then targets only the chosen option's content pages.
5. Tests: the AQA History fixture offers Component 1 with its options, and choosing 1C limits topics to the Tudors content.

### Fix D: course code in the first (identity) scan
1. In the identity scan, take the course code from the cover or title page pattern (for example "Mathematics (9MA0)" or "7041 7042") and save it as `identity.course`, keeping the friendly course name in a separate field.
2. Use it for qualification scoping (Fix B) and for prefilling paper codes (9MA0/01).
3. Tests: Edexcel Maths gives course 9MA0 and paper code 9MA0/01. AQA History gives 7042.

### Fix E: clearer messages
- When the document is combined and only partly separated, tell the student which qualification was used, rather than asking for an "assessment overview".
- Never show the tier question for qualifications covered by Fix A.

## Order and deployment
1. Fix A first: small and quick, and it unblocks all A-level full mocks.
2. Fix D, then Fix B, then Fix C.
3. Offline tests only, with simulated AI replies. No paid AI, no live-profile edits.
4. Deploy `profile-builder` and `extract-exam-questions` from the merged commit, then rebuild the preview. No migration is expected.

## Technical notes
- Evidence from `profile_builder_jobs.checkpoint`: History `needs` = AS/A-level separation message, `assessmentChoices` = []. Maths `identity.tier` = null, `missingItems[0]` = tier source question.
- The relevant code is in `_shared/profile-document-index.ts` (lines ~133–280) and `_shared/profile-builder-jobs.ts` (`evidenceSourceQuestions`, `unknownTierPracticeAvailable`).
- Keep the source-evidence safeguards: rule-based tier must carry its own provenance label and never pretend to be a quote.
