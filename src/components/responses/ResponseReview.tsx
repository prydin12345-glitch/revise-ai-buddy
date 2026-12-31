import { hasMarkingWarning, MarkingFeedback } from "@/components/MarkingFeedback";
import { TextWithCode } from '@/components/CodeBlock';
import { MathRenderer } from '@/components/MathRenderer';
import { ResponseInput } from './ResponseInput';
import { ResponseResources } from './ResponseResources';
import { readResponseAnswer, responseKeyLines, responseTargetLabel, type ResponseQuestionView } from '@/lib/response-view';
/** `show` gives one piece at a time, for pages that set the work and its marking side by side. */
export function ResponseReview({question,answerText,solutionsReleased,show='all'}:{question:ResponseQuestionView;answerText?:string|null;solutionsReleased:boolean;show?:'all'|'resources'|'answer'|'marks'|'key'}) {
  if (!question.response_definition) return null;
  const definition=question.response_definition;
  const showKey = solutionsReleased && !question.response_result?.units.some(unit => hasMarkingWarning(unit.feedback));
  const shows = (piece: typeof show) => show === 'all' || show === piece;
  return <div className="space-y-4">
    {shows('resources') && <ResponseResources resources={question.response_resources} privateKey={showKey?question.response_key:undefined} solutionsReleased={showKey}/>}
    {shows('answer') && <div><h3 className="mb-2 font-medium">Your answer</h3><ResponseInput questionId={question.id} definition={definition} value={readResponseAnswer(question,answerText)} disabled/></div>}
    {shows('marks') && solutionsReleased && question.response_result && <section aria-label="Marks by part" className="space-y-2">{question.response_result.units.map(unit => <div key={unit.unitId} className="rounded-md border border-border p-3"><p className="font-medium"><TextWithCode text={responseTargetLabel(definition,unit.targetIds)} /> — {unit.score}/{unit.maxMarks}</p><MarkingFeedback text={unit.feedback} maths/></div>)}</section>}
    {shows('key') && showKey && question.response_key && <section className="rounded-md border border-border bg-muted/30 p-3"><h3 className="mb-2 font-medium">Mark scheme</h3>{responseKeyLines(definition,question.response_key).map((line,index) => <MathRenderer key={index} content={line}/>)}</section>}
  </div>;
}
