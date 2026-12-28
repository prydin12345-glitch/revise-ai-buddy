# Mathematical answers and test credits

[Phone](phone.png) · [Tablet](tablet.png) · [Desktop](desktop.png)

The screenshots use the local practice quiz with a synthetic question and credit balance. They contain no student records.

## Editing

Select the keyboard icon to start maths at the text cursor or to reopen an existing expression. Select **ABC** to continue writing prose or units. The arrows move through an expression and the slot controls move between empty operands. The close button hides the dock. Leaving a partially filled expression shows a reminder and still allows submission.

Working and Final Answer have separate editors. Each expression keeps its MathLive history during editing. Undo and redo work inside the focused control. There is no global undo history across prose and multiple expressions. Existing mixed answers, draft storage, grading contracts and review use the same representation as before.

## Test credits

The header opens the AI usage section in Settings. The displayed balance comes from the signed-in user's credit summary. During a long action, the frontend checks for a reservation and refreshes the summary when the action finishes. A recent reservation is rechecked while a summary is visible. There is no local debit or balance gate.

## Offline verification

Run `node scripts/answer-editor/server.mjs` and, in another terminal, `python scripts/answer-editor/browser.py` with Chromium and Python Playwright installed. Set `CHROMIUM` if the executable is outside PATH. Set `EXAMLY_SCREENSHOTS` to a directory to save images from the fixtures. Vite replaces the Supabase client and the script blocks non-local requests. Run `npm run check` for the repository checks.

Check native keyboard switching, scrolling, selection handles and safe-area insets on real phones and tablets before rollout. Emulated touch viewports cannot establish those OS behaviours.

## After merge

Refresh the frontend preview from the merged commit. No database migration, Edge Function deployment, backfill or change to credit settings is needed.
