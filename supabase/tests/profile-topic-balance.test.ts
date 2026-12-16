// @vitest-environment node
import { expect, it } from "vitest";
import { balanceEssayTopics } from "../functions/_shared/profile-topic-balance";
import { compileTemplate, type ProfileTemplate } from "../functions/_shared/profile-template";
import { templateFixture } from "./profile-builder-fixtures";

const topics = [
  "Part one: the Crusader states and Outremer, c1071–1149",
  "The origins of conflict and the First Crusade, c1071–c1099",
  "The foundation of new states and the Second Crusade, c1099–1149",
  "Part two: the revival of Islam and the later Crusades, 1149–1204",
  "The Muslim Counter-Crusade and Crusader states, 1149–1187",
  "The Third and Fourth Crusades, 1187–1204",
];
const rules = [{ section: "Section B", minimumYears: 20 }];

function draft(assigned = [0, 1, 2, 4], headings = topics): ProfileTemplate {
  const template = templateFixture();
  const groups: ProfileTemplate["sections"][number]["groups"] = assigned.map((index, i) => ({
    id: "group" + i,
    parts: [{
      id: "part" + i,
      topic: headings[index],
      response: "long_form",
      marks: i ? 25 : 30,
      demand: i ? "AO1" : "AO3",
      resource: i ? "none" : "passage",
      ...(i ? {} : { passageCount: 3 }),
    }],
  }));
  return {
    ...template,
    identity: { ...template.identity, subject: "History", organisation: "AQA", course: "7042", component: "1A" },
    mode: "full_mock",
    marks: 80,
    durationMinutes: 150,
    topics: [...headings],
    sections: [
      { id: "a", title: "Section A", groups: groups.slice(0, 1) },
      { id: "b", title: "Section B – Essays", answerCount: 2, groups: groups.slice(1) },
    ],
  };
}

it("offers the end of the course without requiring students to choose a particular period", () => {
  const original = draft();
  const balanced = balanceEssayTopics(original, rules);
  expect(original).toEqual(draft());
  expect(balanced).toEqual(draft([0, 1, 3, 4]));
  expect(balanceEssayTopics(balanced, rules)).toEqual(balanced);
  expect(compileTemplate(balanced)).toMatchObject({
    totalMarks: 80,
    choiceSections: [{ answerCount: 2, parentIds: ["2", "3", "4"] }],
  });
});

it("widens a short heading to the nearest eligible source heading and keeps one early choice", () => {
  expect(balanceEssayTopics(draft([0, 1, 4, 5]), rules)).toEqual(draft([0, 1, 4, 3]));
});

it("keeps the wider period when already assigned and avoids a duplicate or too-short essay", () => {
  expect(balanceEssayTopics(draft([0, 1, 3, 5]), rules)).toEqual(draft([0, 1, 3, 4]));
});

it("also works when the compulsory period comes last and the span differs", () => {
  const headings = ["Later, 1900-1970", "Trade, 1900-1930", "Industry, 1930-1970",
    "Early, 1800-1900", "Finance, 1830-1900", "Research, 1800-1830"];
  const original = draft([0, 1, 2, 4], headings);
  original.identity.organisation = "Example board";
  original.identity.subject = "Economic development";
  const balanced = balanceEssayTopics(original, [{ section: "Section B", minimumYears: 30 }]);
  expect(compileTemplate(balanced).parts.map(part => part.topic)).toEqual(
    [0, 1, 5, 4].map(index => headings[index]),
  );
});

it("keeps existing choices when evidence, period or section is ambiguous", () => {
  const original = draft();
  for (const unverified of [[], [{ section: "Section B" }], [{ section: "Section A", minimumYears: 20 }],
    [...rules, { section: "Section B", minimumYears: 30 }]]) {
    expect(balanceEssayTopics(original, unverified)).toEqual(original);
  }
  const ambiguous = draft();
  ambiguous.sections[0].title = "Section B";
  const mixed = draft();
  mixed.sections[1].groups[0].parts[0].resource = "graph";
  const unknown = draft();
  unknown.sections[1].groups[0].parts[0].topic = "Trade, 1071–1099 and 1150–1190";
  const missing = draft();
  missing.topics.splice(3, 1);
  for (const unchanged of [ambiguous, mixed, unknown, missing, { ...original, mode: "custom" as const }]) {
    expect(balanceEssayTopics(unchanged, rules)).toEqual(unchanged);
  }
});
