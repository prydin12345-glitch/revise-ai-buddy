// @vitest-environment node
import { expect, it } from "vitest";
import { boundaryHandler, extract } from "./aqa-alevel-runtime";
import { ownerEvidence, templateFixture } from "./profile-builder-fixtures";
import { completeOwnedAssessmentEvidence } from "../functions/_shared/profile-evidence-ingestion";
import { evidenceFingerprint } from "../functions/_shared/profile-evidence";
import { prepareProfileSave } from "../functions/_shared/profile-builder-service";
import { compileTemplate, type ProfileTemplate } from "../functions/_shared/profile-template";
import { checkpointPlanKey } from "../functions/_shared/generation-checkpoint";
import { snapshotTemplate, templateSnapshotPlan } from "../functions/_shared/profile-template-context";
import { parseGuidedStimulus, planGuidedStimulus } from "../functions/_shared/guided-stimulus";

type Task = {
  text: string;
  answer: string;
  marks: number;
  response?: "short_answer" | "long_form";
  resource?: "data_table" | "graph" | "passage";
  passageCount?: number;
  uses?: number[];
};

const businessTasks: Task[][] = [
  [
    { text: "Calculate the contribution per unit for the standard lunch box.", answer: "£12 − £7 = £5 per unit.", marks: 4, uses: [2] },
    { text: "Calculate the break-even output for the standard lunch box.", answer: "£18,000 divided by £5 is 3,600 units.", marks: 4, uses: [2] },
    { text: "Analyse how a bulk contract could affect the cash flow of the workshop.", answer: "Regular orders may stabilise receipts, but longer payment terms could create a working capital gap.", marks: 8, uses: [0, 1] },
    { text: "Assess whether using a second supplier would improve operations.", answer: "Compare lower disruption risk with smaller discounts, variable material standards and additional purchasing effort.", marks: 12, response: "long_form", uses: [0, 1] },
    { text: "Evaluate whether the workshop should lease equipment to increase output.", answer: "Weigh predictable payments and flexibility against total cost and liability. Judge whether expected demand justifies the commitment.", marks: 22, response: "long_form", uses: [1, 2] },
  ],
  [
    { text: "Using the stock chart, calculate the rise in the number of stock units at the delivery.", answer: "260 − 80 = 180 units.", marks: 4, resource: "graph" },
    { text: "Explain why advance booking can reduce the retailer's stockout risk.", answer: "Confirming future quantities helps replenish before demand exhausts stock.", marks: 4, uses: [0, 1] },
    { text: "Analyse how a higher buffer stock could affect the retailer's liquidity.", answer: "More cash remains tied up and inventory carrying costs rise, but fewer unavailable products can protect sales receipts.", marks: 8, uses: [0, 2] },
    { text: "Assess the trade-offs in shortening the retailer's replenishment interval.", answer: "Lower average inventory and fresher supplies may offset more frequent transport and ordering costs.", marks: 12, response: "long_form", uses: [0, 1] },
    { text: "Evaluate whether the retailer should expand its subscription delivery service.", answer: "Compare expected recurring revenue and route economies with uncertain retention and capacity costs. Make a justified decision.", marks: 22, response: "long_form", uses: [0, 2] },
  ],
];

const economicsTasks: Task[][] = [[
  { text: "Calculate the change in demand for bus journeys during the trial.", answer: "1,250 − 1,000 = 250 additional journeys daily.", marks: 3, uses: [0, 2] },
  { text: "Explain one reason that a lower bus fare could reduce road congestion.", answer: "Some travellers substitute bus travel for car journeys, lowering the number of vehicles using a route.", marks: 3, uses: [1] },
]];

const stemTasks: Task[][] = [[
  { text: "Calculate the temperature difference between the two beakers after ten minutes.", answer: "54 − 46 = 8 °C.", marks: 2 },
  { text: "Explain how repeating the measurements would improve the investigation.", answer: "Repeats reveal inconsistent readings and averaging reduces the effect of random variation.", marks: 2 },
]];

