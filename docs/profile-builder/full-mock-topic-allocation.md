# Full mock topic allocation

## Source and scope

[AQA’s scheme of assessment](https://www.aqa.org.uk/subjects/history/a-level/history-7042/specification/scheme-of-assessment) specifies the following balance for **A-level History 7042, Component 1** across all its options. The two divisions come from the selected option’s subject content.

| Compulsory interpretation question | Required essay options | Remaining essay |
| --- | --- | --- |
| Part 1 | Two from Part 2 | Part 1 or both parts |
| Part 2 | Two from Part 1 | Part 2 or both parts |
| Both parts | One from each part | Either single part |

The scheme applies to the questions offered. Candidates still choose any two essays. The three extracts support one 30-mark AO3 question. Each 25-mark AO1 essay must cover at least 20 years and avoid a single-event focus. The printed marks total 105 and a candidate can earn 80.

## Where the mix was lost

| Stage | Previous behaviour | Current check |
| --- | --- | --- |
| Read | The selected-option reader filled an empty topic list but left partial lists alone. | `profile-option-topics.ts` can supplement a partial list from the selected option’s indexed pages. It retains literal citations and checks the document identity. |
| Save | The profile held flat topic labels and individual section requirements. The rule relating the two sections had no effect on the saved assignments. | Existing source facts, claims and detailed topic paths remain authoritative. The reviewed scheme in `profile-topic-balance.ts` applies only to the identified full mock. |
| Plan | A draft-only heuristic looked for an uncovered end date. Saved attempts reused the original assignments. | `topic-allocation.ts` matches eligible topics to required groups. Both the proposal and each new exam snapshot use the result. Existing profiles and frozen attempts remain unchanged. |
| Generate | A question could meet the minimum duration in the wrong part of the course. | `profile-template-context.ts` binds the selected topic and allowed years to each part ID. The booklet, question prompts, checkpoints and replacements use that frozen plan. |
| Validate | Topic tags and local question rules could pass for an imbalanced paper. | `profile-template-plan-validator.ts` checks the whole offer. `assessment-rules.ts` checks the visible period against the slot, including strict crossing for a question covering both parts. |

[Spain 1B](https://www.aqa.org.uk/subjects/history/a-level/history-7042/specification/subject-content/1b-spain-in-the-age-of-discovery-1469-1598-a-level-only) has two distinct later themes covering 1556–1598. One such essay already reached 1598, so extending coverage by end date missed the second essay. In [Crusades 1A](https://www.aqa.org.uk/subjects/history/a-level/history-7042/specification/subject-content/1a-the-age-of-the-crusades-c1071-1204), the 1187–1204 subtopic alone is too short. The broader 1149–1204 Part 2 heading can supply the second later topic.

## Operational boundaries

An existing profile can supply the divisions through its verified headings, cited text or server-derived topic paths. Missing or conflicting divisions, incompatible layouts and insufficient eligible topics require review of that profile before a new full mock. Practice and old snapshots remain available. No migration or bulk rewrite is needed.

The visible question must state one unambiguous assessed period. This is an Examly validation convention. Matching dates and topic labels cannot establish whether the argument engages substantively with the entire period or distinguishes two themes covering the same years. Check these points in a future authorised live sample.
