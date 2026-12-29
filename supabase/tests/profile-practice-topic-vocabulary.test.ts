// @vitest-environment node
import { build } from "esbuild";
import vm from "node:vm";
import { z } from "zod";
import { beforeAll, describe, expect, it } from "vitest";
import { prepareProfileSave } from "../functions/_shared/profile-builder-service";
import { evidenceFingerprint } from "../functions/_shared/profile-evidence";
import { snapshotTemplate } from "../functions/_shared/profile-template-context";
import { checksum } from "../functions/_shared/profile-template";
import { ownerEvidence, syllabus, templateFixture } from "./profile-builder-fixtures";
import { paper2Snapshot } from "./aqa-paper2-fixtures";

const leaves = ["1.1.1 Market research", "1.1.2 Market positioning", "1.1.3 Price elasticity of demand"];
const catalogueTopics = ["Marketing", "People"];
let code: string;

beforeAll(async () => {
  const bundle = await build({
    entryPoints: ["supabase/functions/_shared/practice-generation.ts"],
    bundle: true, write: false, platform: "node", format: "cjs", logLevel: "silent",
    plugins: [{ name: "controlled-practice-transport", setup(builder) {
      builder.onResolve({ filter: /^https:\/\// }, ({ path }) => ({ path, namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, ({ path }) => ({
        loader: "js",
        contents: path.includes("supabase-js") ? "export const createClient=()=>globalThis.client;"
          : path.includes("zod@") ? "export const z=globalThis.z;"
          : path.includes("pdfjs") ? 'export const getDocument=()=>{throw Error("No PDF transport in this fixture")};'
          : (() => { throw Error(`Unexpected external module: ${path}`); })(),
      }));
    } }],
  });
  code = bundle.outputFiles[0].text;
});

const maths = ["Topic 2 – Algebra and functions", "Topic 3 – Coordinate geometry in the ( x, y ) plane"];
async function savedContext(isMaths = false, course?: "fr"|"history") {
  const topics = course==="history" ? ["Reform","Employment"] : course==="fr" ? ["Analyse","Probabilités"] : isMaths ? maths : leaves;
  const template = templateFixture(), evidence = await ownerEvidence();
  template.identity = { ...template.identity, subject: "Business", course: "BUS101" };
  if (isMaths) template.identity = {
    country:"GB",educationSystem:"England",stage:"Sixth form",qualification:"A-level",
    subject:"Mathematics",organisation:"Pearson Edexcel",course:"9MA0",component:"9MA0/01",
    specificationVersion:"2026",tier:"not_tiered",
  };
  if (course==="fr") template.identity = {...template.identity,country:"FR",educationSystem:"France",
    organisation:"Ministère",stage:"Terminale",qualification:"Baccalauréat",course:"Mathématiques",
    sourceLanguage:"fr",outputLanguage:"fr",component:"Épreuve écrite"};
  if (course==="history") template.identity = {...template.identity,subject:"History",course:"History",component:"Historical sources"};
  template.mode = "full_mock";
  template.topics = [...topics];
  // The third saved leaf deliberately has no part in the paper layout.
  template.sections[0].groups[0].parts.forEach((part, index) => { part.topic = topics[index]; });
  const text = syllabus.replace("BIO101", template.identity.course).replace("Cells and Enzymes", topics.join(" and "));
  evidence.identity = template.identity;
  evidence.facts.topics = [...topics];
  evidence.documents[0].checksum = await checksum(text);
  evidence.documents[0].locations[0].text = text;
  evidence.claims.find((claim) => claim.field === "topics")!.quote = topics.join(" and ");
  evidence.topicDetails = topics.map((topic) => ({
    topic, path: ["Marketing"], sources: [{ documentId: evidence.documents[0].id, page: 1, text }],
  }));
  const saved = prepareProfileSave({
    proposalVersion: 1, promptVersion: 1, origin: "source_backed_ai", template,
    evidence, evidenceVersion: await evidenceFingerprint(evidence), presetId: null, profileSettings: null,
  }, template);
  const snapshot = snapshotTemplate({ ...saved.settings, profile_template: saved.context })!;
  return {
    context_version: 2, resolved_by: "server", profile_id: "profile", subject_name: template.identity.subject,
    exam_board: template.identity.organisation, educational_tier: template.identity.qualification,
    assessment_tier: "not_tiered", course_id: snapshot.plan!.courseId, paper_id: "Final",
    component_code: "Final", paper_contract: null, profile_template: snapshot,
  };
}