interface StimulusContent {
  extracts?: Array<{ title: string; paragraphs: string[] }>;
  table?: { title: string; columns: string[]; rows: Array<Array<string | number>> };
}
const businessMaterials: StimulusContent[] = [
  {
    extracts: [
      { title: "Nettle Works", paragraphs: ["Nettle Works makes reusable lunch boxes in a workshop. A school purchasing cooperative has asked the business to supply a large order in September. The workshop currently buys alloy sheets from one regional supplier. Existing customers order smaller quantities throughout the year."] },
      { title: "Workshop options", paragraphs: ["The cooperative pays after 45 days. Managers could lease a second press or qualify another supplier of recyclable alloy. The equipment lease is available for two years and includes maintenance. The alternative supplier offers a shorter lead time with a smaller bulk discount."] },
    ],
    table: { title: "Standard lunch box costs", columns: ["Measure", "Amount (£)"], rows: [["Selling price per unit", 12], ["Variable cost per unit", 7], ["Fixed costs", 18_000]] },
  },
  {
    extracts: [
      { title: "Fenby Grocer", paragraphs: ["Fenby Grocer offers grocery deliveries by subscription. A delivery arrived while stock was below the usual buffer level. Customers choose one of several recurring delivery slots online. The retailer uses a different route for the town centre and the villages around it."] },
      { title: "Replenishment choices", paragraphs: ["The retailer can shorten its replenishment interval, but more frequent deliveries raise transport costs. Advance booking allows earlier estimates of demand. Some items need refrigeration, and managers are considering whether they have enough space to increase the buffer stock."] },
    ],
    table: { title: "Subscription delivery estimates", columns: ["Area", "Weekly orders", "Delivery cost (£ per week)"], rows: [["Town centre", 140, 290], ["Outer villages", 82, 340], ["East estate", 65, 180]] },
  },
];
const economicsMaterials: StimulusContent[] = [{
  extracts: [
    { title: "West Dene bus fare trial", paragraphs: ["West Dene reduced the bus fare for six weeks while keeping the same routes and timetable. The transport authority compared daily journey counts before and during the trial. The trial covered local buses serving the high street, station and industrial estate."] },
    { title: "Travel choices in West Dene", paragraphs: ["Bus passengers reported previously making some journeys by car. Roadworks also changed travel times on the main road. The council surveyed residents near two bus stops about their trips, including how often they travelled and which alternative routes they could take."] },
  ],
  table: { title: "Bus travel before and during the trial", columns: ["Period", "Journeys per day"], rows: [["Before", 1_000], ["During", 1_250], ["After", 1_020]] },
}];
const stemMaterials: StimulusContent[] = [{
  table: { title: "Beaker cooling measurements", columns: ["Time (minutes)", "Uncovered (°C)", "Covered (°C)"], rows: [[0, 66, 66], [5, 55, 60], [10, 46, 54]] },
}];
const stockChart = {
  type: "line_chart",
  title: "Fenby Grocer stock levels",
  xAxisLabel: "Day",
  yAxisLabel: "Stock (units)",
  datasets: [{ label: "Stock", data: [{ x: 0, y: 180 }, { x: 1, y: 130 }, { x: 2, y: 80 }, { x: 2, y: 260 }, { x: 3, y: 210 }] }],
};

async function savedFixture(
  subject: string,
  tasks: Task[][],
  options: { course: string; component: string; topic: string; sectionTitle?: string; business?: true; historyChoices?: true; assessmentClauses?: string[] },
) {
  const template = templateFixture();
  template.identity = {
    country: "GB",
    educationSystem: "UK",
    stage: "Secondary",
    qualification: "A-level",
    subject,
    organisation: options.business ? "Pearson Edexcel" : options.historyChoices ? "AQA" : "Example Assessment Board",
    course: options.course,
    component: options.component,
    specificationVersion: options.business ? "Issue 1 September 2014" : "2026",
    tier: "not_tiered",
  };
  template.mode = options.business || options.historyChoices ? "full_mock" : "short_practice";
  template.topics = [options.topic];
  template.calculator = "unknown";
  template.marks = options.historyChoices ? 80 : tasks.flat().reduce((sum, task) => sum + task.marks, 0);
  template.durationMinutes = options.business ? 120 : options.historyChoices ? 150 : 15;
  const groups: ProfileTemplate["sections"][number]["groups"] = tasks.map((group, groupIndex) => ({
    id: `group-${groupIndex + 1}`,
    parts: group.map((task, partIndex) => ({
      id: `part-${groupIndex + 1}-${partIndex + 1}`,
      topic: options.topic,
      marks: task.marks,
      response: task.response ?? "short_answer",
      demand: "AO2",
      resource: task.resource ?? "none",
      ...(task.passageCount ? { passageCount: task.passageCount } : {}),
    })),
  }));
  template.sections = options.business
    ? groups.map((group, index) => ({
        id: `section-${index + 1}`,
        title: `Section ${String.fromCharCode(65 + index)}`,
        groups: [group],
      }))
    : options.historyChoices
      ? [
          { id: "section-a", title: "Section A", groups: groups.slice(0, 1) },
          { id: "section-b", title: "Section B", groups: groups.slice(1), answerCount: 2 },
        ]
      : [{ id: "section", title: options.sectionTitle ?? "Written assessment", groups }];
  const evidence = options.business ? await businessEvidence(template) : options.historyChoices ? await historyEvidence(template, options.assessmentClauses) : null;
  const saved = prepareProfileSave({
    proposalVersion: 1,
    promptVersion: 1,
    template,
    origin: evidence ? "source_backed_ai" : "model_knowledge_ai",
    evidence,
    evidenceVersion: evidence ? await evidenceFingerprint(evidence) : null,
    presetId: null,
    profileSettings: null,
  }, template);
  const plan = compileTemplate(template);
  const assessedTasks = tasks.flat();
  return {
    subject,
    plan,
    mode: template.mode,
    template,
    rows: plan.parts.map((part, index) => {
      const task = assessedTasks[index];
      return {
        id: part.partId,
        question_number: part.questionNumber,
        root_question_number: part.parentId,
        parent_question_number: part.parentId,
        task: task.text,
        question_text: task.text,
        correct_answer: task.answer,
        marks: part.marks,
        topic_tag: part.topic,
        question_type: part.responseType,
        ...(part.resource === "graph" ? { diagram_config: stockChart } : {}),
      };
    }),
    snapshot: {
      context_version: 2,
      resolved_by: "server",
      profile_id: "profile",
      subject_name: subject,
      exam_board: template.identity.organisation,
      educational_tier: template.identity.qualification,
      assessment_tier: "not_tiered",
      course_id: plan.courseId,
      paper_id: plan.paperId,
      component_code: plan.componentCode,
      paper_contract: null,
      profile_template: snapshotTemplate({ ...saved.settings, profile_template: saved.context }),
    },
    assessedTasks,
  };
}

