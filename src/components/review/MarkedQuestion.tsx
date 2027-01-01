import { useLaunch } from "@/launch";
import { Flag, MessageCircle } from 'lucide-react';
import { memo } from 'react';
import { FrozenAnswer } from '@/components/exam/FrozenAnswer';
import { PaperSectionHeading } from '@/components/exams/PaperSectionHeading';
import { hasMarkingWarning, MarkingFeedback } from '@/components/MarkingFeedback';
import { MathRenderer } from '@/components/MathRenderer';
import { AssessmentPhysicsFigure } from '@/components/physics/AssessmentPhysicsFigure';
import { scrubOptionText } from '@/components/quiz/types';
import { ResponseReview } from '@/components/responses/ResponseReview';
import { didStudentSelect, getOptionLabel, hasReadableKey, isChoiceQuestion, isOptionCorrect, tidyMarks, type Answer, type Question, type ReviewItem } from '@/lib/exam-review-model';
import { ReviewAnswer } from './ReviewAnswer';
import { ExplainButton, ReportButton, type MarkReports } from './ReviewBoxes';
import { ReviewFigures } from './ReviewFigures';
import { MarkScheme, ReviewKeyExtras } from './ReviewKey';

interface Props {
  item: ReviewItem;
  /** The number of the question shown before this one. */ previous?: string;
  paperContext: unknown;
  scoresHidden: boolean;
  /** Teacher-set papers ask the teacher; the rest ask the AI. */ onAskTeacher?: (question: Question) => void;
  /** Leave out to hide the report flag. */ reports?: MarkReports;
  register: (id: string, element: HTMLElement | null) => void;
}

const marks = (count: number) => `${tidyMarks(count)} ${count === 1 ? 'mark' : 'marks'}`;

/** One question or part on the marked paper: the student's side on the left, the marker's on the right. */
export const MarkedQuestion = memo(function MarkedQuestion({ item, previous, paperContext, scoresHidden, onAskTeacher, reports, register }: Props) {
  const {chat} = useLaunch();
  const { question, answer, label, flagged, status } = item;
  const notSelected = !item.selected, isMcq = isChoiceQuestion(question);
  const showMarking = !scoresHidden && !notSelected;
  const showKey = showMarking && !hasMarkingWarning(answer?.feedback);
  const structured = !!question.response_definition;
  // An answer that was never saved was marked as nothing. A saved one without a score has not been marked.
  const score = answer ? answer.score : 0, scored = typeof score === 'number';

  const icons = (
    <span className="rv-icons">
      {showMarking && scored && answer && reports && <ReportButton questionId={question.id} reports={reports} />}
      {onAskTeacher
        ? <button type="button" className="rv-icon rv-tip" data-tip="Ask for help" aria-label="Ask for help" onClick={() => onAskTeacher(question)}><MessageCircle aria-hidden="true" /></button>
        : chat && showKey && !structured && <ExplainButton question={question} answer={answer} />}
    </span>
  );

  return (
    <div className="rv-item">
      <PaperSectionHeading context={paperContext} number={question.question_number} previous={previous} />
      <article className="rv-q" ref={element => register(question.id, element)} data-single={!showMarking || undefined} aria-label={`Question ${label}`}>
        <header className="rv-hd">
          <h2>Question {label}</h2>
          {notSelected && <span className="rv-skip">Not selected</span>}
          {flagged && <span className="rv-flagged rv-tip" data-tip="You flagged this in the exam" role="img" aria-label="You flagged this in the exam"><Flag aria-hidden="true" /></span>}
          {!showMarking && icons}
        </header>

        <div className="rv-ask">
          <div className="rv-qt">
            <MathRenderer content={question.question_text} question={question} latex={(question as any).question_latex} hasMath={(question as any).has_math} />
            {' '}<span className="rv-worth">({marks(question.marks)})</span>
          </div>
          <AssessmentPhysicsFigure generationContext={paperContext} question={question} isReview isSubmitted />
          {!structured && <ReviewFigures question={question} paperContext={paperContext} showKey={showKey} />}
          {structured && <ResponseReview question={question} answerText={answer?.answer_text} solutionsReleased={showMarking} show="resources" />}
          {!structured && isMcq && <Options question={question} answer={answer} showKey={showKey} />}
        </div>

        {structured ? !(notSelected && !answer?.answer_text && !question.response_snapshot?.response) && (
          <div className="rv-answer">
            {/* Written answers read as writing. The other kinds need their boxes and blanks to make sense. */}
            {question.response_definition?.kind === 'text'
              ? <><h3>Your answer</h3><div className="rv-penned"><FrozenAnswer question={question} answer={answer} /></div></>
              : <ResponseReview question={question} answerText={answer?.answer_text} solutionsReleased={showMarking} show="answer" />}
          </div>
        ) : !isMcq && (!notSelected || answer?.answer_text) && (
          <div className="rv-answer">
            <h3>{notSelected ? 'Saved draft' : 'Your answer'}</h3>
            <div className="rv-penned"><ReviewAnswer question={question} answer={answer} showKey={showKey} /></div>
          </div>
        )}

        {showMarking && <>
          <div className="rv-got">
            {scored
              ? <p data-status={status} aria-label={`${tidyMarks(score)} of ${marks(question.marks)}`}><b>{tidyMarks(score)}</b> {score === 1 ? 'mark' : 'marks'}</p>
              : <p>Not marked</p>}
            {icons}
          </div>
          {structured
            ? <>
              {!!question.response_result?.units.length && <div className="rv-fb is-parts"><h3>Feedback</h3><ResponseReview question={question} solutionsReleased={showMarking} show="marks" /></div>}
              <div className="rv-key is-parts"><ResponseReview question={question} solutionsReleased={showMarking} show="key" /></div>
            </>
            : <>
              {answer?.feedback && <div className="rv-fb"><h3>Feedback</h3><MarkingFeedback text={answer.feedback} /></div>}
              <div className="rv-key">
                {!isMcq && showKey && hasReadableKey(question) && (question.correct_answer || status !== 'correct') && <><h3>Mark scheme</h3><MarkScheme question={question} answer={answer} /></>}
                <ReviewKeyExtras question={question} answer={answer} showMarking={showMarking} showKey={showKey} />
              </div>
            </>}
        </>}
      </article>
    </div>
  );
});

function Options({ question, answer, showKey }: { question: Question; answer?: Answer; showKey: boolean }) {
  if (!Array.isArray(question.options) || !question.options.length) return null;
  return (
    <ul className="rv-opts">
      {question.options.map((option, index) => {
        const raw = typeof option === 'string' ? option : (option as any)?.text ?? '';
        const chosen = didStudentSelect(answer?.answer_text, index, raw);
        const right = showKey && isOptionCorrect(question.correct_answer, index, question.options);
        return (
          <li key={index} data-is={right ? 'right' : showKey && chosen ? 'wrong' : undefined}>
            <b>{getOptionLabel(index)}</b>
            <span><MathRenderer content={scrubOptionText(raw)} hasMath={!!question.has_math} inline /></span>
            {(chosen || right) && <small>{chosen ? 'Your answer' : 'Correct answer'}</small>}
          </li>
        );
      })}
    </ul>
  );
}
