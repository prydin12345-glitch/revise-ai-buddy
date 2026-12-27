import { hasMarkingWarning, MarkingFeedback } from "@/components/MarkingFeedback";
import { PaperLanguageResult, type LanguageResult } from "@/components/exams/PaperLanguageResult";
import {ResponseReview} from '@/components/responses/ResponseReview';
import {ResponseResources} from '@/components/responses/ResponseResources';
import type {ResponseQuestionView} from '@/lib/response-view';
import { useState, useEffect, useRef } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { hasAppHistory } from '@/lib/workspace-navigation';
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ScrollArea } from "@/components/ui/scroll-area";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { ArrowLeft, Loader2, Clock, CheckCircle, XCircle, User, Flag } from "lucide-react";
import { format } from "date-fns";
import { MathRenderer } from "@/components/MathRenderer";
import { TextWithCode } from "@/components/CodeBlock";
import { AssessmentPhysicsFigure } from "@/components/physics/AssessmentPhysicsFigure";
import { CircuitFigurePanel } from "@/components/circuit";
import { getCircuitConfig } from "@/components/circuit/getCircuitConfig";
import { AssessmentBiologyFigure } from '@/components/biology/AssessmentBiologyFigure';
import { QuestionChart } from '@/components/shared/FigureChartTabs';

interface Question extends ResponseQuestionView {
  id: string;
  questionNumber: string;
  questionText: string;
  questionType: string;
  marks: number;
  countsTowardsResult?: boolean;
  correctAnswer: string | null;
  diagram_config?: unknown;
  table_data?: string | null;
  options?: unknown;
}

interface Answer {
  questionId: string;
  answerText: string | null;
  score: number | null;
  isCorrect: boolean | null;
  feedback: string | null;
  isFlagged: boolean;
}

interface StudentData {
  languageResult?: LanguageResult;
  name: string;
  code: string;
  submittedAt: string | null;
  timeTaken: number | null;
  totalScore: number | null;
  totalMarks: number | null;
  isLate: boolean;
}

