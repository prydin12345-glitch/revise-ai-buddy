import { SavedAnswer } from '@/components/answer/SavedAnswer';
import { detectDrawQuestion, DrawDiagramQuestion, getDrawingDataUrl, isDrawingAnswer } from '@/components/drawing/DrawDiagramQuestion';
import { FrozenAnswer } from '@/components/exam/FrozenAnswer';
import { TableGridQuestion, deserializeTableGridAnswers, isTickXTable, parseMarkdownToTableGrid } from '@/components/exam/TableGridQuestion';
import { parseGraphResponse } from '@/components/graph/types';
import { MathRenderer } from '@/components/MathRenderer';
import type { Answer, Question } from '@/lib/exam-review-model';
import { splitAnswer } from '../../../supabase/functions/_shared/math-response';

const GRAPH_TYPES = ['graph_plotting', 'graph_interpretation', 'graph_transformation', 'bearings'];

/** What the student handed in, however they wrote it: text, maths, tables, graphs or a drawing. */
export function ReviewAnswer({ question, answer, showKey }: { question: Question; answer?: Answer; showKey: boolean }) {
  const subject = (question as any).subject ?? '', drawn = isDrawingAnswer(answer?.answer_text);
  // Once marks are out, a drawing question also shows its model diagram and what each part was worth.
  if (showKey && (drawn || !answer?.answer_text) && !GRAPH_TYPES.includes(question.question_type)
    && detectDrawQuestion(question.question_text ?? '', subject, question.question_type).needsDrawingCanvas) {
    return <div className="rv-draw"><DrawDiagramQuestion questionText={question.question_text ?? ''} subject={subject} questionType={question.question_type} totalMarks={question.marks ?? 4} isReview studentDrawingDataUrl={answer?.answer_text ?? ''} /></div>;
  }
  return (
    <>
      {(() => {
        const isTableGridQuestion = isTickXTable(question.question_text);
        if (isTableGridQuestion && answer?.answer_text) {
          const tableData = parseMarkdownToTableGrid(question.question_text);
          const studentAnswers = deserializeTableGridAnswers(answer.answer_text);
          let correctAnswers: Record<string, number[]> | undefined;
          if (question.correct_answer && showKey) {
            try {
              const parsed = JSON.parse(question.correct_answer);
              correctAnswers = parsed.correctAnswers || parsed;
            } catch { /* Not saved as data. */ }
          }
          if (tableData && Object.keys(studentAnswers).length > 0) {
            return (
              <div>
                <div className="rv-sub">Table completed</div>
                <TableGridQuestion
                  tableData={tableData}
                  questionId={question.id}
                  answers={studentAnswers}
                  onAnswerChange={() => {}}
                  readOnly={true}
                  showCorrectAnswers={showKey && !!correctAnswers}
                  tickKey="exam" correctAnswers={correctAnswers}
                />
              </div>
            );
          }
        }
        return null;
      })()}

      {answer?.table_answers && Object.keys(answer.table_answers).length > 0 && !isTickXTable(question.question_text) && (
        <div className="space-y-2">
          <div className="rv-sub">Table answers</div>
          <div className="grid gap-1">
            {Object.entries(answer.table_answers).map(([cellKey, value]) => {
              const displayValue = value === true ? '✓' : value === false ? '—' : String(value || '');
              if (!displayValue || displayValue === '—') return null;
              return (
                <div key={cellKey} className="flex gap-2">
                  <span className="text-muted-foreground">{cellKey}:</span>
                  <span className="font-medium">{displayValue}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {answer?.answer_text ? (
        isDrawingAnswer(answer.answer_text) ? (
          <img src={getDrawingDataUrl(answer.answer_text)} alt="Your diagram" className="rv-drawing" />
        ) : (() => {
          try {
            const parsed = JSON.parse(answer.answer_text);
            if (parsed._type === 'table_grid') return null;
            if (parseGraphResponse(answer.answer_text)) {
              return <FrozenAnswer question={question} answer={answer} />;
            }
            if (parsed.workingOut || parsed.finalAnswer) {
              return (
                <>
                  {parsed.workingOut && (
                    <div>
                      <div className="rv-sub">Working</div>
                      <MathRenderer content={parsed.workingOut} hasMath={!!question.has_math} />
                    </div>
                  )}
                  {parsed.finalAnswer && (
                    <div>
                      <div className="rv-sub">Final answer</div>
                      <MathRenderer content={parsed.finalAnswer} hasMath={!!question.has_math} className="font-semibold" />
                    </div>
                  )}
                </>
              );
            }
          } catch { /* Not saved as data. */ }
          if (answer.answer_text.includes('\\(') || splitAnswer(answer.answer_text)) return <SavedAnswer value={answer.answer_text} download/>;
          return <MathRenderer content={answer.answer_text} hasMath={!!question.has_math} />;
        })()
      ) : !answer?.table_answers || Object.keys(answer.table_answers).length === 0 ? (
        <span className="rv-none">No answer provided</span>
      ) : null}
    </>
  );
}
