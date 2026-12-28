import { SavedAnswer } from "@/components/answer/SavedAnswer";
import { ResponseInput } from "@/components/responses/ResponseInput";
import { readResponseAnswer, type ResponseQuestionView } from "@/lib/response-view";
import { readLegacyBlanks } from "@/lib/legacy-response-state";
import { GraphPlottingQuestion } from "@/components/graph/GraphPlottingQuestion";
import { parseGraphQuestionData, parseGraphResponse, type LineSegment } from "@/components/graph/types";
import { restoreField } from "../../../supabase/functions/_shared/math-response";
import { TableGridQuestion, deserializeTableGridAnswers, parseMarkdownToTableGrid } from "./TableGridQuestion";

export type FrozenQuestion = ResponseQuestionView & {
  question_text: string;
  question_type?: string;
  diagram_config?: unknown;
  options?: unknown;
};
export type FrozenResponse = {
  answer_text?: string | null;
  answer_format?: string | null;
  answer_latex?: string | null;
  table_answers?: Record<string, string | number | boolean> | null;
};

function Values({ values }: { values: Record<string, unknown> }) {
  return <dl className="divide-y text-sm">
    {Object.entries(values).map(([key, value]) => (
      <div className="grid min-w-0 gap-1 py-2 sm:grid-cols-[minmax(5rem,1fr)_2fr]" key={key}>
        <dt className="text-muted-foreground">{key}</dt>
        <dd className="min-w-0"><SavedAnswer value={value === true ? "Yes" : value === false ? "No" : String(value ?? "") || "—"} /></dd>
      </div>
    ))}
  </dl>;
}

function Structured({ question, text }: {question: FrozenQuestion; text: string}) {
  const definition = question.response_definition!;
  let response;
  try {
    response = readResponseAnswer(question, text);
  } catch {
    return <p role="alert">This saved response could not be displayed.</p>;
  }
  if (!response) return <span>No answer provided</span>;
  // Render long entries as wrapping text rather than clipped single-line inputs.
  if (response.kind === "text") return <>
    {response.value.working && <><strong>Working</strong><SavedAnswer value={response.value.working} /></>}
    <SavedAnswer value={response.value.text} />
  </>;
  if ((definition.kind === "fields" || definition.kind === "cloze") && (response.kind === "fields" || response.kind === "cloze")) {
    const fields = response.value.fields;
    return <dl className="space-y-3">{definition.fields.map(field => {
      const v = fields[field.id];
      return <div key={field.id}>
        <dt className="text-sm font-medium">{field.label}</dt>
        <dd><SavedAnswer value={field.options?.find(option => option.id === v)?.label ?? (v || "—")} /></dd>
      </div>;
    })}</dl>;
  }
  return <ResponseInput questionId={question.id} definition={definition} value={response} disabled />;
}

function Legacy({ question, text }: {question: FrozenQuestion; text: string}) {
  if (text.startsWith("drawing:")) {
    const source = text.slice("drawing:".length);
    return /^data:image\/(?:svg\+xml|png|jpe?g|webp);base64,/i.test(source)
      ? <img className="h-auto max-w-full rounded-lg border bg-white" src={source} alt="Your saved drawing" />
      : <p role="alert">This saved drawing could not be displayed.</p>;
  }
  const graph = parseGraphResponse(text);
  if (graph) {
    // No key, solution overlay or answer callbacks are supplied to this view.
    const data = parseGraphQuestionData(null, question.diagram_config, graph._type);
    const config = data?.graphConfig;
    if (graph._type === "bearings") return <SavedAnswer value={String(graph.bearing)} />;
    if (graph._type === "graph_interpretation" && graph.answers) {
      return <dl className="space-y-3">{Object.entries(graph.answers).map(([key, value]) => <div key={key}>
        <dt>{data?.interpretationFields?.find(field => field.id === key)?.question ?? key}</dt>
        <dd><SavedAnswer value={String(value)} /></dd>
      </div>)}</dl>;
    }
    if (graph._type === "graph_plotting" && config && Array.isArray(graph.points) &&
      graph.points.every(p => Number.isFinite(p?.x) && Number.isFinite(p?.y))) {
      return <GraphPlottingQuestion questionId={question.id} config={config} studentPoints={graph.points}
        segments={graph.segments ?? []} drawnPaths={graph.drawnPaths} joinMode={graph.joinMode}
        bestFitLine={graph.bestFitLine} onBestFitLineChange={() => {}} onPointsChange={() => {}} onSegmentsChange={() => {}} readOnly />;
    }
    if (graph._type === "graph_transformation" && graph.partAnswers) {
      return <div className="space-y-4">{Object.entries(graph.partAnswers).map(([id, part]) => {
        const xy = part.coordinateAnswer;
        const segments = (part as {sketchSegments?: LineSegment[]}).sketchSegments;
        return <div key={id}>
          <strong>{id}</strong>
          {config && (part.sketchPoints || part.sketchCurve || segments) && (
            <GraphPlottingQuestion questionId={question.id + id} config={config} studentPoints={part.sketchPoints ?? []}
              drawnPaths={part.sketchCurve} segments={segments ?? []} onPointsChange={() => {}} onSegmentsChange={() => {}} readOnly />
          )}
          {xy && <p>({xy.x}, {xy.y})</p>}
          {part.numericAnswer != null && <p>{part.numericAnswer}</p>}
          {part.textAnswer && <SavedAnswer value={part.textAnswer} />}
        </div>;
      })}</div>;
    }
  }
  const blanks = readLegacyBlanks(text);
  if (blanks) return <Values values={blanks} />;
  if (text.trim().startsWith("{")) {
    try {
      const stored = JSON.parse(text);
      if (stored._type === "table_grid") {
        const tableData = parseMarkdownToTableGrid(question.question_text);
        if (tableData) return <TableGridQuestion tableData={tableData} questionId={question.id} readOnly
          answers={deserializeTableGridAnswers(text)} inputAnswers={stored.inputs} onAnswerChange={() => {}} />;
      }
      if (typeof stored.workingOut === "string" || typeof stored.finalAnswer === "string") {
        return <Values values={{ Working: stored.workingOut, "Final answer": stored.finalAnswer }} />;
      }
    } catch { /* An ordinary written response may start with a brace. */ }
  }
  if (question.question_type === "mcq" && Array.isArray(question.options) && /^[A-Z]$/i.test(text.trim())) {
    const option = question.options[text.trim().toUpperCase().charCodeAt(0) - 65];
    const label = typeof option === "string" ? option : option?.text;
    if (label) return <SavedAnswer value={text + " · " + label} />;
  }
  return <SavedAnswer value={text} />;
}

/** Used before and after locking. Only student work and public input definitions enter this renderer. */
export function FrozenAnswer({ question, answer }: {question: FrozenQuestion; answer?: FrozenResponse | null}) {
  const text = restoreField(answer?.answer_text, answer?.answer_latex, answer?.answer_format);
  const table = answer?.table_answers;
  const hasCells = !!table && Object.keys(table).length > 0;
  return <div className="min-w-0 max-w-full space-y-3 overflow-x-auto [overflow-wrap:anywhere]">
    {question.response_definition ? <Structured question={question} text={text} /> : <>
      {text && <Legacy question={question} text={text} />}
      {hasCells && <Values values={table} />}
      {!text && !hasCells && <span className="italic text-muted-foreground">No answer provided</span>}
    </>}
  </div>;
}