async function businessEvidence(template: ProfileTemplate) {
  const evidence = await ownerEvidence();
  evidence.identity = { ...template.identity };
  const document = evidence.documents[0];
  const facts = [
    ["durationMinutes", "Duration: 2 hours."],
    ["marks", "100 marks available."],
    ["topics", "Paper 2 will assess business finance and operations, business decisions and strategy."],
    ["formats", "Sections A and B each comprise one data response question broken down into a number of parts, including one extended open-response question."],
    ["selection", "Students answer all questions from both sections."],
  ];
  document.title = "Pearson Edexcel Level 3 Advanced GCE in Business";
  document.checksum = "8d66018d0a9d826cdb9729c78012d73f5e7ab32bd8946f9eb9fd501827c9829f";
  document.kind = "specification";
  document.version = template.identity.specificationVersion;
  document.locations = facts.map(([field, text]) => ({ id: field, page: 14, section: "Paper 2 overview", text }));
  evidence.facts = {
    marks: 100,
    durationMinutes: 120,
    topics: template.topics,
    tier: "not_tiered",
    calculator: "unknown",
    formats: ["short_answer", "long_form"],
    selection: "all_compulsory",
    mathsRequirement: null,
    practicalRequirement: null,
  };
  evidence.claims = facts.map(([field, quote]) => ({
    field, documentId: document.id, locationId: field, quote, rule: "mandatory",
  }));
  return completeOwnedAssessmentEvidence(evidence);
}

async function historyEvidence(template: ProfileTemplate, clauses: string[] = []) {
  const evidence = await ownerEvidence();
  evidence.identity = { ...template.identity };
  const document = evidence.documents[0];
  const compulsory = "Section A – one compulsory question linked to historical interpretations (30 marks). Three extracts will be provided.";
  const optional = "Section B – two from three essays (2 x 25 marks).";
  const summary = `${compulsory}\n${optional}`;
  const facts = [
    ["durationMinutes", "Duration: 2 hours 30 minutes."],
    ["marks", "80 marks available."],
    ["topics", template.topics[0]],
    ["formats", optional, summary],
    ["selection", optional, summary],
  ];
  document.title = "AQA A-level History 7042";
  document.kind = "specification";
  document.version = template.identity.specificationVersion;
  document.locations = facts.map(([field, quote, text]) => ({ id: field, page: 14, section: "Component 1 overview", text: text ?? quote }));
  evidence.facts = {
    marks: 80,
    durationMinutes: 150,
    topics: template.topics,
    tier: "not_tiered",
    calculator: "unknown",
    formats: ["long_form"],
    selection: "optional",
    mathsRequirement: null,
    practicalRequirement: null,
  };
  evidence.claims = facts.map(([field, quote]) => ({ field, documentId: document.id, locationId: field, quote, rule: "mandatory" }));
  for (const [index, text] of clauses.entries()) {
    const id = "assessment-" + index;
    document.locations.push({ id, page: 76, section: "Assessment", text });
    evidence.claims.push({ field: "assessment_layout", documentId: document.id, locationId: id,
      quote: text.slice(0, 200).trim(), rule: "mandatory" });
  }
  return completeOwnedAssessmentEvidence(evidence);
}

const providerResponse = (content: unknown, finishReason = "stop") =>
  new Response(JSON.stringify({
    choices: [{ finish_reason: finishReason, message: { content: typeof content === "string" ? content : JSON.stringify(content) } }],
    usage: { prompt_tokens: 30, completion_tokens: 50 },
  }));

