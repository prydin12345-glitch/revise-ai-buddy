# Create Mock Exam — behaviour to preserve during the redesign

Checked against [main at 4b250eba](https://github.com/prydin12345-glitch/revise-ai-buddy/tree/4b250eba0c929b62520490e8aa7056f6d0eea7ef). This is the **student** flow at `/upload`. The tutor page and the separate pages under `/upload/:draftId/…` are different flows. See `src/App.tsx:124–131`.

**Claude can show a read-only cover alongside steps 1–3.** Use the form's current values and the same choice rules. An early cover is a preview of the setup. It cannot tell a student exactly what will be generated. See [the cover checklist](#read-only-cover-beside-steps-13) before reusing the component.

References below use **Page** for `src/pages/CreateExam.tsx`. Component paths start at `src/components/`. Function names such as `upload-exam` refer to `supabase/functions/upload-exam/index.ts`. Line numbers refer to the commit above. “Sent” means the browser includes the value in a request. The receiving function may still ignore or override it.

[Navigation](#navigation-and-checks) · [Drafts and links](#starting-returning-and-saving) · [Basics](#1-basics--source) · [Structure](#2-structure) · [Settings](#3-settings) · [Review](#4-review) · [Generate](#generate-exam--request-order-and-waits) · [Redesign checks](#redesign-boundary-and-regression-checks)

## Three questions answered

| Observation | Verdict and evidence |
| --- | --- |
| Resource Mode never goes with the exam | **Confirmed, unfinished integration.** Uploading or generating a pack really can store data or call AI. The page passes neither the mode nor `resourcePackId` to the exam. The server can store that ID and the non-contract path can read it. The reference assessment and the Structure insert switch are separate, working paths. Page 527–559, 654–658, 1006–1050, `upload-exam:47–49,174–179`, `extract-exam-questions:707–713`. |
| AI interpretation is never sent | **Confirmed, unfinished switch.** It starts on, changes local state and survives setup restoration. The selector only uses it as the checked value. Both positions submit the same topic strings. Page 131, 542–547, 805–817, 979–990, `practice/SubtopicSelector.tsx:507–519`. |
| Edit beside time opens Structure | **Confirmed navigation bug.** Both pencils in the details area call `editStep(1)`. Settings is index 2. The timer also has a session control in Basics for topic badges. See `wizard/ExamPaperCover.tsx:102–108`, `exam/ExamPaperDetails.tsx:24–40`, Page 1345–1473. |

These classifications describe the gap between the visible controls and the code. There is no evidence that the first two were deliberately designed as display-only controls. **Leave all three behaviours alone in a visual change.** Also flag for separate work that Notes and several custom format fields reach an endpoint but have no matching save logic.

## Navigation and checks

Keep the four IDs, order and zero-based indexes. The page owns the answers. `wizard/StepWizard.tsx:38–94,103–119,156–225,230–243` owns the current step, direction, validation message and return from editing. It mounts only the active step body. Moving between steps clears the message and scrolls to the top. The step rail only opens the current or earlier steps. Back is hidden and disabled on the first step except while editing.

| Index and step | What advances it |
| --- | --- |
| 0 · `basics` · Basics & source | Next checks trimmed name, known duplicate, then subject, stopping at the first error. No file, topic, pack or notes check. Page 889–898. |
| 1 · `structure` · Structure | Next has no validator. Input minimums do not reconcile the counts or block navigation. Page 1090–1095, 1341–1345. |
| 2 · `settings` · Settings | Next requires an effective level, nonblank custom text if the raw selection is Other, and positive minutes if timed. Page 1345–1354. |
| 3 · `review` · Review | Generate exam runs `handleGenerate`. Disabled while generating, without a subject or effective level, or for a known duplicate. No automatic rerun of all earlier validators. Page 877–888, 1480–1510. |

Next and **Save changes** run the current step's validator and show an inline alert on failure. Back skips validation. A Review pencil sets a return flag. Save changes jumps directly back to Review. **Cancel also returns to Review and does not roll edits back.** Typing already changed page state. The rail does not set the edit flag. Keep the Review-only context and button semantics.

## Starting, returning and saving

- **Links.** `/upload` starts blank. `?subject=History` uses the normal subject handler. With `subject` and `profileId` in either order, wait for a matching profile in that subject, select it once and close the prompt. A profile ID alone does nothing. A missing match stays pending. A restored matching profile keeps its edited time. Do not repeatedly apply links on render. Page 392–412, `src/pages/MyExams.tsx:353`, `src/pages/ProfileDetail.tsx:238`.
- **Setup draft.** The key is `examly:setup:v1:<owner>:create-exam:<searchParams.toString()>` in this tab's session storage. Parameter order matters to that key. The hook waits for the workspace owner, checks version, shape, owner, item and 24-hour age, and protects edits made during initial loading. A nonblank name, nonblank notes or any subject makes it dirty. It saves after 400 ms, flushes on page hide/cleanup and pauses during generation. See Page 805–865, `src/hooks/use-setup-draft.ts:8–59`, `src/lib/setup-draft.ts:3–42`.
- Keep the exact allowlist and restore setters at Page 807–859, including old fields, profile copies, active and manual topics, difficulty, timer and derived topic list. Older drafts may lack a difficulty override. Restore rechecks the name. Files, resource mode/pack, wizard step, unlocked state, pop-ups, in-flight promises and generated draft ID are outside that list. Reload starts at Basics, with a real profile locked again. Setup storage cannot resume a server job.
- **Notice** above the wizard starts hidden. Saving, saved, restored and storage error messages are local. Restored asks for attachments again. Retry appears on error. Discard draft requires confirmation in the browser. Confirm clears storage and restores initial allowlisted values, cancel keeps them. It does not delete an uploaded exam. See `shared/SetupDraftNotice.tsx:6–13`. The completion rules below determine when the page clears a draft automatically.

## 1. Basics & source

### Name, subject and identity

| Control | Initial state, actions and effect |
| --- | --- |
| Exam name | Empty first textbox, ID `exam-name`. Typing rechecks the name and clears the required error once nonblank. The current user's exam titles are checked after 400 ms, case-insensitively, with literal comparison. A duplicate shows two suggestion buttons, “(2)” and today's date. Each replaces and rechecks the name. Pending checks and lookup errors do not disable Next. The actual value is sent as `fileName`, even without a file. Page 904–935, `src/hooks/useExamNameValidator.ts:28–62`. |
| Subject menu and search | Empty. Search filters My Subjects and the remaining Standard Subjects. Saved subjects have priority. Selecting sends the **subject name** into `subjectId`. Add Custom Subject replaces the menu with an empty input. Add or Enter commits a trimmed, nonempty name. Search and uncommitted text stay local. Page 936–945, `dashboard/SubjectSelector.tsx:36–70,82–199`. |
| Palette popover | Starts blue. A selection uses a saved non-default colour or a random preset when lookup returns the default blue. Preset buttons, native colour picker and hex input change the accent. With a subject they also save immediately. Generate saves it again. This can create a subject or update colours on goals, tasks and weekly statistics. Colour is absent from question prompts. Page 108–115, 246–254, 321–337, 506–509, `dashboard/SubjectSelector.tsx:71–80,201–245`, `src/hooks/useUserSubjects.ts:81–168`. |

**Changing subject** clears the selected profile, difficulty override, profile limit and profile topic arrays, manual board and manual level. It resets timing only when leaving a selection. It does **not** comprehensively reset manual subtopics, copied advanced fields, counts, original-format switch, notes or attachments. Avoid changing those lifetimes inadvertently. The prompt opens if, at selection time, the subject has at least one profile or more than one master topic. The lookups match names case-insensitively. Page 321–348, `src/hooks/useSubjectProfiles.ts:112–148`.

**Board, course and language** have no separate pickers here. The first resolver prefers profile board, compatible subject board, compatible manual board, then compatible account preference. Level uses profile, explicit manual value, subject, account. The second resolver gets those results plus preference fallbacks. A valid template can supply its own organisation, qualification, component and assessment tier. The level dropdown and the resolved qualification can therefore differ. The server re-reads the owned profile, checks readiness, validates tier and freezes the attempt's context. Saved templates and paper contracts have their own language rules. Other attempts can use the account language. Do not derive these from a badge, browser locale or residence. Page 286–306, `src/lib/generation-defaults.ts:9–27`, `src/lib/profile-context.ts:83–151`, `supabase/functions/_shared/profile-context.ts:76–169`.

### “Use Your Custom Curriculum?” dialog

Initially closed. See Page 350–390, 414–446, 1650–1666 and `exam/CurriculumPromptModal.tsx:32–175`. The profile list's local open state starts from whether there are no master topics **at mount** and can persist between openings.

| Choice | Effect on this paper |
| --- | --- |
| Practice All Saved Topics | Offered for one or more master topics inside the dialog. Copies the subject's manual master topic strings, activates all, sets the internal value `all_topics`, clears difficulty override and starts the standard timer. No profile UUID, locked layout or new count. It keeps the current format controls. |
| Use Exam Profile, profile row, ← Back | With profiles, expand the list if collapsed. Back collapses it when master topics exist. With none saved there is an explanatory message. Rows show name, topics and maximum questions. “Not finished” rows are disabled. Choosing a ready row closes the dialog and loads the settings below. |
| Standard Mode, close, Escape or dismiss | Close the prompt. Standard Mode has no separate request value. After normal subject selection the student is left with manual topics and the current format defaults. It does not force a particular question bank. |

A real profile with a saved layout but no topics can still be selected. In that case neither the topic badge nor the manual selector appears. A real profile sets the UUID, maximum and current question count, all topics active, timer, available educational tier and the advanced values listed in the format request below. It forces original structure off, sets MCQ from the saved count, and copies graph/table flags. A different selection clears the difficulty override and re-locks structure. The saved profile itself is unchanged.

### Profile badge and Session popover

Shown only for a selection with nonempty profile topics. A real profile can also show an approval, origin or custom status. The star's explanation refers to Examly approval only. All Saved Topics has no profile approval. Page 949–974, `profiles/ExamlyApprovalBadge.tsx:10–71`, `exam/CurriculumTopicBadge.tsx:54–100,107–255`.

- **Topic chips** start active. Tap to exclude or restore. The last active topic cannot be removed and a warning appears at one. Display aliases are for reading only. The callback sends the original strings in order. The page keeps the active array, but the badge also keeps local exclusions. This page does not pass `selectedTopics`. After a remount the chips can look reset even when the page still holds a subset.
- **Session** opens an initially closed popover. Its dot reflects local exclusions, a local count override or changed time. A reminder appears once per editing episode. The Questions slider starts at the current count, steps by one from 1 to the saved limit or 30, and updates `totalQuestions`. Only the custom format request uses that number directly. A locked profile still sends its saved split. A frozen plan can also replace the submitted topic subset.
- **Time limit (minutes)** shares Settings' enabled flag and duration. Empty restores the profile limit, turns timing off for a profile without one, or restores 60 for All Saved Topics. Typing updates immediately. Blur drops temporary text. Below three minutes per active topic a suggestion appears, without blocking. There is no session level editor.
- **Reset to profile defaults** appears for overrides. It restores all topics and starting time, clears local overrides and closes the popover. It passes the current `questionCount` prop back, which may already contain the edited number. **Remove** clears profile copies and topics, resets difficulty and returns timing to 60 minutes on. It leaves the current total and format switches in place.

### Manual topics, notes and reference file

| Control | Initial state, actions and effect |
| --- | --- |
| Select Subtopics | Only with a subject and no selection. Empty and closed initially. Combines saved master topics, matching or unscoped board/level database entries and local suggestions. Search filters the list. Click an option to toggle it, use Enter or the no-match Add button for trimmed custom text, or remove a chip with ×. Empty is allowed. Selected strings go to upload. The literary copyright notice is informational. This page supplies no scan results or board-detection badge. Page 979–991, `practice/SubtopicSelector.tsx:365–455,464–520,564–660`, `shared/CopyrightNotice.tsx:9–24`. |
| AI interpretation | On by default, beside manual topics only. Saved locally, no request effect. |
| Notes (Optional) | Empty. Counter warns above 1,000 characters. Blur checks immediately, then edits are checked after 300 ms. Examples starts collapsed. Each example replaces the text. Reset appears when populated and clears it. Warnings and blocked reasons are informational here. The page sends raw nonempty notes and displays them on Review. `upload-exam` does not read or save them. Page 541, 996–1004, `ui/notes-input.tsx:44–94,100–211`, `src/lib/notes-sanitizer.ts:26,178–180`, `upload-exam:39–58,161–184`. |
| Import Reference Assessment | Optional, initially empty. Opens hidden `exam-file` for PDF, DOCX or DOC. First file replaces the button with its name and × to clear. Only sent on Generate. The reader tries PDF text then UTF-8 decoding, so the picker alone does not establish Word support. No visible specification-file picker. Keep the hidden input ID and the separate resource upload ID `resource-file-input` (`practice/ResourcePackUploader.tsx:239–254`). Page 234–244, 1052–1086, `extract-exam-questions:1747–1766`. |

### Resource Mode and its separate controls

The three mode buttons are always available, initially **Standalone Questions** (`none`). Choosing it clears the local pack. Switching directly between the other two modes does not clear an existing pack. Neither mode blocks Next. All controls below affect only the separate resource workflow. See Page 198–200, 1006–1050 and `practice/ResourceModeSelector.tsx:15–55`.

- **Upload Insert/Resources** (`uploaded`) shows Click to upload Insert PDF when empty. On selection it checks PDF MIME type, at most 20 MiB, subject and sign-in. It immediately uploads to `exam-files` and creates a pending `resource_packs` record, with up to three attempts on network errors. This page passes no board or level to that uploader. While uploading, file removal is hidden. The local × clears the file when available. With a current pack, Clear removes the local selection but stays in upload mode. The pending message promises later extraction, but this page never links the pack. See `practice/ResourcePackUploader.tsx:42–110,129–170,174–279`.
- **AI-Generated Resources** (`ai_generated`) waits for the subject category. Default Other. A saved uncategorised subject can trigger `classify-subject` and a category write just by mounting this component. **Wrong? Change it** opens a category list before the first successful pack and updates the saved category. A category change resets source type, length and extra choices. After success the change link disappears. See `src/hooks/useSubjectCategory.ts:32–115` and `practice/AIResourceGenerator.tsx:26–76,133–190`.
- **Type** starts at the category's first option. **Theme/context** starts blank. **Generate Resource** is disabled for blank trimmed input or while generating. It checks sign-in and calls `generate-resource-pack` with subject ID, category, theme as `topic`, effective level, empty subtopics, count, type, applicable length/numbering and extra fields. No board is supplied here. A success sets the preview, failure shows a toast. See `practice/AIResourceGenerator.tsx:78–131,191–316`. Do not mount this behind a hidden preview or trigger it from Next.
- **Resource Pack Preview** appears for any pack. Pending or empty shows no extracted items. Items use display order, first expanded, with individual expand/collapse buttons. Preview Clear resets both pack and mode. Clearing does not delete stored files or rows. See `practice/ResourcePackPreview.tsx:67–112,156–197`.

The extra resource selectors come from `practice/resource-configs.ts`. Preserve the option lists there. Counts default to 1 if no count field exists.

| Category and lines | First type and required text | Other visible controls and defaults |
| --- | --- | --- |
| English Language 26–49, Literature 50–70 | 21st century fiction / prose extract, theme or scenario / focus | Short, medium (default), long. Line Numbering on means every 5 lines, off means every line. |
| Mathematics 71–107 | Data set, mathematical context | Data Format small or medium, starts small. Count 1–2, starts 1. |
| Geography 108–148 | Urban case study, case study focus | Table style simple (default), complex or percentage change. Count 1–3, starts 2. |
| History 149–190 | Primary source, historical period and event | Time Period starts 20th Century. Count 1–3, starts 2. |
| Business 191–218, Psychology 310–337 | Case study / study summary, case study / topic focus | Count 1–3, starts 2. |
| Biology 219–256, Chemistry 257–296, Physics 297–309 | Scientific article / experiment data / experiment data, topic or experiment focus | Data Format starts results table. Count 1–3, starts 2. Physics inherits Chemistry's extra controls. |
| Other categories 338–412 | Text extract, topic | Count 1–5, starts 3. Includes computer science, sociology, art/design, music and physical education. |

## 2. Structure

A real profile is any selected value except `all_topics`. It remains a real profile after unlocking. Page 274–284, 1090–1167, 1269–1338, 1617–1648.

| Control | Default, visibility and effect |
| --- | --- |
| Locked by Profile → Unlock | Only a locked real profile. The confirmation starts closed. Cancel keeps the lock. Unlock for this exam sets original off, seeds MCQ from the saved split if either count exists, and enables editing. It does **not** copy the profile's mark distribution into the four count boxes or detach the profile. |
| Unlocked for this exam → Re-lock | Only an unlocked real profile. Restores the locked request branch without discarding edited values. A change of selected profile resets unlock. No lock controls for Standard or All Saved Topics. |
| Use Original Structure and info tooltip | Initially on, switched off by profile selection. Disabled when locked. Tooltip describes generating new wording while preserving structure. The flag goes to format save. A readable reference can guide structure. Neither an upload nor an exact replica is guaranteed. |
| Structure defined by profile | Read-only whenever the real row exists, even while unlocked. Shows saved written count or AI decides, MCQs or None, standalone/sub-parts/mixed, calculator policy, extended marks if enabled and positive distribution entries if present. Edit profile in My Subjects leaves for `/my-subjects`. It does not save the session into that profile. |

**Custom Exam Structure** appears only when original is off and structure is unlocked or there is no real profile. Page 1165–1267. All numbers use integer parsing with blank/invalid mapped to zero.

| Field | Initial value and use |
| --- | --- |
| Total Number of Questions | 20, minimum 1. Shared with profile count and Session slider. Sent as `totalQuestions`. Can become a written count on the server. |
| 1-Mark, 2-Mark, 4-Mark, Extended (6–10 marks) | Four independent counts, each 5, minimum 0. Sent as `oneMarkCount`, `twoMarkCount`, `fourMarkCount`, `extendedCount`. No corresponding columns populated by this handler. |
| Topic Weighting (Optional) | Empty free text. Sent as `topicWeighting`, ignored by format save. |
| Include Multiple-Choice Section | Off initially. Sent as `includeMCQ`, affects cover wording but does not create a saved MCQ count. The locked branch uses the profile's actual counts. |
| Include resource insert | On initially. Visible here only if the subject contains geograph, history, environment, earth science or english, ignoring case. Extraction always receives the subject match AND the stored switch, even when hidden. English forces an insert on the older route. Generic templates use planned resources instead. Page 183–191, 654–658, `extract-exam-questions:552–569,1650–1668`. |

There are no separate graph, table or diagram switches here. Some similarly named state is retained for drafts. The locked request uses profile metadata. The custom branch omits it. See Page 585–639 and `save-exam-format:61–135`.

## 3. Settings

- **Educational Level** starts from the resolved level or blank. Board-specific options include the current value plus Other (Custom). The text input starts blank and appears for raw `educationalTier === "other"`. Its trimmed value supplies the effective custom level. “Set by Profile” dims and pointer-locks the block when a selection and copied profile level exist. This uses CSS, not a disabled Select. Unlocking Structure does not unlock level. Page 293–303, 1357–1392.
- **Difficulty progression** starts automatic. The label is Follow the paper design or a recognised non-ascending locked profile default. Options are build up across paper, build up within sections, hardest first, mix, or similar throughout. Automatic clears the override. A required source pattern forces and disables the control, even after unlock. The server gives a required rule priority, preserves a resumed design, then considers the override, saved preference and paper design. A legacy ascending default is different from an explicit choice. Page 305–306, 639, 1394–1395, `exam/DifficultyProgression.tsx:6–40`, `supabase/functions/_shared/paper-design.ts:75–94`.
- **Enable Timer** starts on at 60 minutes without a profile. A real profile with positive minutes starts on at that length. Otherwise it starts off with 60 held for enabling. Info explains the countdown. Off hides Duration and retains its current number. A real profile with no saved limit shows the no-limit note while off. The timer stays editable with locked structure. **Duration (minutes)** takes an integer, minimum 1. Clearing stores zero and displays blank. Blur normalises leading zeros. A positive value clears the duration error. Settings and Session share `duration` and `timerEnabled`. The draft's `timerDuration` and `sessionTimeLimitOverride` do not drive the request. Page 308–318, 967–971, 1397–1474, `src/lib/exam-timer-defaults.ts:3–17`.

## 4. Review

Only this step shows the exam-generation credit quote, editable front cover and final Generate action. Page 1480–1509. The cover reads props and has no save operation. Keep Examly as the masthead, the board as “Modelled on … style” or generic, and the level label when known. The title pencil **Edit name, subject and board** returns to Basics, where there is no manual board picker. The questions/time pencil **Edit structure and timing** and the instruction pencil **Edit structure** both return to Structure. **Edit topics** appears for a nonempty topic list and **Edit notes** for nonblank notes. Both return to Basics. None currently goes straight to Settings. See `wizard/ExamPaperCover.tsx:8–10,35–57,86–142`.

### Read-only cover beside steps 1–3

Safe as a second **presentation** of the same props at Page 1487–1505. Render just one cover at a time. Keep Review editable. Outside Review omit the pencils, their focus targets and the hover-to-edit instruction. Rendering the existing component unchanged leaves visible buttons whose context callback does nothing. Reuse `exam/ExamPaperDetails.tsx:15–65` without its optional edit slots. Do not mount a second wizard, quote, uploader, topic picker or timer. Do not run validation, detection, upload or generation to fill gaps.

| Value | When to use a placeholder or qualify it |
| --- | --- |
| Subject, title and spine | Initially “Subject”, “Untitled exam” and default blue. Names can still be invalid or under duplicate check. Custom subjects only exist after Add/Enter. Saved colour may arrive later. |
| Board, component and assessment tier | While subjects, preferences or the linked row load, fallback board or generic can be temporary. Component and tier can be absent. Keep custom authority names, distinguish Untiered from unknown, and never infer tier from the level. Page 290–306, 1492, `src/lib/board-scrubber.ts:66–74`. |
| Level | Uses copied profile level or effective level, humanised by Page 258–272. “Not set” is hidden. A copied value can linger after subject changes. Other may be awaiting text. The resolved template qualification can differ. |
| Questions, MCQs, structure | Initially 20, original on and MCQ off, even without a reference. Profile counts, Session edits and custom totals are provisional. Original detection, fallback counts or a frozen plan can supersede them. Do not promise actual generated counts, exact mix or an original file match. A custom count of zero renders a dash. |
| Choices, section instructions and marks | Use `coverChoices(generationContext.profileTemplate)` exactly. A verified optional plan shows required out of offered parent questions, achievable marks and section rules. An inconsistent choice snapshot shows a dash and a check-the-paper warning. A null result normally shows the ordinary count, MCQ/structure wording and answer-all instruction, without a total mark figure. While a linked profile is unresolved, withhold definitive instructions. Never sum all alternatives or infer marks from the four boxes. See `src/lib/exam-cover-choices.ts:6–33`, `exam/ExamPaperDetails.tsx:18–61`. |
| Time | Current on/off and minutes, including edits from Basics. A blank enabled duration would show 0 min before validation. Profile loading and the server timing exceptions below can change it. Off means None. |
| Topics and notes | Use active topic strings for a selection with a nonempty active list, otherwise manual strings. They can differ from badge aliases or the final plan. Omit empty sections. File-derived topics are unavailable until **after** Generate. Notes appear on the cover but do not reach the question prompt. |
| Other details | The cover has no source filename, resource pack, approval, difficulty, calculator summary, credit balance, generated questions or real progress. Keep the quote separate. Do not invent missing values. |

## Generate exam — request order and waits

Everything below starts from the Review action. A setup draft in session storage and the server's `draftId` are different things. **Do not parallelise, repeat or move these calls into rendering.**

### 1. Validate and save the subject

Page 448–524 checks in order for a selected real profile whose row has not loaded, a configuration error, blank name, missing subject, missing effective level, blank Other text and invalid enabled timer. Each stops with a toast. Name and duration can also set field errors. Duplicate prevention is on the button. A name-only row is unfinished if it has no nonblank topic and neither a template nor a blueprint, even if numeric defaults exist. See `supabase/functions/_shared/profile-readiness.ts:1–13`.

The page awaits `saveOrUpdateSubject(subjectId, subjectColor)` before setting `generating`. This save is outside the generation try/catch and before the busy lock. Don't add another submit path. The button changes to Generating… and the building overlay mounts.

### 2. Upload and create a draft

Page 525–564 calls `uploadExam(formData)` once. `src/lib/upload-exam.ts:4–18` invokes `upload-exam` and preserves specific HTTP 422 profile guidance. Multipart fields are appended in this order.

| Field | When and what |
| --- | --- |
| `file` | Only the reference assessment if attached. |
| `subjectId`, `fileName` | Always, subject name and exam name respectively. |
| `educationalTier`, `examBoard` | Each only if nonempty, from the resolved generation context. |
| `qualificationLevel` | Only if truthy. Starts empty and has no visible input. The receiver would prefer it over educationalTier. |
| `assessmentTier`, `notes` | Each only if truthy. Tier is checked server-side. Notes are not read. |
| `curriculumTopics` | JSON string of the nonempty active profile topic array, otherwise nonempty manual subtopics, otherwise omitted. |
| `profileName`, then `profileId` | With a selection, send row name or “All Saved Topics”. Only real selections send an ID, even after unlock. Upload uses the owned row for identity and ignores the name field. |

No `specFile`, `resourcePackId`, AI interpretation, structure-mode fields or session overrides travel as separate upload fields. The endpoint authenticates, handles the reference file, resolves the profile, creates a draft exam and saves trimmed, deduplicated topic rows to `exam_specifications`. Topic insert errors are logged without aborting. The page waits for `{ draftId, hasQuestionChoices }` and only treats literal true as a choice paper. See `upload-exam:39–106,132–198,227–245`.

### 3. Check topics when scope is missing

Page 566–583 calls `derive-exam-topics` with `{ draftId }` **only when there is no selection and no manual subtopic**. It calls even without a file. The authorised endpoint returns an empty list for missing text or fewer than 200 characters. It can otherwise ask AI for candidate topics. Empty results or errors continue without confirmed topics. See `derive-exam-topics:37–97`.

A nonempty list hides the building screen and **pauses the same Generate call** on a promise. In “We detected these topics from your paper”, × removes a topic. Enter adds trimmed, nonempty, exact-unique text and clears the input. The list may be empty. **Skip** resolves null. **Use these topics** resolves the list or null when empty. The controlled alert has no general close action. Both buttons hide it, resolve once and clear the resolver. Do not allow dismissal that strands this wait. Only the extraction request uses this confirmation. Page 1513–1526, 1667–1703.

### 4. Save format and timer, in sequence

First await `save-exam-format` with `{ draftId, format }`. Page 585–645 builds exactly one branch.

- **Locked real profile** sends `useOriginal: false`, `difficulty: "profile_locked"`, effective `educationalTier`, resolved `assessmentTier`, and three objects with `count` and `marksEach`. `mcq` uses saved MCQ count or 0 at 1 mark, `shortAnswer` uses written count or 0 at 3 marks, `longForm` uses 0 at 0. These are format values, not a calculation of achievable marks. There is no slider total in this branch.
- Its `profileMetadata` contains `assessmentTier`, `studiedTexts`, `paperBlueprint`, `questionStructure`, `parentQuestionCount`, `maxPartsPerQuestion`, `difficultyProgression`, `calculatorPolicy`, `markDistribution`, `includeExtended`, `extendedMarks`, `structurePreset`, `mcqPosition`, `mcqOptionsCount`, `includeGraphs` and `includeTables`. Texts and blueprint come from the row. Most copied fields default to null, options to 4 and graph/table metadata to false on selection. Calculator uses the profile policy helper. Page 366–387, 601–620.
- **Standard, All Saved Topics or unlocked real profile** sends `useOriginal`, effective `educationalTier` and resolved `assessmentTier`. Only when original is off does it add `totalQuestions`, `oneMarkCount`, `twoMarkCount`, `fourMarkCount`, `extendedCount`, `topicWeighting` and `includeMCQ`. No profile metadata in this branch.
- **Either branch** adds top-level `difficultyProgressionOverride` only for an explicit override without a required pattern.

The receiver checks ownership, trusts the saved assessment tier, normalises the blueprint and progressions and upserts `exam_format`. It derives counts from the split or uses a custom total as a short-answer count. It does not map the four custom buckets, weighting or MCQ boolean to the stored split. Some contract papers replace format fields from the plan. See `save-exam-format:35–147`.

Next await `save-exam-timer` with `{ draftId, enabled: timerEnabled, duration }` even when off. Off stores null minutes. When enabled, the frozen plan duration takes precedence if available for Pearson A-level Biology B or OCR A-level Biology paper 3. Other papers use the entered minutes. Either format or timer invocation error stops the sequence. Page 647–653, `save-exam-timer:32–85`.

### 5. Start extraction and wait for the server

Page 654–736 invokes `extract-exam-questions` with `draftId`, `includeInsert: subjectSupportsInsert && includeInsert` and only a non-null confirmed list as `curriculumTopics`. The response acknowledges processing. The worker runs in the background. It can resume from checkpoints without another student submission. See `extract-exam-questions:409–454,468–495`.

- The worker reads saved context, format, specifications and optional reference text. Stored topics normally win over the derived list. Without a split it can use a count hint such as “12Q” in the title or at least eight questions based on topic count. A template or other contract-only plan sets its own parent count, part mix, topics and resources. **Unlock changes the format request, not the frozen plan.** See `extract-exam-questions:518–565,651–657,707–772,783–858,1747–1766`.
- **Building your paper** covers setup calls as well as extraction and normal auto-publication. It shows title or subject, available board/tier/count tags, a document step only for a reference file, descriptive stages, elapsed time and rotating tips. It has no cancel or percentage. Elapsed time updates every second and tips change every nine seconds. The page cycles messages every four seconds and passes 300 seconds, but the component does not display those as progress. Its timer restarts on remount after the topic dialog. See Page 511–523, 1513–1526 and `exam/GenerationLoadingScreen.tsx:6–17,31–48,75–138,198–226`.
- The page installs a **two-second interval** and checks immediately. It reads `extraction_status, total_questions_extracted, extraction_error, subject_mismatch, detected_subject, subject_confidence` from the matching `exams` row. No row or nonterminal status keeps waiting. There is no client timeout or recovery button. A thrown error or failed status clears timers, exits busy state and shows **Generation Failed**, using the extraction error when available. The setup stays available. Generate again starts another upload.
- **Completed** clears both intervals. The modal count comes from the extracted row count or zero. It can include subparts and alternatives. It is different from the number a student must answer. The worker writes the detected subject and confidence, but I found no assignment to `subject_mismatch` in this path. The column defaults false. Preserve the branch without promising automatic detection. See `extract-exam-questions:1650–1670` and `supabase/migrations/20251104223713_7314a17d-a38e-45e3-a772-b8735a624231.sql:1–15`.

### 6. Mismatch, publication and ready actions

| State | What happens next |
| --- | --- |
| Subject Mismatch Detected | Only on completed plus a true flag. Stops building **before auto-publication**. Shows detected subject, chosen subject, filename, fixed explanation and rounded confidence percent. Replace File clears file and warning with a toast, without deleting the draft. Continue Anyway opens ready with a warning toast and skips automatic publication. Ordinary dialog dismissal simply closes it. Page 676–689, 1543–1615. |
| Normal completion | Await `publish-exam` with `{ draftId }` before showing ready. It validates drafts and can refuse publication. A caught error is logged. Only a choice paper gets the visible publish-failed state. The success heading alone does not establish publication. Page 691–707, `publish-exam:87–123,218–244,419–483`. |
| Ready | Shows extracted count and current date. Review Questions only for non-choice papers closes the modal and goes to `/upload/<draftId>/review-questions`. No new generation. Page 750–753, 1528–1541, `exam/GenerationCompleteModal.tsx:29–104`. |
| Begin Exam / Save and Publish | Both read `exams.status` first, then await `publish-exam({ draftId })` only if not already published. Begin goes to `/exam/<draftId>/live?mode=student`. Save shows Exam Saved and goes to `/my-exams`. Non-choice closes the modal before this check. Choice keeps it open and disables actions while publishing. Page 755–803. |
| Publish Failed | A failed action shows a toast. For choice papers the retry message and Return to exam setup appear. Return dismisses without a new upload. Begin or Save retries publication of the same questions. This is distinct from an extraction failure. |
| Setup cleared | The effect clears on showing ready unless choice publication failed, including after Continue Anyway or a non-choice auto-publish error. Successful choice Begin/Save also clears explicitly. Retain the failed-choice draft. Page 782–795, 862–865. |

### Credits

Keep one `CreditQuote` for `exam_generation` on Review, ahead of Generate. It reads the server price and balance and shows the projected balance for one action. Loading, unavailable and negative balances are advisory. The migration initially sets 10 credits, not a UI constant. Keep `useCreditActivity(generating)` for owner-specific refresh during and after the request. Page 202–205, 1485–1487, `src/components/CreditQuote.tsx:21–41`, `src/hooks/useCreditSummary.ts:30–69`, `supabase/migrations/20261228020000_simulated_credits.sql:8`.

Extraction reserves against the draft ID, charges on successful processing and refunds on failure. A signed continuation reuses the action. Later publication and navigation are separate from that settlement. Never charge locally, generate on mount or start a fresh extraction to retry publication. Classification, pack generation and topic derivation can involve providers even though the shared quota wrapper has no separate student charge for those actions. See `extract-exam-questions:468–494`, `supabase/functions/_shared/student-credits.ts:25–50` and `supabase/functions/_shared/ai-request-guard.ts:24–32`.

## Redesign boundary and regression checks

**Safe visual work** includes spacing, colour tokens, typography, borders, responsive grids, icons, panel backgrounds, a non-interactive preview and reduced-motion-friendly transitions. Keep the subject accent, readable contrast, keyboard focus, error announcements, touch targets and the reading order on narrow screens. Keep dialogs above the cover and the busy screen above ordinary controls.

**Keep fixed for this redesign** the step IDs, order, ownership and mount boundaries, existing labels and control locations, conditional visibility, defaults, handler arguments, side effects, access checks and routes. Do not add, remove, rename or relocate functional controls between steps. Avoid duplicate IDs, hidden copies of live steps, nested forms or new Enter-to-submit behaviour. Keep single instances of each modal, file input, save hook and action. Do not change the request keys, trigger a new AI call, reinterpret profile rules, reset inputs on resize, “fix” any of the gaps above or change shared tutor/quiz behaviour in a styling patch.

Check these existing tests before handing the design back. They explain why some apparently cosmetic changes affect behaviour.

| Tests under `src/test/` | What to preserve |
| --- | --- |
| `exam-timer-defaults.test.tsx:32–44,60–86,107–177` | Name as first textbox, Subject selector props (mocked as a combobox), profile dialog and named profile buttons, Remove, buttons named `Step N: …` with `aria-current="step"`, Settings, Next, Enable Timer switch, minutes placeholder, Time limit (minutes), and the exact no-limit note. Inactive timer controls must leave the DOM. |
| `custom-profile-topics.test.tsx:460–478` | “Use Your Custom Curriculum?” dialog, profile row and topic button names, “Tap to include” / “Tap to exclude” titles. Display aliases must keep canonical values. No profile writes or generation calls on topic toggle. |
| `exam-difficulty.test.tsx:22–46` | Difficulty progression combobox, automatic empty value, explicit ascending, saved default label, required disabled value and compatibility with older setup drafts. |
| `exam-cover-choices.test.tsx:58–91` | Geography shows 3 of 6, 120 marks and section rules. History shows 3 of 4 and 80. Ordinary papers keep answer-all instructions. Unverified choices never tell students to answer everything. Preserve list semantics and visible wording. |
| `upload-exam.test.ts:12–35`, `subject-stats-page.test.tsx:28`, `credit-quote.test.tsx:35–105` | Profile review errors including 422, exact FormData forwarding without retry, returned choice flag, subject/profile links, quoted balances and refresh without enforcement. |

This is a source trace. It does not establish that an external model will follow every instruction or that a particular hosted environment supplies a mismatch flag.