const StudentExamReview = () => {
  const { examId, studentId } = useParams();
  const [searchParams] = useSearchParams();
  const linkedQuestion = searchParams.get('questionId');
  const questionRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [examTitle, setExamTitle] = useState("");
  const [paperContext, setPaperContext] = useState<unknown>(null);
  const [student, setStudent] = useState<StudentData | null>(null);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [answers, setAnswers] = useState<Answer[]>([]);

  useEffect(() => {
    const loadStudentReview = async () => {
      if (!examId || !studentId) return;

      try {
        // Load exam
        const { data: exam } = await supabase
          .from("exams")
          .select("title, generation_context")
          .eq("id", examId)
          .single();

        if (exam) { setExamTitle(exam.title); setPaperContext(exam.generation_context); }

        // Load student profile
        const { data: profile } = await supabase
          .from("user_profiles")
          .select("first_name, last_name, display_name, student_code")
          .eq("id", studentId)
          .single();

        // The service enforces manager/target access and projects private keys.
        const {data: review, error: reviewError} = await supabase.functions.invoke('get-exam-questions', {body:{examId,studentId}});
        if (reviewError || review?.error) throw reviewError ?? new Error(review.error);
        const submission = review?.submission;
        if (profile && submission) {
          setStudent({
            name: profile.display_name || `${profile.first_name || ""} ${profile.last_name || ""}`.trim(),
            code: profile.student_code || "-",
            submittedAt: submission.submitted_at,
            timeTaken: submission.time_taken_seconds,
            totalScore: submission.total_score == null ? null : Number(submission.total_score),
            totalMarks: submission.total_marks,
            languageResult: review.scoresHidden ? undefined : submission.language_result,
            isLate: submission.is_late || false,
          });
        }

        const questionsData = review?.questions;
        if (questionsData) {
          setQuestions(questionsData.map(q => ({
            ...q,
            id: q.id,
            questionNumber: q.question_number,
            questionText: q.question_text,
            questionType: q.question_type,
            marks: q.marks,
            correctAnswer: q.correct_answer,
            diagram_config: q.diagram_config,
            table_data: q.table_data,
            options: q.options,
          })));
        }

        const answersData = review?.existingAnswers;
        if (answersData) {
          setAnswers(answersData.map(a => ({
            questionId: a.question_id,
            answerText: a.answer_text,
            score: a.score == null ? null : Number(a.score),
            isCorrect: a.is_correct,
            feedback: a.feedback,
            isFlagged: a.is_flagged || false,
          })));
        }
      } catch (error) {
        console.error("Error loading student review:", error);
        toast.error("Failed to load student submission");
      } finally {
        setLoading(false);
      }
    };

    loadStudentReview();
  }, [examId, studentId]);

  useEffect(() => {
    if (loading || !linkedQuestion || !questions.some(question => question.id === linkedQuestion)) return;
    const frame = requestAnimationFrame(() => questionRefs.current[linkedQuestion]?.scrollIntoView({ behavior: 'auto', block: 'center' }));
    return () => cancelAnimationFrame(frame);
  }, [loading, linkedQuestion, questions]);

  const formatTime = (seconds: number | null) => {
    if (!seconds) return "-";
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}m ${secs}s`;
  };

  const getAnswerForQuestion = (questionId: string) => {
    return answers.find(a => a.questionId === questionId);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <Loader2 className="h-8 w-8 animate-spin text-primary" />
      </div>
    );
  }

  if (!student) {
    return (
      <div className="container mx-auto py-6">
        <p className="text-muted-foreground">Submission not found</p>
      </div>
    );
  }

  return (
    <div className="container mx-auto py-6 space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="icon" aria-label="Back" onClick={() => hasAppHistory() ? navigate(-1) : navigate(`/tutor/exams/${examId}`)}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div>
          <h1 className="text-2xl font-bold">{examTitle}</h1>
          <p className="text-muted-foreground">Student Submission Review</p>
        </div>
      </div>

      {/* Student Info Card */}
      <Card>
        <CardContent className="py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-4">
              <div className="h-12 w-12 rounded-full bg-primary/10 flex items-center justify-center">
                <User className="h-6 w-6 text-primary" />
              </div>
              <div>
                <p className="font-semibold text-lg">{student.name}</p>
                <p className="text-sm text-muted-foreground">Code: {student.code}</p>
              </div>
            </div>
            <div className="flex items-center gap-6">
              <div className="text-right">
                <p className="text-sm text-muted-foreground">Submitted</p>
                <p className="font-medium">
                  {student.submittedAt ? format(new Date(student.submittedAt), "PPP p") : "-"}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm text-muted-foreground">Time Taken</p>
                <p className="font-medium flex items-center gap-1">
                  <Clock className="h-4 w-4" />
                  {formatTime(student.timeTaken)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-sm text-muted-foreground">Score</p>
                <p className="font-bold text-lg">
                  {student.totalScore !== null && student.totalMarks ? (
                    <>
                      {student.totalScore}/{student.totalMarks}
                      <span className="text-muted-foreground font-normal text-sm ml-1">
                        ({((student.totalScore / student.totalMarks) * 100).toFixed(0)}%)
                      </span>
                    </>
                  ) : (
                    "-"
                  )}
                </p>
              </div>
              {student.isLate && (
                <Badge variant="destructive">Late</Badge>
              )}
            </div>
          </div>
          {student.languageResult && student.totalMarks != null &&
            <PaperLanguageResult result={student.languageResult} total={student.totalMarks} />}
        </CardContent>
      </Card>

      {/* Questions and Answers */}
      <ScrollArea className="h-[calc(100vh-300px)]">
        <div className="space-y-4">
          {questions.map((question) => {
            const answer = getAnswerForQuestion(question.id);
            const notSelected = question.countsTowardsResult === false;
            
            return (
              <Card key={question.id} ref={element => { questionRefs.current[question.id] = element; }}>
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-base flex items-center gap-2">
                      <span className="text-muted-foreground">Q{question.questionNumber}</span>
                      <Badge variant="outline" className="text-xs capitalize">
                        {question.questionType.replace("_", " ")}
                      </Badge>
                    </CardTitle>
                    <div className="flex items-center gap-2">
                      {answer?.isFlagged && (
                        <Badge variant="outline" className="gap-1 border-yellow-500 text-yellow-600">
                          <Flag className="h-3 w-3" />
                          Flagged
                        </Badge>
                      )}
                      {!notSelected && answer?.isCorrect != null && (
                        answer.isCorrect ? (
                          <CheckCircle className="h-5 w-5 text-green-600" />
                        ) : (
                          <XCircle className="h-5 w-5 text-destructive" />
                        )
                      )}
                      <Badge variant="secondary">
                        {notSelected ? "Not selected" : `${answer?.score ?? "—"}/${question.marks} marks`}
                      </Badge>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-4">
                  {/* Question Text */}
                  <div>
                    <p className="text-sm font-medium text-muted-foreground mb-1">Question</p>
                    <div className="text-sm"><MathRenderer content={question.questionText} /></div>
                  </div>

                  <AssessmentPhysicsFigure generationContext={paperContext} question={question} isReview isSubmitted />
                  {question.response_definition ? (
                    notSelected
                      ? <ResponseResources resources={question.response_resources} />
                      : <ResponseReview question={question} answerText={answer?.answerText} solutionsReleased={!!question.response_key} />
                  ) : <>
                  {/* Circuit figure panel */}
                  {(() => {
                    const circuitConfig = getCircuitConfig(question, (question as any).subject ?? '', paperContext);
                    if (!circuitConfig) return null;
                    return <CircuitFigurePanel config={circuitConfig} />;
                  })()}

                  {/* Biology figure panel */}
                  <QuestionChart question={{...question, question_text: question.questionText}} />
                  <AssessmentBiologyFigure question={{...question, question_text: question.questionText}}
                    solutionsReleased={!!question.correctAnswer} />

                  {/* Student's Answer */}
                  {!notSelected && <div>
                    <p className="text-sm font-medium text-muted-foreground mb-1">Student's Answer</p>
                    <div className="p-3 rounded-md bg-muted/50 border">
                      <p className="text-sm whitespace-pre-wrap">
                        {answer?.answerText ? <TextWithCode text={answer.answerText} /> : <span className="italic text-muted-foreground">No answer provided</span>}
                      </p>
                    </div>
                  </div>}

                  {/* Correct Answer (for MCQ/short answer) */}
                  {!notSelected && !hasMarkingWarning(answer?.feedback) && question.correctAnswer && (
                    <div>
                      <p className="text-sm font-medium text-muted-foreground mb-1">Correct Answer</p>
                      <div className="p-3 rounded-md bg-green-500/10 border border-green-500/20">
                        <p className="text-sm"><TextWithCode text={question.correctAnswer} /></p>
                      </div>
                    </div>
                  )}

                  </>}
                  {/* AI Feedback */}
                  {!notSelected && answer?.feedback && (
                    <div>
                      <p className="text-sm font-medium text-muted-foreground mb-1">AI Feedback</p>
                      <div className="p-3 rounded-md bg-blue-500/10 border border-blue-500/20">
                        <MarkingFeedback text={answer.feedback} />
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      </ScrollArea>
    </div>
  );
};

export default StudentExamReview;