function stimulusFixture(f: Awaited<ReturnType<typeof savedFixture>>, material: StimulusContent[]) {
  const slots = planGuidedStimulus(f.plan, f.template);
  const scopeIds = [...new Set(slots.map((slot) => slot.scope.id))];
  const stimuli = slots.map((slot, index) => {
    const scope = material[scopeIds.indexOf(slot.scope.id)];
    if (slot.type === "data_table") return { slotId: slot.slotId, type: slot.type, ...scope.table };
    const position = slots.slice(0, index).filter((previous) => previous.scope.id === slot.scope.id && previous.type === "text_extract").length;
    return { slotId: slot.slotId, type: slot.type, sourceLine: "Original material for this assessment", ...scope.extracts![position] };
  });
  const rows = f.rows.map((row, index) => {
    const assignedSlots = slots.filter((slot) => slot.partIds.includes(row.id));
    if (!assignedSlots.length) return row;
    const labels = (f.assessedTasks[index].uses ?? [0]).map((position) => assignedSlots[position].displayLabel);
    const text = `${row.task} Use ${labels.join(" and ")}.`;
    return {
      ...row,
      task: text,
      question_text: text,
    };
  });
  return { ...f, rows, slots, stimuli };
}

const businessFixture = async () => stimulusFixture(await savedFixture("Business", businessTasks, {
  course: "9BS0", component: "9BS0/02", topic: "Business finance and operations", business: true,
}), businessMaterials);

const historyOptionsFixture = async () => stimulusFixture(await savedFixture("History", [
  [{ text: "Evaluate how convincing the interpretations are about the aims of Peter the Great's reforms.",
    answer: "Compare how each interpretation explains reform, considering the historical context and limits of its argument.",
    marks: 30, resource: "passage", passageCount: 3, uses: [0, 1, 2], response: "long_form" }],
  [{ text: "Assess how far war determined Peter the Great's policies.",
    answer: "Weigh military pressures against dynastic politics, trade and administrative change.", marks: 25, response: "long_form" }],
  [{ text: "Evaluate the impact of Peter the Great's reforms on the nobility.",
    answer: "Consider obligations of service, access to office and the continued political influence of elite households.", marks: 25, response: "long_form" }],
  [{ text: "Assess the significance of religious policy in Peter the Great's approach to government.",
    answer: "Balance changes to church administration and oversight against other priorities of his government.", marks: 25, response: "long_form" }],
], { course: "7042", component: "7042/1E", topic: "Peter the Great", historyChoices: true }), [{
  extracts: [
    { title: "The cost of war", paragraphs: ["Maintaining armies forced the government to reorganise recruitment and taxation. Reforms often followed the urgent needs of battle, supply and shipbuilding. In this account, the expansion of military capacity explains the shape and timing of many administrative changes."] },
    { title: "Managing elite service", paragraphs: ["Compulsory service and new routes into administration gave the monarch ways to direct the ambitions of elite families. The reforms had political purposes within the state even when their immediate implementation depended on provincial officials and long-standing local networks."] },
    { title: "Foreign knowledge", paragraphs: ["Travel and contact with foreign specialists created opportunities to introduce different technical practices. The changes were uneven: borrowing a tool or a way of training workers was easier than transforming social customs. Reform had practical and cultural motives that could overlap."] },
  ],
}]);

async function publication(result: Awaited<ReturnType<typeof extract>>, f: Awaited<ReturnType<typeof savedFixture>>, overrides: Record<string, unknown> = {}) {
  return boundaryHandler("publish-exam", structuredClone(result.drafts),
    f.mode === "full_mock" ? "full_mock" : "short_practice", "paper_1", f.snapshot, [], false, {
      subject_id: f.subject,
      insert_figures: result.exam.insert_figures,
      ...overrides,
    });
}

