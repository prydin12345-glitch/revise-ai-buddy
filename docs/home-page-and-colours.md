# Home page and colours

Presentation only. No handler, route, state, request, marking, saving or credit code changed outside the home page.
The home page keeps the same destinations as before: `/auth?mode=signup`, `/auth?mode=login`, `/pricing`, `/privacy`, `/terms`.

## Colours

Light follows GitHub's "Light protanopia and deuteranopia": white with blue. Dark is a deep navy with white text and brighter blue.
Tokens live in `src/styles/workspace.css`. Use them instead of hex values.

| Meaning | Colour | Token |
| --- | --- | --- |
| Main action, selected, correct, done | Blue | `--primary`, `--success` |
| Solid blue behind white text | Blue | `--primary-solid` |
| Partly right, needs attention | Grey | `--warning` |
| Wrong, overdue, delete | Red | `--destructive` |

- There is no orange or green in the interface. Correct, partial and wrong also differ by icon or words, never by colour alone.
- `tailwind.config.ts` maps `green` and `emerald` to the blue scale, and `amber`, `orange` and `yellow` to the grey scale.
  Existing class names still work, so no component needed editing.
- The exam strip shows a full blue bar for a finished part and a half-filled bar for working with no final answer.
- Unchanged: science diagrams, graphs, printed papers, students' own subject colours, and the dashboard illustrations.

## Home page

- `src/components/LandingPage.tsx`, `src/components/landing/`, `src/styles/home-page.css`.
- `exam-examples.ts` holds the wording of the six examples. Keep them free of country, exam board and training provider names.
- The examples change by themselves, can be paused, and stand still for people who ask for less motion.
- Menus use `modal={false}`. Without it, opening one moves the sticky top bar.
- The prices are placeholders, and the page says they are not final.

## For Codex

1. **Free credits on sign-up.** The page now says every new account starts with free credits. Confirm that sign-up grants them.
2. **Repeat accounts.** Needing an account does not stop someone making several. Suggested: grant credits only after the email is
   confirmed, keep the first amount small, block disposable email addresses and limit sign-ups from one device or network.
3. **Pricing page.** `/pricing` says "Everything is free right now" with no tiers or limits. The home page shows Free and Student Pro.
   Bring them together once prices are decided.
4. **Colours set in code.** `TakePracticeQuiz.tsx` (the score edge near line 2756) and `PracticeSetPreview.tsx` (difficulty, line 63)
   still use green and orange hex values. They were left alone because the practice quiz is being worked on.
