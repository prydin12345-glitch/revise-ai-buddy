// Both production handlers run unchanged in a VM. Database calls and the
// single requested grading response are local. No external fetch exists.
import { build } from "esbuild";
import vm from "node:vm";

type Entry = "submit-exam" | "grade-practice-question";
export type MarkingRow = {
  question_text: string; correct_answer: string | null; answer: string; marks: number;
  id?: string; question_number?: string; working?: string; answer_latex?: string;
  table_answers?: unknown; [key: string]: unknown;
};
type Scenario = {
  rows: MarkingRow[];
  subject?: string;
  grade?: (request: any, index: number) => unknown;
  released?: boolean;
  graded?: boolean;
  context?: Record<string, unknown>;
  body?: Record<string, unknown>;
};

const bundles = new Map<Entry, vm.Script>();
async function bundle(entry: Entry) {
  const cached = bundles.get(entry);
  if (cached) return cached;
  const result = await build({
    entryPoints: ["supabase/functions/" + entry + "/index.ts"],
    bundle: true, write: false, platform: "node", format: "cjs", logLevel: "silent",
    plugins: [{ name: "offline", setup(b) {
      b.onResolve({ filter: /^https:\/\// }, args => ({ path: args.path, namespace: "offline" }));
      b.onLoad({ filter: /.*/, namespace: "offline" }, args => ({
        loader: "js",
        contents: args.path.includes("supabase-js") ? "export const createClient=()=>globalThis.client;"
          : args.path.includes("server.ts") ? "export const serve=h=>globalThis.handler=h;" : "",
      }));
    } }],
  });
  const script = new vm.Script(result.outputFiles[0].text);
  bundles.set(entry, script);
  return script;
}

export async function runMarker(entry: Entry, options: Scenario) {
  const examId = "10000000-0000-0000-0000-000000000001", user = "10000000-0000-0000-0000-000000000002";
  const { rows, subject = "Mathematics" } = options;
  const questions = rows.map(({ answer, working, answer_latex, table_answers, ...q }, i) => ({
    id: String(i + 1), question_number: String(i + 1), question_type: "short_answer", ...q,
  }));
  const answers = rows.map((row, i) => ({
    question_id: questions[i].id, answer_text: row.answer, answer_latex: row.answer_latex, answer_format: row.answer_format, table_answers: row.table_answers,
  }));
  const calls: { name: string; args: any }[] = [], writes: { table: string; op: string; value: any }[] = [], requests: any[] = [];
  const exam = { id: examId, user_id: user, subject_id: subject, generation_context: options.context ?? null };
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: user } }, error: null }) },
    async rpc(name: string, args: any) {
      calls.push({ name, args });
      if (name === "exam_access_info") return { data: { hasAccess: true, isOwner: true, gradesReleased: options.released ?? true } };
      if (name === "claim_exam_responses") return { data: { state: options.graded ? "graded" : "claimed", token: "synthetic-token" } };
      if (name === "reserve_ai_request") return { data: { allowed: true, usedToday: 1, usedInBurstWindow: 1 } };
      if (name === "finish_exam_responses") return { data: {
        totalScore: args.p_results.reduce((sum: number, result: any) => sum + result.score, 0),
        totalMarks: questions.reduce((sum, question) => sum + question.marks, 0),
      } };
      return { data: null, error: null };
    },
    from(table: string) {
      let op = "select";
      const q: any = {};
      for (const key of ["select", "eq", "single", "maybeSingle", "order", "in"]) q[key] = () => q;
      for (const key of ["update", "insert", "upsert"]) q[key] = (value: unknown) => {
        op = key;
        writes.push({ table, op, value });
        return q;
      };
      q.then = (resolve: (result: unknown) => void) => {
        const data: Record<string, unknown> = {
          exams: exam, exam_questions: questions, student_answers: answers, question_response_contracts: [],
          exam_submissions: { id: "submission" }, practice_question_sets: exam, practice_questions: questions[0],
          practice_set_progress: { id: "progress" },
          practice_question_answers: op === "select" ? writes.filter(w => w.table === table).map(w => w.value) : null,
        };
        resolve({ data: data[table] ?? null, error: null });
      };
      return q;
    },
  };
  const runtime: any = {
    client, console: { log() {}, warn() {}, error() {} }, Request, Response, Headers, crypto, AbortSignal, TextEncoder, TextDecoder, structuredClone,
    Deno: { env: { get: () => "offline" } },
    fetch: async (_url: unknown, init: RequestInit) => {
      const body = JSON.parse(String(init.body));
      requests.push(body);
      if (!options.grade) throw Error("No grading request expected");
      const result = options.grade(body, requests.length - 1);
      if (result instanceof Response) return result;
      return Response.json({ choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{
        function: { name: body.tool_choice.function.name, arguments: typeof result === "string" ? result : JSON.stringify(result) },
      }] } }] });
    },
  };
  (await bundle(entry)).runInNewContext(runtime);
  const response: Response = await runtime.handler(new Request("https://offline.test/", {
    method: "POST", headers: { Authorization: "Bearer test", "Content-Type": "application/json" },
    body: JSON.stringify({ examId, setId: "set", questionId: questions[0].id, answerText: rows[0].answer, workingOut: rows[0].working, ...options.body }),
  }));
  const grades: any[] = entry === "submit-exam"
    ? calls.find(c => c.name === "finish_exam_responses")?.args.p_results ?? []
    : writes.filter(w => w.table === "practice_question_answers").map(w => w.value);
  return { response, requests, calls, writes, grades };
}