it("generates and publishes 9BS0/02 with separate material for both saved 50-mark question groups", async () => {
  const f = await businessFixture();
  expect(f.slots.map(({ type, scope }) => [type, scope.kind, scope.title])).toEqual([
    ["text_extract", "section", "Section A"], ["text_extract", "section", "Section A"], ["data_table", "section", "Section A"],
    ["text_extract", "section", "Section B"], ["text_extract", "section", "Section B"], ["data_table", "section", "Section B"],
  ]);
  const r = await extract({
    stimulusResponse: () => providerResponse({ stimuli: f.stimuli }),
  }, "full_mock", "paper_1", f);
  expect(String(r.error ?? "")).toBe("");
  expect(r.exam.extraction_status).toBe("completed");
  expect(r.stimulusCalls).toHaveLength(1);
  expect(r.generationCalls).toHaveLength(1);
  expect(r.repairCalls).toEqual([]);
  const questionPrompt = r.generationCalls[0].messages.map(({ content }: { content: string }) => content).join("\n");
  expect(questionPrompt).toContain("Nettle Works makes reusable lunch boxes");
  expect(questionPrompt).toContain("Fenby Grocer offers grocery deliveries");
  expect(questionPrompt).toContain("18000");
  expect(r.drafts.map(({ question_number, marks }) => [question_number, marks]))
    .toEqual(f.plan.parts.map(({ questionNumber, marks }) => [questionNumber, marks]));
  expect(r.drafts.map(({ question_text }) => question_text)).toEqual(f.rows.map(({ question_text }) => question_text));
  expect(r.exam.insert_figures.map(({ displayLabel }: { displayLabel: string }) => displayLabel))
    .toEqual(["Booklet Extract A", "Booklet Extract B", "Booklet Extract C", "Booklet Extract D", "Booklet Extract E", "Booklet Extract F"]);
  expect(JSON.stringify(r.exam.insert_figures)).not.toContain("£5 per unit");
  expect(r.drafts.find(({ question_number }) => question_number === "2(a)")?.diagram_config?.datasets[0].data.map(({ y }: { y: number }) => y))
    .toEqual([180, 130, 80, 260, 210]);
  const handler = await publication(r, f);
  const response = await handler.run({ draftId: "exam" });
  expect(response.status, await response.clone().text()).toBe(200);
  const questions = handler.writes.find(({ table }) => table === "exam_questions")!.value;
  expect(questions.map(({ question_text }: { question_text: string }) => question_text)).toEqual(f.rows.map(({ question_text }) => question_text));
  expect(questions.find(({ question_number }: { question_number: string }) => question_number === "2(a)").diagram_config)
    .toEqual(r.drafts.find(({ question_number }) => question_number === "2(a)")?.diagram_config);
  const pdf = await boundaryHandler("generate-student-pdf",
    questions.map((question: Record<string, unknown>, index: number) => ({ ...question, id: `published-${index}` })),
    "full_mock", "paper_1", f.snapshot, [], false, {
      user_id: "owner", subject_id: f.subject, title: "Business Paper 2", insert_figures: r.exam.insert_figures,
    });
  const pdfResponse = await pdf.run({ contentType: "exam", contentId: "exam" });
  expect(pdfResponse.status, await pdfResponse.clone().text()).toBe(200);
  const { pdfData } = await pdfResponse.json();
  expect(pdfData.insert_figures.map(({ displayLabel }: { displayLabel: string }) => displayLabel))
    .toEqual(r.exam.insert_figures.map(({ displayLabel }: { displayLabel: string }) => displayLabel));
  expect(pdfData.insert_figures[0].paragraphs).toEqual(businessMaterials[0].extracts![0].paragraphs);
  expect(JSON.stringify(pdfData)).not.toMatch(/correct_answer|marking_key|£5 per unit/);
});

it("uses the same booklet contract for a short Economics case study", async () => {
  const f = stimulusFixture(await savedFixture("Economics", economicsTasks, {
    course: "ECN01", component: "Markets", topic: "Demand", sectionTitle: "Case study",
  }), economicsMaterials);
  expect(f.slots).toHaveLength(3);
  expect(f.slots.every(({ scope }) => scope.kind === "section")).toBe(true);
  const r = await extract({
    stimulusResponse: () => providerResponse({ stimuli: f.stimuli }),
  }, "short_practice", "paper_1", f);
  expect(String(r.error ?? "")).toBe("");
  expect(r.exam.extraction_status).toBe("completed");
  expect(r.exam.insert_figures).toHaveLength(3);
  expect(r.drafts.map(({ question_text }) => question_text)).toEqual(f.rows.map(({ question_text }) => question_text));
});

it("chooses two passages for a History source comparison", async () => {
  const f = stimulusFixture(await savedFixture("History", [[
    { text: "Explain one reason the harbour official supported the new rule.",
      answer: "The official argues that safer berths would attract merchants and improve the port's reputation.", marks: 4, uses: [0] },
    { text: "Assess how far the two accounts agree about the impact of the new rule.",
      answer: "Both acknowledge a change to harbour operations. The official stresses security and long-term trade, while the boat owner emphasises immediate cost and access.", marks: 12, response: "long_form", uses: [0, 1] },
  ]], { course: "HIS01", component: "Historical evidence", topic: "Trade and port regulation", sectionTitle: "Source comparison" }), [{
    extracts: [
      { title: "Report from a harbour official", paragraphs: ["The harbour committee has agreed that trading boats will berth in numbered places and that each berth will be inspected before winter. In my view, visitors will be more willing to lodge valuable cargo here if they know which part of the quay has been checked and who is responsible for it."] },
      { title: "Letter from a boat owner", paragraphs: ["The berth inspection may reassure the merchants, but small boat owners are being asked to pay for repairs at a difficult time. The places assigned to us are farther from the market, where our customers usually meet us. I expect the larger firms to benefit first, if trade grows at all."] },
    ],
  }]);
  expect(f.slots.map(slot => slot.type)).toEqual(["text_extract", "text_extract"]);
  const result = await extract({ stimulusResponse: () => providerResponse({ stimuli: f.stimuli }) }, "short_practice", "paper_1", f);
  expect(String(result.error ?? "")).toBe("");
  expect(result.exam.extraction_status).toBe("completed");
  expect(result.exam.insert_figures.map(({ type }: { type: string }) => type)).toEqual(["text_extract", "text_extract"]);
});