function questions(topic: string, biology = false) {
  return [
    {
      question_number: "1", question_type: "short_answer", marks: 2, subtopic: topic, difficulty_level: "easy",
      question_text: biology ? "Describe how insulin lowers blood glucose concentration." : "Explain how market research can reduce uncertainty for a business.",
      correct_answer: biology ? "Insulin causes cells to absorb glucose and promotes conversion of glucose to glycogen."
        : "Research identifies customer needs. The business can use this evidence when choosing a product to offer.",
    },
    {
      question_number: "2", question_type: "short_answer", marks: 2, subtopic: topic, difficulty_level: "medium",
      question_text: biology ? "Explain why negative feedback is needed to control blood glucose concentration." : "Explain one limitation of a small customer survey for a business decision.",
      correct_answer: biology ? "Negative feedback detects changes from the normal concentration and reverses them to maintain stable conditions."
        : "A small sample may not represent all customers. Demand estimates may therefore be unreliable.",
    },
  ];
}

async function generate(options: {
  manualLanguage?: string; requested?: string[]; returnedTopic?: string; invalidAttempts?: number; legacy?: boolean;
  settings?: Record<string,unknown>; course?:"fr"|"history"; maths?: boolean; reply?: (attempt:number) => unknown[];
} = {}) {
  const context: Record<string, any> = options.manualLanguage ? {
    context_version: 2, resolved_by: "server", profile_id: "profile", subject_name: "Business",
    exam_board: "edexcel", educational_tier: "level3_a_level", output_language: options.manualLanguage,
  } : options.legacy ? { ...paper2Snapshot("higher", "short_practice"), profile_id: "profile" } : await savedContext(options.maths,options.course);
  const before = structuredClone(context);
  const requested = options.requested ?? [...leaves];
  const set: Record<string, any> = {
    id: "set", user_id: "owner", profile_id: "profile", subject_id: options.legacy ? "Biology" : "Business",
    exam_board: context.exam_board, educational_tier: context.educational_tier, generation_context: context,
    question_count: 2, question_format: "written_only", difficulty_level: "mixed", notes: "", subtopics: requested, ...options.settings,
  };
  const calls: any[] = [], writes: Array<{ table: string; op: string; value: any }> = [], reads: string[] = [], errors: any[] = [];
  const credits:string[]=[];
  const client = {rpc: async (_:string, body:any) => { credits.push(body.p_status);return {error:null}; }, from(table: string) {
    let op = "select", value: any;
    const query: Record<string, any> = {};
    for (const method of ["select", "insert", "update", "upsert", "delete", "eq", "neq", "in", "ilike", "gt", "order", "limit", "single", "maybeSingle"])
      query[method] = (...args: any[]) => {
        if (["insert", "update", "upsert", "delete"].includes(method)) { op = method; value = args[0]; }
        return query;
      };
    query.then = (resolve: any, reject: any) => {
      let data: any = [];
      if (op === "select") {
        reads.push(table);
        if (table === "resource_packs") data = {status:"ready",user_id:"owner"};
        if (table === "resource_items") data = [{id:"real-item",resource_type:"text_extract",source_label:"Source A",
          content_text:"The petition demanded shorter shifts for workers to prevent injury."}];
        if (table === "user_preferences") data = { curriculum_region: "england" };
        if (table === "student_cache_slots" || table === "question_generation_cache") data = null;
        if (table === "subject_subtopics") data = (options.legacy ? ["Homeostasis and response"] : catalogueTopics).map((subtopic) => ({ subtopic }));
      } else {
        writes.push({ table, op, value: structuredClone(value) });
        if (table === "practice_question_sets" && op === "update") Object.assign(set, value);
      }
      return Promise.resolve({ data, error: null }).then(resolve, reject);
    };
    return query;
  } };
  const runtime = {
    module: { exports: {} as { generateQuestionsInBackground: (setId: string, userId: string, row: unknown) => Promise<void> } },
    z, client, Request, Response, Headers, URL, TextEncoder, TextDecoder, crypto, structuredClone,
    setTimeout, clearTimeout, AbortController, AbortSignal,
    console: { log() {}, info() {}, warn() {}, error(...args: any[]) { errors.push(args); } },
    Deno: { env: { get: () => "fixture-only" } },
    fetch: async (url: string, request: { body: string }) => {
      expect(url).toBe("https://ai.gateway.lovable.dev/v1/chat/completions");
      const body = JSON.parse(request.body);
      calls.push(body);
      const rows = calls.length <= (options.invalidAttempts ?? 0) ? []
        : options.reply?.(calls.length) ?? questions(options.returnedTopic ?? requested[0] ?? leaves[0], options.legacy);
      return new Response(JSON.stringify({ model:"mock-flash",usage:{prompt_tokens:123,completion_tokens:45},choices: [{ finish_reason: "stop", message: {
        tool_calls: [{ function: { name: "generate_practice_questions", arguments: JSON.stringify({ questions: rows }) } }],
      } }] }));
    },
  };
  vm.runInNewContext(code, runtime);
  await runtime.module.exports.generateQuestionsInBackground("set", "owner", set);
  expect(context).toEqual(before);
  const rows = writes.find((write) => write.table === "practice_questions" && write.op === "insert")?.value;
  return { set, credits, calls, writes, reads, rows, errors, context };
}

