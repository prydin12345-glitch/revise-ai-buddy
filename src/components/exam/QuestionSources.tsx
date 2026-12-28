import { ResponseResources } from "@/components/responses/ResponseResources";
import { MathRenderer } from "@/components/MathRenderer";
import { scrubOptionText } from "@/components/quiz/types";
import { getChartData } from "@/utils/chartData";
import {
  LineChart, isLineChartQuestion, DataTableChart, isDataTableQuestion, BarChart, isBarChartQuestion,
  BoxPlotChart, isBoxPlotQuestion, HistogramChart, isHistogramQuestion, PieChart, isPieChartQuestion,
  ClimateChart, isClimateChartQuestion, FrequencyPolygonChart, isFrequencyPolygonQuestion,
  CumulativeFrequencyChart, isCumulativeFrequencyQuestion,
} from "@/components/graph";
import { InsertPanel } from "@/components/insert/InsertPanel";
import type { FrozenQuestion } from "./FrozenAnswer";

/** Source material only, also safe to show while the student is still reviewing answers. */
export function QuestionSources({ question }: {question: FrozenQuestion & {figure_urls?: string[]}}) {
  const data = getChartData(question);
  return <>
    <ResponseResources resources={question.response_resources} />
    {question.question_type === "mcq" && !question.response_definition && Array.isArray(question.options) && (
      <ol className="space-y-2 text-sm">
        {question.options.map((option, i) => {
          const text = typeof option === "string" ? option : option?.text;
          return typeof text === "string" && <li key={i} className="flex gap-3">
            <strong>{String.fromCharCode(65 + i)}</strong>
            <MathRenderer content={scrubOptionText(text)} />
          </li>;
        })}
      </ol>
    )}
    {question.figure_urls?.map((url, i) => <img key={url} alt={"Figure " + (i + 1)} src={url} className="max-w-full rounded-md border" />)}
    {isDataTableQuestion(data) && <DataTableChart chartData={data} />}
    {isLineChartQuestion(data) && <LineChart chartData={data} />}
    {isBarChartQuestion(data) && <BarChart chartData={data} />}
    {isBoxPlotQuestion(data) && <BoxPlotChart chartData={data} />}
    {isHistogramQuestion(data) && <HistogramChart chartData={data} />}
    {isPieChartQuestion(data) && <PieChart chartData={data} />}
    {isClimateChartQuestion(data) && <ClimateChart chartData={data} />}
    {isFrequencyPolygonQuestion(data) && <FrequencyPolygonChart chartData={data} />}
    {isCumulativeFrequencyQuestion(data) && <CumulativeFrequencyChart chartData={data} />}
  </>;
}

export function ReviewBooklet({ figures }: { figures: unknown[] }) {
  if (!figures.length) return null;
  return <details className="rounded-xl border bg-card">
    <summary className="cursor-pointer p-4 text-sm font-semibold">View the resource booklet</summary>
    <div className="overflow-x-auto"><InsertPanel figures={figures} /></div>
  </details>;
}
