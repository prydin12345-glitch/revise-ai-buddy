// @vitest-environment node
import { expect, it } from "vitest";
import { parseGuidedStimulus, parsePublicGuidedStimulus, type GuidedStimulusSlot } from "../functions/_shared/guided-stimulus";

const slot: GuidedStimulusSlot = {
  slotId: "stimulus-1", type: "data_table", displayLabel: "Booklet Investigation A",
  scope: { kind: "parent", id: "1", title: "Fieldwork" }, partIds: ["1a", "1b"],
};
const table = {
  slotId: slot.slotId, type: slot.type, title: "Changes in groundwater level",
  columns: ["Site", "Change"], rows: [{ Change: -0.05, Site: "01" }, { Site: "02", Change: 0 }, { Change: 1, Site: "03" }],
};
const parse = (asset: unknown) => parseGuidedStimulus({ stimuli: [asset] }, [slot])[0];

it("normalises only model replies and leaves public booklet validation strict", () => {
  const original = structuredClone(table);
  const asset = parse(table);
  expect(asset).toEqual(parse({ ...table, rows: [["01", -0.05], ["02", 0], ["03", 1]] }));
  expect(table).toEqual(original);
  expect(parsePublicGuidedStimulus({ ...asset, rows: table.rows })).toBeNull();
});

it.each([
  ["missing key", { Site: "03" }],
  ["extra key", { Site: "03", Change: 1, Comment: "Survey" }],
  ["mismatched key", { Site: "03", change: 1 }],
  ["inherited key", Object.assign(Object.create({ Change: 1 }), { Site: "03", Other: 1 })],
  ["null cell", { Site: "03", Change: null }],
  ["non-finite number", { Site: "03", Change: Infinity }],
  ["nested cell", { Site: "03", Change: [1] }],
  ["private answer", { Site: "03", Change: "Answer key: 1" }],
])("reports a table error without inventing or discarding cells (%s)", (_, row) => {
  expect(() => parse({ ...table, rows: [...table.rows.slice(0, 2), row] })).toThrow(/table|row|column/i);
});

it("rejects ambiguous column names even when the keys match", () => {
  expect(() => parse({ ...table, columns: ["Site", "Site"] })).toThrow();
  expect(() => parse({ ...table, columns: ["Site", "site"], rows: table.rows.map(r => ({ Site: r.Site, site: r.Change })) })).toThrow();
});

it("keeps slot count, identity and type checks separate from table conversion", () => {
  expect(() => parseGuidedStimulus({ stimuli: [] }, [slot])).toThrow(/slot/i);
  expect(() => parse({ ...table, slotId: "wrong" })).toThrow(/slot/i);
  expect(() => parseGuidedStimulus({ stimuli: [table] }, [{ ...slot, type: "text_extract" }])).toThrow(/slot/i);
  expect(() => parseGuidedStimulus({ stimuli: [table, table] }, [slot, { ...slot, slotId: "stimulus-2" }])).toThrow(/slot/i);
});