function vocabulary(call: any): string[] {
  const prompt = call.messages.map((message: any) => message.content).join("\n");
  const match = prompt.match(/TOPIC TAG CONTROLLED VOCABULARY \(CRITICAL\):[\s\S]*?\n(\[[^\n]*\])\n/);
  expect(match, "the actual provider request must contain the saved leaf vocabulary").not.toBeNull();
  return JSON.parse(match![1]);
}

describe("generic profile practice topic vocabulary through real generation", () => {
  it("uses the complete saved leaf pool instead of catalogue labels or sampled paper parts", async () => {
    const result = await generate({ requested: [], returnedTopic: leaves[2] });
    expect(result.set.extraction_status, JSON.stringify(result.errors)).toBe("completed");
    expect(vocabulary(result.calls[0])).toEqual(leaves);
    expect(result.reads).not.toContain("subject_subtopics");
    expect(result.context.profile_template!.plan!.parts.some((part) => part.topic === leaves[2])).toBe(false);
    expect(result.context.profile_template!.context.evidence).not.toHaveProperty("topicDetails");
    expect(result.rows.map((row: any) => row.subtopic)).toEqual([leaves[2], leaves[2]]);
    expect(result.rows.every((row: any) => row.profile_id === "profile" && row.set_id === "set")).toBe(true);
  });

  it("narrows the provider vocabulary to a requested saved leaf, retaining the original label", async () => {
    const result = await generate({ requested: [leaves[2].toLowerCase()], returnedTopic: leaves[2] });
    expect(result.set.extraction_status, JSON.stringify(result.errors)).toBe("completed");
    expect(vocabulary(result.calls[0])).toEqual([leaves[2]]);
    expect(result.rows.map((row: any) => row.subtopic)).toEqual([leaves[2], leaves[2]]);
  });

  it.each([{ requested: ["PED"] }])("keeps free-text requests inside the full saved scope: $requested", async ({ requested }) => {
    const result = await generate({ requested, returnedTopic: leaves[2] });
    expect(result.set.extraction_status, JSON.stringify(result.errors)).toBe("completed");
    expect(vocabulary(result.calls[0])).toEqual(leaves);
  });

  it("keeps a free-text focus from widening explicit saved selections",async()=>{
    const r=await generate({requested:[leaves[0],"PED"],returnedTopic:leaves[2]});
    expect(vocabulary(r.calls[0])).toEqual([leaves[0]]);
    expect(r.set.extraction_error).toContain("outside the selected quiz topics");
  });

  it.each([
    [leaves[0], "outside the selected quiz topics"],
    [`${leaves[2]} extension`, "outside the saved topic scope"],
    [catalogueTopics[0], "outside the saved topic scope"],
  ])("rejects unsupported generated tag %s before inserting rows", async (returnedTopic, error) => {
    const result = await generate({ requested: [leaves[2]], returnedTopic });
    expect(vocabulary(result.calls[0])).toEqual([leaves[2]]);
    expect(result.set.extraction_status).toBe("failed");
    expect(result.set.extraction_error).toContain(error);
    expect(result.rows).toBeUndefined();
  });

  it("retains the authoritative vocabulary through the third provider attempt", async () => {
    const result = await generate({ requested: [leaves[2]], returnedTopic: leaves[2], invalidAttempts: 2 });
    expect(result.set.extraction_status, JSON.stringify(result.errors)).toBe("completed");
    expect(result.calls).toHaveLength(3);
    for (const call of result.calls) expect(vocabulary(call)).toEqual([leaves[2]]);
    expect(result.rows.map((row: any) => row.subtopic)).toEqual([leaves[2], leaves[2]]);
  });

  it("preserves the subject_subtopics lookup and vocabulary for a legacy reviewed course", async () => {
    const topic = "Homeostasis and response";
    const result = await generate({ legacy: true, requested: [topic], returnedTopic: topic });
    expect(result.set.extraction_status, JSON.stringify(result.errors)).toBe("completed");
    expect(result.reads).toContain("subject_subtopics");
    const prompt = result.calls[0].messages.map((message: any) => message.content).join("\n");
    expect(prompt).toContain(`do not change capitalisation:\n${topic}\n`);
    expect(result.rows.map((row: any) => row.subtopic)).toEqual([topic, topic]);
  });
});

