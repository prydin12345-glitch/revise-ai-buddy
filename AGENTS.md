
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