it("generates AQA 7042/1E with three compulsory extracts and publishes all three essay alternatives", async () => {
  const fixture = await historyOptionsFixture();
  expect(fixture.plan).toMatchObject({
    totalMarks: 80,
    partCount: 4,
    choiceSections: [{ title: "Section B", answerCount: 2, parentIds: ["2", "3", "4"] }],
  });
  expect(fixture.slots.map(({ displayLabel }) => displayLabel))
    .toEqual(["Booklet Extract A", "Booklet Extract B", "Booklet Extract C"]);
  const result = await extract({ stimulusResponse: () => providerResponse({ stimuli: fixture.stimuli }) },
    "full_mock", "paper_1", fixture);
  expect(String(result.error ?? "")).toBe("");
  expect(result.exam.extraction_status).toBe("completed");
  expect(result.stimulusCalls).toHaveLength(1);
  expect(result.drafts.map(({ question_number, marks }) => [question_number, marks])).toEqual([
    ["1", 30], ["2", 25], ["3", 25], ["4", 25],
  ]);
  expect(result.drafts[0].question_text).toMatch(/Booklet Extract A.*Booklet Extract B.*Booklet Extract C/);
  const publish = await publication(result, fixture, { status: "draft" });
  const response = await publish.run({ draftId: "exam" });
  expect(response.status, await response.clone().text()).toBe(200);
  expect(await response.json()).toEqual({ examId: "exam", questionsPublished: 4 });
  expect(publish.writes.map(({ table }) => table)).toEqual(["publish_exam_question_choices"]);
  const { p_rows: rows, p_context: context, p_insert_figures: figures } = publish.writes[0].value;
  expect(rows.map(({ question }: { question: { root_question_number: string; marks: number } }) =>
    [question.root_question_number, question.marks])).toEqual([["1", 30], ["2", 25], ["3", 25], ["4", 25]]);
  expect(context.profile_template.plan.totalMarks).toBe(80);
  expect(figures).toEqual(result.exam.insert_figures);
});

it("keeps an optional paper unpublished when generation omits an essay or publication loses an extract", async () => {
  const fixture = await historyOptionsFixture();
  const incomplete = await extract({
    stimulusResponse: () => providerResponse({ stimuli: fixture.stimuli }),
    generationResponse: (_request, questions) =>
      providerResponse({ questions: questions.filter(question => question.question_number !== "4") }),
  }, "full_mock", "paper_1", fixture);
  expect(String(incomplete.error ?? "")).toMatch(/4/);
  expect(incomplete.exam.extraction_status).not.toBe("completed");

  const result = await extract({ stimulusResponse: () => providerResponse({ stimuli: fixture.stimuli }) },
    "full_mock", "paper_1", fixture);
  expect(String(result.error ?? "")).toBe("");
  const cases = [
    { drafts: result.drafts.slice(0, -1), insert_figures: result.exam.insert_figures },
    { drafts: result.drafts, insert_figures: result.exam.insert_figures.slice(0, -1) },
  ];
  for (const { drafts, insert_figures } of cases) {
    const publish = await publication({ ...result, drafts }, fixture, { status: "draft", insert_figures });
    const response = await publish.run({ draftId: "exam" });
    expect(response.status, await response.clone().text()).toBe(422);
    expect(publish.writes.map(({ table }) => table)).toEqual(["exams"]);
    expect(publish.writes[0].value.extraction_status).toBe("failed");
  }
});

it("reuses one immutable table across a STEM investigation and its completion batch", async () => {
  const f = stimulusFixture(await savedFixture("Chemistry", stemTasks, {
    course: "CHEM01", component: "Practical skills", topic: "Heat transfer", sectionTitle: "Cooling investigation",
  }), stemMaterials);
  expect(f.slots).toHaveLength(1);
  expect(f.slots[0]).toMatchObject({ type: "data_table", displayLabel: "Booklet Investigation A" });
  const r = await extract({
    stimulusResponse: () => providerResponse({ stimuli: f.stimuli }),
    generationResponse: (_request, rows, call) => call === 1
      ? providerResponse('{"questions":[' + JSON.stringify(rows[0]) + ',{"question_number":', "length")
      : providerResponse({ questions: rows.filter(({ question_number }) => question_number === "1(b)") }),
  }, "short_practice", "paper_1", f);
  expect(String(r.error ?? "")).toBe("");
  expect(r.exam.extraction_status).toBe("completed");
  expect(r.stimulusCalls).toHaveLength(1);
  expect(r.generationCalls).toHaveLength(2);
  const completionPrompt = r.generationCalls[1].messages.map(({ content }: { content: string }) => content).join("\n");
  expect(completionPrompt).toMatch(/already written sibling data/i);
  expect(completionPrompt).toContain("Beaker cooling measurements");
  expect(completionPrompt).toContain("Booklet Investigation A");
  expect(r.exam.insert_figures).toHaveLength(1);
  expect(r.drafts.map(({ question_text }) => question_text)).toEqual(f.rows.map(({ question_text }) => question_text));
  expect(r.drafts.every(({ diagram_config }) => diagram_config == null)).toBe(true);
});

