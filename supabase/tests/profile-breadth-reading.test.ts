// @vitest-environment node
import { expect, it } from "vitest";
import { validateEvidence } from "../functions/_shared/profile-evidence";
import { recoverSelectedOptionTopics } from "../functions/_shared/profile-option-topics";
import { checksum } from "../functions/_shared/profile-template";
import { ownerEvidence } from "./profile-builder-fixtures";

const option = "1A The Age of the Crusades, c1071–1204";
const sibling = "1B Spain in the Age of Discovery, 1469–1598";
const first = "Part one: the Crusader states and Outremer, c1071–1149";
const second = "Part two: the revival of Islam and the later Crusades,\n1149–1204 (A-\nlevel only)";
const children = [
  "The origins of conflict and the First Crusade, c1071–c1099",
  "The foundation of new states and the Second Crusade, c1099–1149",
  "The Muslim Counter-Crusade and Crusader states, 1149–1187",
  "The Third and Fourth Crusades, 1187–1204",
];

async function reading(later = second) {
  const evidence = await ownerEvidence();
  evidence.identity = { ...evidence.identity, subject: "History", organisation: "AQA", qualification: "A-level",
    course: "7042", component: "1A" };
  evidence.facts = { ...evidence.facts, topics: [first], marks: null, durationMinutes: null, tier: null,
    formats: [], calculator: "unknown", selection: "unknown" };
  const list = "• Developments in government\n• Economic changes";
  const pages = [
    [option, first, children[0], list, children[1], list].join("\n"),
    [later, children[2], list, children[3], list, sibling, "Part one: Rival kingdoms, 1469–1516", list].join("\n"),
  ].map((text, i) => ({ page: i + 1, text }));
  const document = evidence.documents[0];
  document.kind = "specification";
  document.checksum = await checksum(pages.map(p => p.text).join("\n"));
  document.locations = [{ id: "first", page: 1, text: first, section: "Subject content" }];
  evidence.claims = [{ field: "topics", quote: first, documentId: document.id, locationId: "first", rule: "mandatory" }];
  const source = { id: document.id, checksum: document.checksum, pages, selection: {
    component: "1A", course: "7042", qualification: "A-level", optionParent: "Component 1",
    optionHeadings: [{ page: 1, text: option, selected: true }, { page: 2, text: sibling, selected: false }],
  } };
  return { evidence, source };
}

it("preserves the cited division and adds only the selected option's dated headings once", async () => {
  const { evidence, source } = await reading();
  const result = validateEvidence(recoverSelectedOptionTopics(evidence, [source], "full_mock"));
  expect(result.facts.topics).toEqual([first, ...children.slice(0, 2),
    second.replace(",\n", ", ").replace("-\n", "-"), ...children.slice(2)]);
  expect(result.claims[0]).toEqual(evidence.claims[0]);
  expect(result.claims[3].quote).toBe(second);
  expect(recoverSelectedOptionTopics(result, [source], "full_mock")).toBe(result);
  expect(evidence.facts.topics).toEqual([first]);
});

it("recovers wrapped headings from an empty read only for the selected option", async () => {
  const { evidence, source } = await reading();
  evidence.facts.topics = [];
  evidence.claims = [];
  evidence.documents[0].locations = [];
  const result = validateEvidence(recoverSelectedOptionTopics(evidence, [source], "full_mock"));
  expect(result.facts.topics).toEqual([first, ...children.slice(0, 2),
    second.replace(",\n", ", ").replace("-\n", "-"), ...children.slice(2)]);
  expect(result.claims[3].quote).toBe(second);
  evidence.identity.component = "7042/1B";
  expect(recoverSelectedOptionTopics(evidence, [source], "full_mock")).toBe(evidence);
});

it("adds the literal date evidence for a title-only topic without offering the same topic twice", async () => {
  const { evidence, source } = await reading();
  const short = first.split(",")[0];
  evidence.facts.topics[0] = short;
  evidence.claims[0].quote = short;
  evidence.documents[0].locations[0].text = short;
  const result = validateEvidence(recoverSelectedOptionTopics(evidence, [source], "full_mock"));
  expect(result.facts.topics).toHaveLength(6);
  expect(result.facts.topics[0]).toBe(short);
  expect(result.facts.topics).not.toContain(first);
  expect(result.claims.some(claim => claim.quote === first)).toBe(true);
  expect(recoverSelectedOptionTopics(result, [source], "full_mock")).toBe(result);
});

it("does not assign a date suffix when the same title occurs in both divisions", async () => {
  const { evidence, source } = await reading();
  const short = children[0].split(",")[0];
  evidence.facts.topics[0] = short;
  evidence.claims[0].quote = short;
  evidence.documents[0].locations[0].text = short;
  source.pages[1].text = source.pages[1].text.replace(children[2], short + ", 1149–1187");
  source.checksum = evidence.documents[0].checksum = await checksum(source.pages.map(p => p.text).join("\n"));
  expect(recoverSelectedOptionTopics(evidence, [source], "full_mock")).toBe(evidence);
});

it.each(["1150–1204", "1148–1204", "later period"])("does not infer a boundary from %s", async dates => {
  const { evidence, source } = await reading(second.replace("1149–1204", dates));
  expect(recoverSelectedOptionTopics(evidence, [source], "full_mock")).toBe(evidence);
});

it("preserves a conflicting existing title or a nearly full evidence receipt without partial edits", async () => {
  const { evidence, source } = await reading();
  const conflicting = structuredClone(evidence);
  conflicting.facts.topics[0] = first.replace("1149", "1150");
  expect(recoverSelectedOptionTopics(conflicting, [source], "full_mock")).toBe(conflicting);
  while (evidence.claims.length < 59) evidence.claims.push({ ...evidence.claims[0] });
  expect(recoverSelectedOptionTopics(evidence, [source], "full_mock")).toBe(evidence);
});

it("keeps the original scope for practice, sibling papers and missing source confirmation", async () => {
  const { evidence, source } = await reading();
  for (const mode of ["short_practice", "custom"] as const)
    expect(recoverSelectedOptionTopics(evidence, [source], mode)).toBe(evidence);
  for (const change of [{ qualification: "AS", course: "7041" }, { component: "2A" }, { component: "1B" }]) {
    const other = { ...evidence, identity: { ...evidence.identity, ...change } };
    expect(recoverSelectedOptionTopics(other, [source], "full_mock")).toBe(other);
  }
  expect(recoverSelectedOptionTopics(evidence, [{ ...source, checksum: "b".repeat(64) }], "full_mock")).toBe(evidence);
  source.selection.optionHeadings[0].selected = false;
  expect(recoverSelectedOptionTopics(evidence, [source], "full_mock")).toBe(evidence);
});