const mathsRows = () => [
  [String.raw`Express $\frac{x+17}{(2x-1)(x+3)}$ in partial fractions.`,String.raw`$5/(2x-1)-2/(x+3)$`],
  ["Solve $x^2-5x+6=0$.","$x=2$ or $x=3$"],
  ["Find the midpoint of the line segment joining $(1,2)$ and $(5,6)$.","$(3,4)$"],
  ["Determine the gradient of a straight line perpendicular to $y=2x+7$.","$-1/2$"],
].map(([question_text,correct_answer],i)=>({question_number:String(i+1),question_text,correct_answer,
  marks:3, question_type:"short_answer", subtopic:maths[i<2?0:1], difficulty_level:" Medium "}));
const mathsQuiz = {
  maths:true, requested:maths, settings:{subject_id:"Mathematics",set_name:"Graphs and Transformations h",
    question_count:4,written_count:4,mcq_count:0,difficulty_level:"medium",difficulty_mode:"fixed",resource_mode:"none"},
};
describe("targeted practice generation",()=>{
  it("accepts capitalised difficulty and partial fractions in one call",async()=>{
    const r=await generate({...mathsQuiz,reply:mathsRows});
    expect(new TextEncoder().encode(JSON.stringify(r.calls[0])).length).toBeLessThan(10000);
    expect(JSON.stringify(r.calls[0])).not.toContain("full_mock");
    expect(r.rows.map((row:any)=>row.subtopic)).toEqual([maths[0],maths[0],maths[1],maths[1]]);
    expect(r.set.extraction_status,r.set.extraction_error).toBe("completed");
    expect(r.rows.map((q:any)=>q.difficulty_level)).toEqual(Array(4).fill("medium"));
    expect(r.calls).toHaveLength(1);
    expect(r.credits).toEqual(["reserved","charged"]);
    expect(r.writes.find(w=>w.table==="ai_usage_tracking")?.value).toMatchObject({model:"mock-flash",input_tokens:123,output_tokens:45});
  });
  it("repairs just an invalid scored part and preserves its neighbours",async()=>{
    const r=await generate({...mathsQuiz,reply:n=>n===1?mathsRows().map((q,i)=>i===1?{...q,question_text:"A polynomial has degree two."}:q):[mathsRows()[1]]});
    expect(r.set.extraction_status,r.set.extraction_error).toBe("completed");
    expect(r.calls).toHaveLength(2);
    expect(r.calls[1].tools[0].function.description).toContain("exactly 1");
    expect(r.rows.map((q:any)=>q.question_number)).toEqual(["1","2","3","4"]);
    expect(r.credits).toEqual(["reserved","charged"]);
  });
});

it("refunds a single reservation after three rejected replies and records each provider receipt", async()=>{
  const result=await generate({...mathsQuiz,invalidAttempts:3});
  expect(result.set.extraction_status).toBe("failed");
  expect(result.credits).toEqual(["reserved","refunded"]);
  expect(result.writes.filter(w=>w.table==="provider_call_usage")).toHaveLength(3);
  expect(result.writes.filter(w=>w.table==="ai_usage_tracking")).toHaveLength(3);
  expect(result.rows).toBeUndefined();
});

