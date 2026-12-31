import { BoxPlotChart, isBoxPlotQuestion } from '@/components/graph/BoxPlotChart';
import { HistogramChart, isHistogramQuestion } from '@/components/graph/HistogramChart';
import { DataTableChart, isDataTableQuestion } from '@/components/graph/DataTableChart';
import {
  BarChart, isBarChartQuestion,
  PieChart, isPieChartQuestion,
  CumulativeFrequencyChart, isCumulativeFrequencyQuestion,
  FrequencyPolygonChart, isFrequencyPolygonQuestion,
  ClimateChart, isClimateChartQuestion,
} from '@/components/graph';
import { parseGraphQuestionData } from '@/components/graph/types';
import { generateCorrectAnswerDisplay, isTickXTable, parseMarkdownToTableGrid } from '@/components/exam/TableGridQuestion';
import { MathRenderer } from '@/components/MathRenderer';
import { Badge } from '@/components/ui/badge';
import { formatBiologyEssayKey } from '@/lib/biology-essay';
import { isChoiceQuestion, tidyMarks, type Answer, type Question } from '@/lib/exam-review-model';
import { markPoints } from '@/lib/mark-scheme-points';
import { getCorrectChartData } from '@/utils/chartData';

/** The mark scheme for a written question. Points and their marks when they add up, otherwise exactly as saved. */
export function MarkScheme({ question, answer }: { question: Question; answer?: Answer }) {
  const points = isTickXTable(question.question_text) ? null : markPoints(question.correct_answer, question.marks, answer?.score, answer?.mark_points);
  if (points) return (
    <ul className="rv-points">
      {points.map((point, index) => (
        <li key={index}>
          <MathRenderer content={point.text} hasMath={!!question.has_math} />
          {point.earned === null
            ? <b>{tidyMarks(point.worth)} {point.worth === 1 ? 'mark' : 'marks'}</b>
            : <b aria-label={`${tidyMarks(point.earned)} of ${tidyMarks(point.worth)} ${point.worth === 1 ? 'mark' : 'marks'}`}>{tidyMarks(point.earned)}/{tidyMarks(point.worth)}</b>}
        </li>
      ))}
    </ul>
  );
  return (
    <div className="rv-prose">
      {(() => {
        if (isTickXTable(question.question_text) && question.correct_answer) {
          try {
            const parsed = JSON.parse(question.correct_answer);
            const correctAnswers = parsed.correctAnswers || parsed;
            const tableData = parseMarkdownToTableGrid(question.question_text);
            if (tableData && correctAnswers && typeof correctAnswers === 'object') {
              const display = generateCorrectAnswerDisplay(tableData, undefined, correctAnswers);
              if (display) {
                return (
                  <div className="space-y-1">
                    {display.split('\n').map((line, idx) => (
                      <div key={idx}>{line}</div>
                    ))}
                  </div>
                );
              }
            }
          } catch { /* Not saved as data. */ }
        }
        return question.correct_answer ? (
          <MathRenderer content={formatBiologyEssayKey(question.correct_answer)} hasMath={!!question.has_math} />
        ) : (
          <span className="rv-none">Not provided</span>
        );
      })()}
    </div>
  );
}

/** Marked parts of a graph question, and the chart a student was asked to draw. */
export function ReviewKeyExtras({ question, answer, showMarking, showKey }: { question: Question; answer?: Answer; showMarking: boolean; showKey: boolean }) {
  return (
    <>
      {(() => {
        const isTransformation =
          question.question_type === 'graph_transformation';
        if (!showMarking || !isTransformation) return null;
        const graphData = parseGraphQuestionData(
          question.correct_answer ?? null,
          (question as any).diagram_config ?? null,
          question.question_type,
        );
        // Pull perPartResults from answer.markingData or feedback marker
        let perPartResults: any[] = answer?.markingData?.perPartResults || [];
        if (perPartResults.length === 0 && answer?.feedback) {
          const m = answer.feedback.match(/<!--MARKING_DATA:(.*?)-->/);
          if (m) {
            try {
              const md = JSON.parse(m[1]);
              if (Array.isArray(md.perPartResults)) perPartResults = md.perPartResults;
            } catch { /* Not saved as data. */ }
          }
        }
        const parts = graphData?.transformationConfig?.parts || [];
        if (perPartResults.length === 0 && parts.length === 0) return null;
        return (
          <div className="rv-block space-y-2">
            {perPartResults.length > 0 && (
              <>
                <div className="rv-sub">
                  Part results
                </div>
                {perPartResults.map((part: any) => {
                  const earned = part.earned ?? part.marks ?? 0;
                  const max = part.max ?? part.maxMarks ?? 0;
                  return (
                    <div
                      key={part.partId}
                      className="rounded-lg border border-border px-3 py-2"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-bold">
                          Part ({part.partId})
                        </span>
                        <Badge variant="outline" className="text-sm">
                          {earned}/{max} marks
                        </Badge>
                      </div>
                      {part.feedback && (
                        <div className="mt-1 text-muted-foreground">
                          {part.feedback}
                        </div>
                      )}
                    </div>
                  );
                })}
              </>
            )}
            {showMarking && parts.length > 0 && (
              <div className="space-y-2">
                {parts.map((part: any) => {
                  if (part.questionType !== 'sketch') return null;
                  const correctPoints =
                    part.correctAnswer?.transformedPoints ?? [];
                  if (correctPoints.length === 0) return null;
                  return (
                    <div
                      key={part.id}
                      className="rounded-lg border bg-muted/30 px-3 py-2"
                    >
                      <div className="rv-sub">
                        Part ({part.id}) — key points to hit
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {correctPoints.map((pt: any, i: number) => (
                          <span
                            key={i}
                            className="rounded border bg-card px-2 py-0.5 font-mono text-sm"
                          >
                            ({pt.x}, {pt.y})
                          </span>
                        ))}
                      </div>
                      {part.correctAnswer?.markingFormula && (
                        <div className="mt-1 font-mono text-sm text-muted-foreground">
                          Formula: y = {part.correctAnswer.markingFormula}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        );
      })()}

      {showKey && (() => {
        const correctChart = getCorrectChartData(question);
        if (!correctChart) return null;
        return (
          <div className="rv-block">
            <div className="rv-sub">
              Correct chart
            </div>
            {isPieChartQuestion(correctChart) && <PieChart chartData={correctChart} />}
            {isBarChartQuestion(correctChart) && <BarChart chartData={correctChart} />}
            {isDataTableQuestion(correctChart) && <DataTableChart chartData={correctChart} />}
            {isHistogramQuestion(correctChart) && <HistogramChart chartData={correctChart} />}
            {isCumulativeFrequencyQuestion(correctChart) && <CumulativeFrequencyChart chartData={correctChart} />}
            {isFrequencyPolygonQuestion(correctChart) && <FrequencyPolygonChart chartData={correctChart} />}
            {isClimateChartQuestion(correctChart) && <ClimateChart chartData={correctChart} />}
            {isBoxPlotQuestion(correctChart) && <BoxPlotChart chartData={correctChart} />}
          </div>
        );
      })()}
      {showKey && isChoiceQuestion(question) && question.rationale && (
        <div className="rv-block"><h3>Quick insight</h3><p>{question.rationale}</p></div>
      )}
    </>
  );
}
