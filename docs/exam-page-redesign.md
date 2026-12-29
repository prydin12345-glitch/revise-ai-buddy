# Exam page redesign (design handover)

Design-only change to the page a student sits (`src/pages/ExamInProgress.tsx`), based on `c3db5e4` (after #97).
One question per page, parts (a), (b), (c) on one scroll, subject-coloured top bar, question strip with progress.

## Files

| File | Change |
|---|---|
| `src/lib/exam-presentation.ts` | New. Subject colour contrast and green/orange/grey state. Reads only. |
| `src/components/exam/ExamQuestionStrip.tsx` | New. Question numbers with one segment per part. |
| `src/styles/exam-paper.css` | New. Every rule is scoped to `.exam-paper`. |
| `src/test/exam-presentation.test.tsx` | New. |
| `src/pages/ExamInProgress.tsx` | Top bar, heading, footer and wrappers. |
| `src/components/quiz/QuestionCardShell.tsx` | New `variant="paper"`. Practice keeps the default `card`. |
| `src/components/quiz/AnswerSlate.tsx` | New optional `alwaysLabel`, plus a `slate-head` class. |
| `src/components/MathRenderer.tsx` | Keeps a comma or full stop on the same line as a short equation. |

## Not changed

Question loading, autosave, the save queue, submission, marking, the maths keyboard, when the "Final answer"
box appears, credits, routing and the database.

## Small display-state changes in ExamInProgress

- "Hide navigation" now hides the strip. It is the only question navigation besides Previous and Next.
- Previous, Next and the strip share `goToGroup`, which runs the same guard, save and page change as the old buttons.
- Moving to another question starts at its top.
- Flag has its own footer button and calls the existing `toggleFlag`.
- The Questions/Insert switch shows only when the paper has an insert.

## Follow-up changes

- The question list, its drawer and `sidebarOpen` are gone on every screen. The number strip replaces them, phones included.
- The clock sits in the exact centre of the bar. On phones, leaving is a red icon beside the ⋮ menu. It still asks first.
  One exception: on phones, the "Choose your questions" screen keeps "Submit exam" in the bar, so its clock sits slightly left.
- The question column is up to 1200px wide (880px before).
- Resource pack items open from links under the question heading. They used to be reachable only through the question list.
- `QuestionOptionsMenu` takes `exitInTopBar`, set only by the exam page. It drops Quit, and shows Submit on phones only.
- **Clock (`ExamClock.tsx`):** opens on time left. One click switches to time spent and back. With no time limit it only counts up.

## Timer rules

Prydin approved these timer changes as a one-off. The countdown, the 30 second save, the auto-submit and
`save-exam-timer` were not touched.

- **Time spent with no limit (`src/lib/exam-time-spent.ts`):** saved every second in `localStorage`, for one student, exam and
  sitting. It carries on after Save and quit and is cleared once the exam is submitted. Timed exams never read or write it.
- **Starting timer (`src/lib/exam-timer-defaults.ts`):** no profile gives 60 minutes, switched on. A profile with a limit gives that
  limit. A profile without one starts switched off, with a note beside the switch. A time set by hand always wins.
- Choosing or removing a profile, or changing subject away from one, starts the timer again. One profile's limit can't carry over.
- The profile badge's time box and the Settings step now share one timer. Emptying the box goes back to the profile's limit.
- The tutor page follows the same rules. It used to ignore the profile's limit.
- `ExamSettings` and `TimerSetup` load the saved timer first. They used to open switched off, so saving wiped it.
  If `ExamSettings` can't load it, saving leaves it alone.

## Keep these

- The class `answer-page-header`: `MathPad` measures it.
- The page scrolls on the window. An inner scroll box would break the maths keyboard's scroll into view.
- `html:has(.exam-paper) { overflow-x: visible; }`. `index.css` clips both `html` and `body`, which sends sticky
  headers and their menus off screen when a menu opens on a scrolled page. Other pages with a sticky header may still have this.

## For Codex

1. **Urgent: missing sin and cos.** In the "QA test" Edexcel A-level Maths exam (9MA0/02), Q5(a) reads "Express 5 θ - 12 θ in the
   form R (θ + α)" and can't be answered. `sanitiseFeedback()` in `_shared/sanitise-feedback.ts` strips unknown commands such as
   `\sin` and `\cos` in the same way. Which route saved this question is not proven. Trace it, and check other saved questions.
2. **"Final answer" box on written questions.** `isQuantitativeSubject` includes Economics, so essays get the box, as do 3+ mark
   "explain" questions in Physics, Chemistry and Computer Science. Limit it to calculations in both `ExamInProgress` (render and
   `answerPayload`) and `TakePracticeQuiz`. Then remove `skipsWorkingState` from `exam-presentation.ts`.
3. **Pinned question on phones.** Keeping the question above the open maths keyboard needs `MathPad`'s reveal logic to allow for a pinned block.
4. **Subject colour fallback.** When a student has no saved colour, the page uses blue. `getSubjectColor()` already holds standard colours.
5. **Check marking with real AI.** Working with no final answer reaches the marker, which is told to credit method. No paid call was made to confirm the marks.
6. **Keyboard browser check.** On `main` (`c3db5e4`), `dock_presses` in `scripts/answer-editor/browser.py` failed here at its last step
   in Chrome: clicking the corner of the first question card did not close the maths keyboard. It fails with and without this redesign.
   It may be the check rather than the app, so confirm by hand first.
7. **Time spent across devices.** For exams with no limit it is saved on one device only. Storing it on the server with the
   attempt, as `time_remaining_seconds` is for timed exams, would let a student carry on elsewhere.