it.each(["missing", "invented", "out-of-scope"] as const)("blocks a %s question reference", async kind => {
  const f = await businessFixture();
  const r = await extract({
    stimulusResponse: () => providerResponse({ stimuli: f.stimuli }),
    generationResponse: (_request, rows) => providerResponse({
      questions: rows.map((row) => {
        if (row.question_number !== "1(a)") return row;
        const text = kind === "missing" ? businessTasks[0][0].text : row.task.replace(
          "Booklet Extract C", kind === "invented" ? "Booklet Extract Z" : "Booklet Extract D",
        );
        return { ...row, task: text, question_text: text };
      }),
    }),
  }, "full_mock", "paper_1", f);
  expect(String(r.error)).toMatch(/stimulus|booklet|extract/i);
  expect(r.exam.extraction_status).not.toBe("completed");
  expect(r.stimulusCalls).toHaveLength(1);
  expect(r.generationCalls.length).toBeGreaterThan(0);
});

it("blocks conflicting shared tables before any question is generated", async () => {
  const f = stimulusFixture(await savedFixture("Chemistry", stemTasks, {
    course: "CHEM01", component: "Practical skills", topic: "Heat transfer", sectionTitle: "Cooling investigation",
  }), stemMaterials);
  const original = f.stimuli[0];
  const r = await extract({
    stimulusResponse: () => providerResponse({ stimuli: [
      original,
      { ...original, rows: [[0, 66, 66], [5, 55, 60], [10, 44, 56]] },
    ] }),
  }, "short_practice", "paper_1", f);
  expect(String(r.error)).toMatch(/stimulus|booklet/i);
  expect(r.exam.extraction_status).not.toBe("completed");
  expect(r.stimulusCalls.length).toBeGreaterThan(0);
  expect(r.generationCalls).toHaveLength(0);
  expect(r.drafts).toEqual([]);
});

it("rejects a contradictory calculation that cites a valid investigation table", async () => {
  const f = stimulusFixture(await savedFixture("Chemistry", stemTasks, {
    course: "CHEM01", component: "Practical skills", topic: "Heat transfer", sectionTitle: "Cooling investigation",
  }), stemMaterials);
  const result = await extract({
    stimulusResponse: () => providerResponse({ stimuli: f.stimuli }),
    generationResponse: (_request, rows) => providerResponse({
      questions: rows.map(row => row.question_number === "1(a)"
        ? { ...row, correct_answer: "54 − 46 = 9 °C." }
        : row),
    }),
  }, "short_practice", "paper_1", f);
  expect(String(result.error)).toMatch(/numeric substitution/i);
  expect(result.exam.extraction_status).toBe("failed");
  expect(result.drafts).toEqual([]);
});

it("blocks publication while booklet generation is active or if its stored material is lost", async () => {
  const f = await businessFixture();
  const r = await extract({
    stimulusResponse: () => providerResponse({ stimuli: f.stimuli }),
  }, "full_mock", "paper_1", f);
  expect(r.exam.extraction_status, String(r.error ?? "")).toBe("completed");
  for (const extraction_status of ["extracting", "failed"]) {
    const active = await publication(r, f, { extraction_status });
    expect((await active.run({ draftId: "exam" })).status).toBe(409);
    expect(active.writes).toEqual([]);
  }
  const missing = await publication(r, f, { insert_figures: [] });
  const response = await missing.run({ draftId: "exam" });
  expect(response.status, await response.clone().text()).toBe(422);
  expect(missing.writes.some(({ table }) => table === "exam_questions")).toBe(false);
});

it("generates a standalone paper without changing the saved layout or adding shared material", async () => {
  const f = await savedFixture("Sociology", [[{
    text: "Explain one advantage of a longitudinal study.",
    answer: "Following the same participants over time helps identify changes in their attitudes.",
    marks: 3,
  }]], { course: "SOC01", component: "Research methods", topic: "Longitudinal studies" });
  const result = await extract({
    stimulusResponse() { throw new Error("Standalone questions should not request shared material."); },
  }, "short_practice", "paper_1", f);
  expect(String(result.error ?? "")).toBe("");
  expect(result.exam.extraction_status).toBe("completed");
  expect(result.exam.insert_figures ?? []).toEqual([]);
  expect(result.stimulusCalls).toHaveLength(0);
  expect(result.generationCalls).toHaveLength(1);
  expect(result.drafts).toMatchObject([{ question_number: "1", marks: 3, question_text: f.rows[0].question_text }]);
});

