import { LineChart, isLineChartQuestion } from '@/components/graph/LineChart';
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
import { AssessmentBiologyFigure } from '@/components/biology/AssessmentBiologyFigure';
import { CircuitFigurePanel } from '@/components/circuit';
import { getCircuitConfig } from '@/components/circuit/getCircuitConfig';
import { EconomicsFigurePanel } from '@/components/economics/EconomicsFigurePanel';
import { MathsFigurePanel } from '@/components/maths';
import { isChoiceQuestion, type Question } from '@/lib/exam-review-model';
import { usesSavedPhysicsFigure } from '@/lib/physics-assessment-figure';
import { getChartData } from '@/utils/chartData';

/** Every kind of graph, diagram and picture a question can carry. */
export function ReviewFigures({ question, paperContext, showKey }: { question: Question; paperContext: unknown; showKey: boolean }) {
  const isMcq = isChoiceQuestion(question);
  return (
    <>
      {/* Chart rendering — diagram_config first, options fallback */}
      {(() => {
        const chartData = getChartData(question);
        if (!chartData) return null;
        return (
          <>
            {!isMcq && isBoxPlotQuestion(chartData) && (
              <BoxPlotChart chartData={chartData} className="mt-4" />
            )}
            {!isMcq && isHistogramQuestion(chartData) && (
              <HistogramChart chartData={chartData} className="mt-4" />
            )}
            {isLineChartQuestion(chartData) && <LineChart chartData={chartData} className="mt-4" />}
             {isDataTableQuestion(chartData) && (
              <DataTableChart chartData={chartData} className="mt-4" />
            )}
            {isBarChartQuestion(chartData) && (
              <BarChart chartData={chartData} className="mt-4" />
            )}
            {isPieChartQuestion(chartData) && (
              <PieChart chartData={chartData} className="mt-4" />
            )}
            {isCumulativeFrequencyQuestion(chartData) && (
              <CumulativeFrequencyChart chartData={chartData} className="mt-4" />
            )}
            {isFrequencyPolygonQuestion(chartData) && (
              <FrequencyPolygonChart chartData={chartData} className="mt-4" />
            )}
            {isClimateChartQuestion(chartData) && (
              <ClimateChart chartData={chartData} className="mt-4" />
            )}
          </>
        );
      })()}

      {/* Circuit diagram panel */}
      {(() => {
        const circuitConfig = getCircuitConfig(question, (question as any).subject ?? '', paperContext);
        if (!circuitConfig) return null;
        return <CircuitFigurePanel config={circuitConfig} />;
      })()}

      {/* Biology diagram panel */}
      <AssessmentBiologyFigure question={question} solutionsReleased={showKey && !!question.correct_answer} />

        <MathsFigurePanel
          questionText={question.question_text ?? ''}
          subject={(question as any).subject ?? ''}
          diagramConfig={null}
          isSubmitted={true}
          isReview={true}
        />

         <EconomicsFigurePanel
          questionText={question.question_text ?? ''}
          subject={(question as any).subject ?? ''}
          diagramConfig={null}
          isSubmitted={true}
          isReview={true}
        />

     {!usesSavedPhysicsFigure(question, paperContext) && question.figure_urls && question.figure_urls.length > 0 && (
       <div className="grid grid-cols-2 gap-4 mt-4">
         {question.figure_urls.map((url, idx) => (
           <img key={idx} src={url} alt={`Figure ${idx + 1}`} className="rounded-lg border" />
         ))}
       </div>
     )}
    </>
  );
}