it("keeps all settings while repairing one ambiguous MCQ on the third call",async()=>{
  const r=await generate({...mathsQuiz,settings:{...mathsQuiz.settings,question_format:"mixed",mcq_count:1,
    written_count:9,difficulty_mode:"increasing",notes:"Include exact answers."},reply:n=>{
    const first={...mathsRows()[0],question_type:"mcq",marks:1,difficulty_level:"easy",
      question_text:"Which is the value of $2^3$?",options:["2","4","8",n===1?"8":"16"],correct_answer:n===2?"A and C":"C"};
    return n===1?[first,...mathsRows().slice(1,3),{...mathsRows()[3],difficulty_level:"hard"}]:[first];
  }});
  expect(r.set.extraction_status,r.set.extraction_error).toBe("completed");
  expect(r.set).toMatchObject({written_count:3,mcq_count:1,question_count:4});
  expect(r.rows.map((q:any)=>q.difficulty_level)).toEqual(["easy","medium","medium","hard"]);
  expect(r.calls).toHaveLength(3);
  for(const call of r.calls) {
    expect(vocabulary(call)).toEqual(maths);
    expect(JSON.stringify(call.messages)).toContain("Include exact answers");
    expect(call.tools[0].function.parameters.properties.questions.items.properties).toHaveProperty("worked_solution");
  }
  expect(r.calls[2].tools[0].function.description).toContain("exactly 1");
});

it("accepts a standalone graph with its visible givens and repairs an inconsistent private scheme",async()=>{
  const graph={...mathsRows()[2],question_text:"Using the graph, determine the gradient of the line.",
    chart_data:{type:"line_chart",xAxisLabel:"x",yAxisLabel:"y",datasets:[{label:"y = 5x",data:[{x:0,y:0},{x:2,y:10}]}]},
    correct_answer:"Gradient = 5",worked_solution:"Gradient = 5"};
  const r=await generate({...mathsQuiz,reply:n=>n===1?[...mathsRows().slice(0,2),{...graph,worked_solution:"Gradient = 3"},mathsRows()[3]]:[graph]});
  expect(r.set.extraction_status,r.set.extraction_error).toBe("completed");
  expect(r.calls).toHaveLength(2);
  expect(r.rows[2]).toMatchObject({diagram_config:graph.chart_data,worked_solution:graph.worked_solution});
});

it("retains the international syllabus and language without unrelated media or paper rules",async()=>{
  const r=await generate({course:"fr",maths:true,requested:["Analyse"],reply:()=>questions("Analyse").map((q,i)=>({
    ...q,question_text:i?"Déterminer la dérivée de $x^3$.":"Calculer la dérivée de $x^2$.",correct_answer:i?"$3x^2$":"$2x$"}))});
  expect(r.set.extraction_status,r.set.extraction_error).toBe("completed");
  expect(r.calls).toHaveLength(1);
  const brief=JSON.stringify(r.calls[0]);
  expect(brief).toContain("French (fr)");
  expect(brief).toContain("Baccalauréat");
  expect(brief).not.toMatch(/chart_data|graph_plotting|table_grid|Probabilités|GCSE|full_mock/);
});

it.each(["uploaded","ai_generated"])("binds %s humanities sources through a targeted retry",async resource_mode=>{
  const rows=questions("Reform").map((q,i)=>({...q,
    question_text:i?"Using Source A, explain why the workers demanded shorter shifts.":"Using Source A, identify one demand of the petition.",
    correct_answer:i?"Preventing injuries.":"Shorter shifts."}));
  const r=await generate({requested:["Reform"],course:"history",settings:{subject_id:"History",resource_pack_id:"pack",resource_mode},
    reply:n=>n===1?[rows[0],{...rows[1],question_text:"Using Source B, explain the purpose of the petition."}]:[rows[1]]});
  expect(r.set.extraction_status,r.set.extraction_error).toBe("completed");
  expect(r.calls).toHaveLength(2);
  for(const call of r.calls) expect(JSON.stringify(call.messages)).toContain("The petition demanded shorter shifts");
  expect(r.rows.map((row:any)=>row.resource_item_ids)).toEqual([["real-item"],["real-item"]]);
});

it("stops before a provider call for an unavailable pack",async()=>{
  const r=await generate({settings:{resource_mode:"uploaded"}});
  expect(r.calls).toHaveLength(0);
  expect(r.set.extraction_status).toBe("failed");
  expect(r.credits).toEqual([]);
});

it("uses the chosen language on the first manual quiz request and repair", async () => {
  const result = await generate({manualLanguage:"fr", requested:["Market research"], invalidAttempts:1});
  expect(result.set.extraction_status,JSON.stringify(result.errors)).toBe("completed");
  expect(result.calls).toHaveLength(2);
  for (const call of result.calls) expect(JSON.stringify(call.messages)).toContain("French (fr)");
});