const crusadesFixture = async () => stimulusFixture(await savedFixture("History", [
  [{ text: "Using historical context, assess how convincing the arguments are about the survival of the Crusader states.",
    answer: "Weigh each interpretation against the context of regional rivalry, military aid and economic ties.",
    marks: 30, resource: "passage", passageCount: 3, uses: [0, 1, 2], response: "long_form" }],
  [{ text: "Assess how far political rivalry shaped relations between Byzantium and the West from 1071 to 1091.",
    answer: "Weigh political rivalries against commercial ties and religious division.", marks: 25, response: "long_form" }],
  [{ text: "Evaluate the importance of port cities in the development of the Latin East between 1099 and 1149.",
    answer: "Consider coastal trade and supply routes alongside inland settlement and military alliances.", marks: 25, response: "long_form" }],
  [{ text: "Assess the extent of change in Muslim leadership in the years 1149–1187.",
    answer: "Compare the aims and resources of successive rulers and assess political continuity.", marks: 25, response: "long_form" }],
], { course: "7042", component: "7042/1A", topic: "The Age of the Crusades, c1071–1204", historyChoices: true,
  assessmentClauses: [
    "There will be a compulsory question in Section A testing students’ ability to analyse and evaluate the views of historians (AO3).",
    "Section B will contain three essay questions of which students are required to answer two. Each essay tests AO1 and assesses historical understanding of developments and issues within a broad and coherent chronology, covering a minimum of 20 years. Thus, questions with a narrow focus, such as those focused on specific events, will not be set.",
  ] }), [{
  extracts: ["Regional rivalries", "Overseas reinforcements", "Maritime commerce"].map((title, i) => ({
    title, paragraphs: [title + " mattered more than any other factor in the survival of the early settlements. " +
      ["Divisions among neighbouring rulers limited the scale of the threats and opened up opportunities for local alliances and truces.",
       "New arrivals strengthened garrisons and allowed rulers to defend vulnerable territory while mounting campaigns further afield.",
       "Access to coastal markets and shipping sustained the movement of supplies and gave rulers a valuable source of regular income."][i]],
  })),
}]);

const utilityError = "Using Booklet Extract A, Booklet Extract B and Booklet Extract C, assess the value of these three extracts to an historian studying the Crusader states.";

it("recovers scoped assessment rules from a v1 profile and enforces them through 1A publication", async () => {
  const f = await crusadesFixture();
  const snapshot = f.snapshot.profile_template!;
  const plan = templateSnapshotPlan(JSON.parse(JSON.stringify(snapshot)))!;
  expect(plan.parts.map(p => p.assessmentRule)).toEqual([
    { taskFamily: "interpretation_evaluation" }, ...Array(3).fill({ minimumYears: 20, excludeSingleEvent: true }),
  ]);
  expect(JSON.stringify(snapshot)).not.toContain("Each essay tests AO1");
  const changed = structuredClone(snapshot);
  delete changed.plan!.parts[1].assessmentRule;
  expect(() => templateSnapshotPlan(changed)).toThrow(/Snapshot plan/);
  const altered = structuredClone(snapshot);
  altered.context.evidence!.assessmentRules![1].rule.minimumYears = 1;
  expect(() => templateSnapshotPlan(altered)).toThrow(/Frozen evidence binding/);

  const r = await extract({ stimulusResponse: () => providerResponse({ stimuli: f.stimuli }) }, "full_mock", "paper_1", f);
  expect(String(r.error ?? "")).toBe("");
  expect(r.stimulusCalls).toHaveLength(1);
  expect(JSON.stringify(r.stimulusCalls)).toContain("interpretation_evaluation");
  expect(r.generationCalls).toHaveLength(1);
  expect(JSON.stringify(r.generationCalls)).toContain("at least 20 years");
  expect(r.repairCalls).toHaveLength(0);
  const valid = await publication(r, f, { status: "draft" });
  expect((await valid.run({ draftId: "exam" })).status).toBe(200);
  for (const [i, question_text] of [utilityError, "Assess the extent of change from 1095 to 1099."].entries()) {
    const drafts = structuredClone(r.drafts);
    drafts[i].question_text = question_text;
    const invalid = await publication({ ...r, drafts }, f, { status: "draft" });
    expect((await invalid.run({ draftId: "exam" })).status).toBe(422);
    expect(invalid.writes.map(w => w.table)).toEqual(["exams"]);
  }
});

it("checks resumed questions against frozen rules and repairs only the defective task using its original booklet", async () => {
  const f = await crusadesFixture();
  const plan = templateSnapshotPlan(f.snapshot.profile_template)!;
  const stimulus = parseGuidedStimulus({ stimuli: f.stimuli }, f.slots);
  const checkpoint = { row: {
    plan_key: await checkpointPlanKey(plan),
    stimulus: stimulus.map(asset => ({ ...asset, sourceLine: "Adapted from a book (2000)" })),
    rows: f.rows.map((r, i) => i ? r : { ...r, task: utilityError, question_text: utilityError }),
  } };
  const r = await extract({ checkpoint, repair: () => ({ parts: [f.rows[0]] }) }, "full_mock", "paper_1", f);
  expect(String(r.error ?? "")).toBe("");
  expect(r.stimulusCalls).toHaveLength(0);
  expect(r.generationCalls).toHaveLength(0);
  expect(r.repairCalls).toHaveLength(1);
  expect(JSON.stringify(r.repairCalls)).toContain("how convincing");
  expect(r.drafts.map(d => d.question_text)).toEqual(f.rows.map(row => row.question_text));
  expect(r.exam.insert_figures).toEqual(stimulus);
  expect(checkpoint.row).toBeNull();
});
