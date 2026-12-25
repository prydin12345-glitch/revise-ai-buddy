
- Vite pre-bundles and dedupes React, React Router and React Query (vite.config.ts) — a mid-session dependency re-optimisation otherwise loads two copies and blanks the preview.

- Mark-cap gate (_shared/mark-cap-gate.ts) never runs when a saved layout (blueprint or saved profile plan, any subject) exists — saved layouts are authoritative.

- Subject/profile deletion uses the owner-checked atomic `delete_subject_or_profile` RPC and exact persisted names; file erasure is a retryable owner-scoped queue because Storage is outside database transactions.
- After bulk content deletion, refresh both query clients and retained library snapshots/revisions so stale navigation cannot resurrect deleted work.
- Subject and AI/manual profile confirmation screens share `NamedDeleteDialog` to keep exact-name checks and failed-delete retry behaviour consistent.
- Profile reading verifies oversized passages in full before splitting literal text and remapping citations within existing evidence limits; never truncate away unsupported text.
- Bare numbered topic aliases may be removed only when complete literal numbered names cover them; shared-paper scope needs an explicit common-content statement.
- Written-stimulus notes are recoverable only with a verified source layout; real conflicts and unsupported resources remain blocking.
- Assessed-task detection accepts imperative commands followed by punctuation and explicit mathematics commands such as solve/prove; narrative context still fails and all other answerability gates remain unchanged, preventing needless repairs of valid instructions.
- Missing or mismatched MCQ answers set the saved review flag and an answer-specific reason; logging alone is insufficient, and the existing blocking answerability gate remains unchanged.
- Batched exam generation saves every accepted batch to `exam_generation_checkpoints` at once, and one worker run takes only a slice of the request time before a signed hand-over to a fresh worker; call and time ceilings carry across runs, because the platform stops a worker at about 400 seconds and unsaved batches were lost.
- `ExamInProgress` treats every visit as a sitting unless the link carries `mode=preview`; owners must not need an extra step to answer their own paper.
- A source counts as a combined AS/A-level specification only from a title, running header or assessment table; a sentence or list item that mentions other qualifications never scopes it, because a progression note blocked a GCSE specification.
- Codes that differ only in a final letter (e.g. Foundation/Higher) are entry variants of one paper: each is its own selectable assessment and they share one source block; sibling papers and other courses stay ambiguous.
- Catalogue lookups try a subject name without its qualification, board or tier words (`_shared/subject-name-forms.ts`) on client and server alike; the saved subject name is never rewritten.
- Deleting a profile closes its finished build receipt (`state` leaves `complete` when `result` is cleared) and keeps the usage record; the completion check constraint stays, and the deletion test mirrors that constraint.
- A selected Foundation or Higher tier is confirmed by the server from literal text on the pages the reader was given (`_shared/profile-tier-evidence.ts`), never from the reader repeating it; a paper tied to the other tier is a conflict raised before any reading call, because a multi-tier specification made live reads fail on the tier.
