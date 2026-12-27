import { useCreditActionId } from "@/hooks/useCreditSummary";
import { CreditQuote } from "@/components/CreditQuote";
import { useState, useRef, useEffect, useCallback, type RefObject } from 'react';
import { GraduationCap, X, Send, Plus, Trash2, CheckCircle2, Loader2, RotateCcw, ChevronRight, BookOpen, Menu, Search, Copy, RefreshCw, Hand, Sparkles } from 'lucide-react';
import ReactMarkdown from 'react-markdown';
import { supabase } from '@/integrations/supabase/client';
import { useSession } from '@/hooks/useSession';
import { detectIntent, isReviewIntent } from './intent-detector';
import { ExamPickerCard, type ExamPickerItem } from './ExamPickerCard';
import { QuizPickerCard, type QuizPickerItem } from './QuizPickerCard';
import { SplitReviewView } from './SplitReviewView';
import { FollowUpQuestionCard, type FollowUpQuestion } from './FollowUpQuestionCard';
import { SessionSummaryCard, type SessionSummary } from './SessionSummaryCard';
import { DiagramInChat } from './DiagramInChat';
import { parseDiagramPayload } from './diagram-lookup';

// Hide partial ```diagram blocks while still streaming — they look broken until
// the closing fence arrives.
const cleanStreamingContent = (content: string, isStreaming: boolean): string => {
  if (!isStreaming) return content;
  return content.replace(/```diagram[\s\S]*?(?:```|$)/g, (match) =>
    match.endsWith('```') ? match : ''
  );
};

// Custom ReactMarkdown renderers — intercepts ```diagram fenced blocks and
// renders the matching existing diagram component inline in the bubble.
const markdownComponents = {
  code({ inline, className, children, ...props }: any) {
    const lang = /language-(\w+)/.exec(className || '')?.[1];
    if (!inline && lang === 'diagram') {
      const raw = String(children).replace(/\n$/, '');
      const signal = parseDiagramPayload(raw);
      if (signal) return <DiagramInChat signal={signal} />;
      return null; // unknown / unparseable — suppress raw JSON
    }
    return (
      <code className={className} {...props}>
        {children}
      </code>
    );
  },
};

interface Message {
  id: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  streaming?: boolean;
  type?: 'text' | 'exam_picker' | 'quiz_picker' | 'selected_exam' | 'selected_quiz' | 'followup_question' | 'reopen_review';
  pickerData?: ExamPickerItem[] | QuizPickerItem[];
  followupQuestion?: FollowUpQuestion;
  followupAnswer?: {
    studentAnswer: string;
    isCorrect: boolean;
    explanation: string;
  };
  reopenData?: {
    mode: 'exam' | 'quiz';
    submissionId: string;
    title: string;
  };
  timestamp?: Date;
}

const SESSION_SUMMARY_KEY = 'examly_last_session_summary';
const LAST_REVIEW_KEY = 'examly_last_review';

interface LastReview {
  mode: 'exam' | 'quiz';
  submissionId: string;
  contextId: string;
  title: string;
  totalScore?: number;
  totalMarks?: number;
  timestamp: number;
}


interface AiTutorChatProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUnreadChange?: (count: number) => void;
}

const SUGGESTIONS = [
  'What have I been getting wrong lately?',
  'Review my most recent exam',
  'What topics should I focus on this week?',
  'Explain a topic I am struggling with',
];

// ---- Shared chat content sub-component (used by both compact panel and split view) ----
interface ChatBodyProps {
  messages: Message[];
  input: string;
  setInput: (v: string) => void;
  loading: boolean;
  rateLimitHit: boolean;
  messagesSentToday: number;
  inputRef: RefObject<HTMLTextAreaElement>;
  bottomRef: RefObject<HTMLDivElement>;
  sendMessage: (text?: string) => void;
  handleExamSelect: (item: ExamPickerItem) => void;
  handleQuizSelect: (item: QuizPickerItem) => void;
  handleFollowupAnswer: (messageId: string, question: FollowUpQuestion, answer: string, isCorrect: boolean) => void;
  savedSummary: SessionSummary | null;
  onDismissSummary: () => void;
  onRevisitSummary: () => void;
  lastReview?: LastReview | null;
  onResumeReview?: () => void;
  onReopenReview: (data: { mode: 'exam' | 'quiz'; submissionId: string; title: string }) => void;
  onDismissReopen: (messageId: string) => void;
}

const ChatBody = ({
  messages,
  input,
  setInput,
  loading,
  rateLimitHit,
  messagesSentToday,
  inputRef,
  bottomRef,
  sendMessage,
  handleExamSelect,
  handleQuizSelect,
  handleFollowupAnswer,
  savedSummary,
  onDismissSummary,
  onRevisitSummary,
  lastReview,
  onResumeReview,
  onReopenReview,
  onDismissReopen,
}: ChatBodyProps) => {
  // Index of the last assistant text message (for Copy / Regenerate actions)
  let lastAssistantIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role === 'assistant' && (!m.type || m.type === 'text') && !m.streaming) {
      lastAssistantIdx = i;
      break;
    }
  }
  const lastUserText = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user' && messages[i].content) return messages[i].content;
    }
    return '';
  })();

  const lastReviewPct =
    lastReview && lastReview.totalMarks
      ? Math.round(((lastReview.totalScore ?? 0) / lastReview.totalMarks) * 100)
      : null;
  const ringDeg = lastReviewPct != null ? Math.max(0, Math.min(100, lastReviewPct)) * 3.6 : 0;

  return (
    <>
      {/* Messages */}
      <div className="flex-1 overflow-y-auto scroll-themed px-4 py-4 space-y-3.5">
        {messages.length === 0 && savedSummary && (
          <SessionSummaryCard
            summary={savedSummary}
            onDismiss={onDismissSummary}
            onRevisit={onRevisitSummary}
          />
        )}

        {messages.length === 0 && (
          <div className="flex flex-col items-center text-center pt-2 pb-4 space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-tutor-gradient flex items-center justify-center shadow-md">
              <GraduationCap className="w-7 h-7 text-white" strokeWidth={2.2} />
            </div>
            <div className="space-y-1">
              <div className="flex items-center justify-center gap-1.5 text-base font-semibold text-foreground">
                <Hand className="w-4 h-4 text-primary" />
                Hey — ready to revise?
              </div>
              <p className="text-[12.5px] text-muted-foreground max-w-[280px]">
                Ask anything about your exams, practice sets or topics.
              </p>
            </div>

            {lastReview && onResumeReview && (
              <button
                onClick={onResumeReview}
                className="w-full flex items-center gap-3 px-3.5 py-3 rounded-2xl border border-border bg-[hsl(var(--surface-panel-2))] hover:border-primary/40 hover:bg-primary/5 transition-all duration-150 group text-left"
              >
                {lastReviewPct != null ? (
                  <div
                    className="relative w-11 h-11 rounded-full flex items-center justify-center flex-shrink-0"
                    style={{
                      background: `conic-gradient(hsl(var(--primary)) ${ringDeg}deg, hsl(var(--muted)) ${ringDeg}deg)`,
                    }}
                  >
                    <div className="w-8 h-8 rounded-full bg-background flex items-center justify-center">
                      <span className="text-[10.5px] font-bold text-foreground">{lastReviewPct}%</span>
                    </div>
                  </div>
                ) : (
                  <div className="w-11 h-11 rounded-xl bg-primary/15 flex items-center justify-center flex-shrink-0">
                    <RotateCcw size={16} className="text-primary" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-[10px] uppercase tracking-wide font-semibold text-muted-foreground">Last attempt</div>
                  <div className="text-[13px] font-semibold text-foreground truncate">{lastReview.title}</div>
                  <div className="text-[11px] text-primary mt-0.5">Tap to review</div>
                </div>
                <ChevronRight size={14} className="text-muted-foreground group-hover:text-primary transition-colors flex-shrink-0" />
              </button>
            )}

            <div className="w-full grid grid-cols-1 gap-2 pt-1">
              {SUGGESTIONS.map((s, i) => (
                <button
                  key={s}
                  onClick={() => setInput(s)}
                  className="text-left px-3.5 py-2.5 rounded-xl border border-border bg-background text-[12.5px] text-muted-foreground hover:border-primary/50 hover:bg-primary/5 hover:text-foreground transition-all duration-150"
                  style={{ animation: `aiSuggestionFade 0.3s ease ${i * 0.08}s both` }}
                >
                  {s}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((msg, idx) => {
          if (msg.type === 'selected_exam' || msg.type === 'selected_quiz') {
            return (
              <div
                key={msg.id}
                className="flex justify-center"
                style={{ animation: 'aiMessageSlide 0.2s ease both' }}
              >
                <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary/10 border border-primary/20">
                  <CheckCircle2 size={11} className="text-primary" />
                  <span className="text-[11px] text-primary font-medium">{msg.content}</span>
                </div>
              </div>
            );
          }

          if (msg.type === 'exam_picker' || msg.type === 'quiz_picker') {
            return (
              <div
                key={msg.id}
                className="flex gap-2.5 items-start"
                style={{ animation: 'aiMessageSlide 0.2s ease both' }}
              >
                <div className="w-8 h-8 rounded-xl bg-tutor-gradient flex items-center justify-center flex-shrink-0 shadow-sm">
                  <GraduationCap className="w-4 h-4 text-white" />
                </div>
                <div className="flex-1 min-w-0 flex flex-col gap-2">
                  <div className="bg-[hsl(var(--surface-panel-2))] border border-border rounded-2xl rounded-bl-sm px-3.5 py-2.5 w-fit max-w-[88%]">
                    <p className="text-[13px] text-foreground">{msg.content}</p>
                  </div>
                  {msg.type === 'exam_picker' && Array.isArray(msg.pickerData) && (
                    <ExamPickerCard
                      items={msg.pickerData as ExamPickerItem[]}
                      onSelect={handleExamSelect}
                    />
                  )}
                  {msg.type === 'quiz_picker' && Array.isArray(msg.pickerData) && (
                    <QuizPickerCard
                      items={msg.pickerData as QuizPickerItem[]}
                      onSelect={handleQuizSelect}
                    />
                  )}
                </div>
              </div>
            );
          }

          if (msg.type === 'reopen_review' && msg.reopenData) {
            return (
              <div
                key={msg.id}
                className="flex gap-2.5 items-start"
                style={{ animation: 'aiMessageSlide 0.2s ease both' }}
              >
                <div className="w-8 h-8 rounded-xl bg-tutor-gradient flex items-center justify-center flex-shrink-0 shadow-sm">
                  <GraduationCap className="w-4 h-4 text-white" />
                </div>
                <div className="bg-[hsl(var(--surface-panel-2))] border border-border rounded-2xl rounded-bl-sm px-3.5 py-3 max-w-[88%]">
                  <p className="text-[12.5px] text-foreground mb-2.5">
                    This was a review session for{' '}
                    <span className="font-semibold">{msg.reopenData.title}</span>.
                    Want to pick up where you left off?
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => onReopenReview(msg.reopenData!)}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-tutor-gradient text-white text-[11.5px] font-semibold hover:opacity-95 transition-opacity"
                    >
                      <BookOpen size={11} />
                      Reopen review
                    </button>
                    <button
                      onClick={() => onDismissReopen(msg.id)}
                      className="px-3 py-1.5 rounded-lg border border-border text-[11.5px] text-muted-foreground hover:text-foreground transition-colors"
                    >
                      Just chat
                    </button>
                  </div>
                </div>
              </div>
            );
          }

          if (msg.type === 'followup_question' && msg.followupQuestion) {
            return (
              <div
                key={msg.id}
                className="flex gap-2.5 items-start"
                style={{ animation: 'aiMessageSlide 0.3s ease both' }}
              >
                <div className="w-8 h-8 rounded-xl bg-tutor-gradient flex items-center justify-center flex-shrink-0 shadow-sm">
                  <GraduationCap className="w-4 h-4 text-white" />
                </div>
                <div className="flex-1 min-w-0 max-w-[90%]">
                  <FollowUpQuestionCard
                    question={msg.followupQuestion}
                    answered={msg.followupAnswer}
                    onAnswer={(answer, isCorrect) =>
                      handleFollowupAnswer(msg.id, msg.followupQuestion!, answer, isCorrect)
                    }
                  />
                </div>
              </div>
            );
          }

          const isLastAssistant = idx === lastAssistantIdx;
          return (
            <div
              key={msg.id}
              className={`flex gap-2 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
              style={{ animation: 'aiMessageSlide 0.25s ease-out' }}
            >
              {msg.role === 'assistant' && (
                <div className="w-8 h-8 rounded-xl bg-tutor-gradient flex items-center justify-center flex-shrink-0 shadow-sm">
                  <GraduationCap className="w-4 h-4 text-white" strokeWidth={2.2} />
                </div>
              )}
              <div className={`flex flex-col max-w-[85%] ${msg.role === 'user' ? 'items-end' : 'items-start'}`}>
                <div
                  className={`px-3.5 py-2.5 text-[13px] leading-relaxed break-words ${
                    msg.role === 'user'
                      ? 'bg-tutor-gradient text-primary-foreground rounded-2xl rounded-br-sm shadow-sm'
                      : 'bg-[hsl(var(--surface-panel-2))] border border-border text-foreground rounded-2xl rounded-bl-sm'
                  }`}
                >
                  {msg.role === 'assistant' ? (
                    <>
                      {msg.streaming && !msg.content ? (
                        <span className="inline-flex gap-1 items-center py-1">
                          {[0, 1, 2].map(j => (
                            <span
                              key={j}
                              className="w-1.5 h-1.5 rounded-full bg-primary inline-block"
                              style={{ animation: `aiTypingBounce 1.2s infinite ${j * 0.15}s` }}
                            />
                          ))}
                        </span>
                      ) : (
                        <div className="prose prose-sm max-w-none prose-p:my-1.5 prose-p:leading-relaxed prose-ul:my-1.5 prose-ol:my-1.5 prose-li:my-0.5 prose-headings:my-2 prose-headings:text-foreground prose-strong:text-foreground prose-code:text-foreground prose-code:bg-background/60 prose-code:px-1 prose-code:py-0.5 prose-code:rounded prose-code:before:content-none prose-code:after:content-none prose-pre:bg-background/60 prose-pre:text-foreground prose-a:text-primary text-foreground">
                          <ReactMarkdown components={markdownComponents}>
                            {cleanStreamingContent(msg.content, msg.streaming ?? false)}
                          </ReactMarkdown>
                        </div>
                      )}
                      {msg.streaming && msg.content && (
                        <span
                          className="inline-block w-[2px] h-[14px] bg-current ml-0.5 align-middle"
                          style={{ animation: 'aiCursorBlink 1s infinite' }}
                        />
                      )}
                    </>
                  ) : (
                    <div className="whitespace-pre-wrap">{msg.content}</div>
                  )}
                </div>

                {/* Ghost actions under last assistant text message */}
                {msg.role === 'assistant' && isLastAssistant && !msg.streaming && msg.content && (
                  <div className="flex items-center gap-1 mt-1 px-1">
                    <button
                      onClick={() => {
                        try { navigator.clipboard?.writeText(msg.content); } catch { /* noop */ }
                      }}
                      title="Copy"
                      aria-label="Copy message"
                      className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                    >
                      <Copy className="w-3 h-3" />
                    </button>
                    {lastUserText && (
                      <button
                        onClick={() => sendMessage(lastUserText)}
                        title="Regenerate"
                        aria-label="Regenerate response"
                        className="flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10.5px] text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                      >
                        <RefreshCw className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                )}

                {msg.timestamp && !msg.streaming && (
                  <div className="text-[9px] text-muted-foreground mt-0.5 px-1">
                    {msg.timestamp.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {rateLimitHit && (
          <div className="text-center py-2">
            <span className="inline-block text-[11px] text-muted-foreground bg-muted px-3 py-1.5 rounded-full">
              Daily message limit reached. Resets at midnight.
            </span>
          </div>
        )}

        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <div className="border-t border-border px-3 pt-3 pb-2 bg-background/95 flex-shrink-0">
        <CreditQuote action="tutoring" busy={loading} className="mb-1.5" />
        {!rateLimitHit && messagesSentToday > 40 && (
          <div className="text-[10px] text-muted-foreground text-right mb-1.5">
            {Math.max(0, 50 - messagesSentToday)} messages remaining today
          </div>
        )}
        <div className="flex items-end gap-2 rounded-2xl border border-border bg-background px-2 py-1.5 focus-within:ring-2 focus-within:ring-primary/40 focus-within:border-primary/50 transition-all">
          <textarea
            ref={inputRef}
            value={input}
            onChange={e => {
              setInput(e.target.value);
              e.target.style.height = 'auto';
              e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px';
            }}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            placeholder={rateLimitHit ? 'Daily limit reached' : 'Ask anything…'}
            disabled={loading || rateLimitHit}
            rows={1}
            className="flex-1 resize-none bg-transparent px-2 py-1.5 text-[13px] text-foreground placeholder:text-muted-foreground outline-none leading-relaxed disabled:opacity-50 disabled:cursor-not-allowed"
            style={{ minHeight: '32px', maxHeight: '120px' }}
          />
          <button
            onClick={() => sendMessage()}
            disabled={!input.trim() || loading || rateLimitHit}
            aria-label="Send message"
            className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 transition-all duration-150 shadow-sm ${
              !input.trim() || loading || rateLimitHit
                ? 'bg-muted text-muted-foreground cursor-not-allowed'
                : 'bg-tutor-gradient text-white hover:opacity-95 active:scale-95'
            }`}
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
        <div className="flex items-center justify-center gap-1 mt-1.5">
          <Sparkles className="w-2.5 h-2.5 text-muted-foreground" />
          <p className="text-[10px] text-muted-foreground">
            Examly can make mistakes. Check important facts.
          </p>
        </div>
      </div>
    </>
  );
};

export const AiTutorChat = ({ open, onOpenChange, onUnreadChange }: AiTutorChatProps) => {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [unread, setUnread] = useState(0);
  const [rateLimitHit, setRateLimitHit] = useState(false);
  const [messagesSentToday, setMessagesSentToday] = useState(0);
  const [sessionId, setSessionId] = useState<string>(() => crypto.randomUUID());
  const [selectedExamId, setSelectedExamId] = useState<string | null>(null);
  const [selectedSetId, setSelectedSetId] = useState<string | null>(null);
  const [selectedTitle, setSelectedTitle] = useState<string | null>(null);
  const [completedExams, setCompletedExams] = useState<ExamPickerItem[]>([]);
  const [completedQuizzes, setCompletedQuizzes] = useState<QuizPickerItem[]>([]);
  const [pickerDataLoaded, setPickerDataLoaded] = useState(false);

  // Split-view state
  const [splitViewOpen, setSplitViewOpen] = useState(false);
  const [splitViewMode, setSplitViewMode] = useState<'exam' | 'quiz'>('exam');
  const [splitViewContextId, setSplitViewContextId] = useState('');
  const [splitViewTotalScore, setSplitViewTotalScore] = useState(0);
  const [splitViewTotalMarks, setSplitViewTotalMarks] = useState(0);
  const [activeQuestionId, setActiveQuestionId] = useState<string | null>(null);

  // Session summary state
  const [savedSummary, setSavedSummary] = useState<SessionSummary | null>(null);

  // History / sidebar / resume review state
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sessionSearch, setSessionSearch] = useState('');
  const [sessions, setSessions] = useState<Array<{ id: string; title: string | null; preview: string | null; selected_title: string | null; selected_exam_id: string | null; selected_set_id: string | null; updated_at: string }>>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [lastReview, setLastReview] = useState<LastReview | null>(null);
  const autoPickerFiredRef = useRef(false);


  const bottomRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const session = useSession();
  const historyLoadedRef = useRef(false);

  const handleNewChat = () => {
    setMessages([]);
    setSessionId(crypto.randomUUID());
    setRateLimitHit(false);
    setSelectedExamId(null);
    setSelectedSetId(null);
    setSelectedTitle(null);
    setSplitViewOpen(false);
    setActiveQuestionId(null);
    
    autoPickerFiredRef.current = false;
    setTimeout(() => inputRef.current?.focus(), 100);
  };

  const handleClearChat = () => {
    setMessages([]);
  };

  const loadSessions = useCallback(async () => {
    if (!session?.user?.id) return;
    setSessionsLoading(true);
    try {
      const { data } = await supabase
        .from('ai_tutor_sessions')
        .select('id, title, preview, selected_title, selected_exam_id, selected_set_id, updated_at')
        .eq('user_id', session.user.id)
        .order('updated_at', { ascending: false })
        .limit(20);
      setSessions((data as any) ?? []);
    } catch (err) {
      console.error('Failed to load sessions:', err);
    } finally {
      setSessionsLoading(false);
    }
  }, [session?.user?.id]);

  useEffect(() => {
    if (sidebarOpen) loadSessions();
  }, [sidebarOpen, loadSessions]);

  const openSession = useCallback(async (s: {
    id: string;
    title?: string | null;
    selected_title?: string | null;
    selected_exam_id?: string | null;
    selected_set_id?: string | null;
  }) => {
    const { data } = await supabase
      .from('ai_tutor_messages')
      .select('role, content, created_at')
      .eq('session_id', s.id)
      .order('created_at', { ascending: true });
    if (data) {
      setMessages(data.map((m: any, j: number) => ({
        id: `history-${j}`,
        role: m.role as 'user' | 'assistant',
        content: m.content,
        type: 'text',
        timestamp: m.created_at ? new Date(m.created_at) : undefined,
      })));
      setSessionId(s.id);
    }

    // Restore review context if this was a review session.
    // Older sessions may have stored a submission_id instead of exam_id —
    // try to resolve to the real exam_id so downstream queries work.
    let resolvedExamId: string | null = null;
    if (s.selected_exam_id) {
      const { data: sub } = await supabase
        .from('exam_submissions')
        .select('exam_id')
        .eq('id', s.selected_exam_id)
        .maybeSingle();
      resolvedExamId = sub?.exam_id ?? s.selected_exam_id;
      setSelectedExamId(resolvedExamId);
      setSelectedSetId(null);
      setSelectedTitle(s.selected_title ?? s.title ?? 'Exam review');
    } else if (s.selected_set_id) {
      setSelectedSetId(s.selected_set_id);
      setSelectedExamId(null);
      setSelectedTitle(s.selected_title ?? s.title ?? 'Quiz review');
    } else {
      setSelectedExamId(null);
      setSelectedSetId(null);
      setSelectedTitle(null);
    }

    // Offer to reopen the split view for review sessions
    if (resolvedExamId || s.selected_set_id) {
      const mode: 'exam' | 'quiz' = resolvedExamId ? 'exam' : 'quiz';
      const submissionId = (resolvedExamId ?? s.selected_set_id) as string;
      const title = s.selected_title ?? s.title ?? 'Review session';
      setTimeout(() => {
        setMessages(prev => [...prev, {
          id: `reopen-${Date.now()}`,
          role: 'assistant',
          content: '',
          type: 'reopen_review',
          reopenData: { mode, submissionId, title },
        }]);
      }, 200);
    }
  }, []);


  // Load lastReview from localStorage on open
  useEffect(() => {
    if (!open) return;
    try {
      const stored = localStorage.getItem(LAST_REVIEW_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as LastReview;
        if (Date.now() - (parsed.timestamp ?? 0) < 3 * 24 * 60 * 60 * 1000) {
          setLastReview(parsed);
          return;
        }
      }
      setLastReview(null);
    } catch { setLastReview(null); }
  }, [open]);

  const handleResumeReview = useCallback(() => {
    if (!lastReview) return;
    setSplitViewMode(lastReview.mode);
    setSplitViewContextId(lastReview.contextId || lastReview.submissionId);
    setSplitViewTotalScore(lastReview.totalScore ?? 0);
    setSplitViewTotalMarks(lastReview.totalMarks ?? 0);
    setSelectedTitle(lastReview.title);
    if (lastReview.mode === 'exam') setSelectedExamId(lastReview.submissionId);
    else setSelectedSetId(lastReview.submissionId);
    setSplitViewOpen(true);
  }, [lastReview]);

  useEffect(() => {
    if (open) {
      setUnread(0);
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [open]);

  useEffect(() => {
    onUnreadChange?.(unread);
  }, [unread, onUnreadChange]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  useEffect(() => {
    if (!open || !session?.user?.id || historyLoadedRef.current) return;
    historyLoadedRef.current = true;

    (async () => {
      const { data } = await supabase
        .from('ai_tutor_messages')
        .select('role, content, created_at')
        .eq('user_id', session.user.id)
        .order('created_at', { ascending: false })
        .limit(20);

      if (data && data.length > 0) {
        setMessages(
          data.reverse().map((m, i) => ({
            id: `history-${i}`,
            role: m.role as 'user' | 'assistant',
            content: m.content,
            type: 'text',
          }))
        );
      }
    })();
  }, [open, session?.user?.id]);

  const loadPickerData = useCallback(async () => {
    if (pickerDataLoaded || !session?.user?.id) return;
    try {
      const [examsResult, quizzesResult] = await Promise.all([
        supabase
          .from('exam_submissions')
          .select('id, total_score, total_marks, submitted_at, exams(id, title, subject_id)')
          .eq('student_id', session.user.id)
          .in('status', ['graded', 'submitted'])
          .not('total_score', 'is', null)
          .gt('total_marks', 0)
          .order('submitted_at', { ascending: false })
          .limit(20),
        supabase
          .from('practice_question_sets')
          .select('id, set_name, subject_id, subtopics, question_count, created_at')
          .eq('user_id', session.user.id)
          .eq('status', 'published')
          .order('created_at', { ascending: false })
          .limit(20),
      ]);

      if (examsResult.data) {
        setCompletedExams(
          examsResult.data
            .filter((e: any) => e.total_marks > 0)
            .map((e: any) => ({
              id: e.id,
              examId: e.exams?.id ?? '',
              title: e.exams?.title ?? 'Untitled Exam',
              subject: e.exams?.subject_id ?? '',
              score: Number(e.total_score),
              totalMarks: Number(e.total_marks),
              pct: Math.round((Number(e.total_score) / Number(e.total_marks)) * 100),
              submittedAt: e.submitted_at,
            }))
        );
      }

      if (quizzesResult.data) {
        setCompletedQuizzes(
          quizzesResult.data.map((s: any) => ({
            id: s.id,
            title:
              s.set_name ||
              (Array.isArray(s.subtopics) ? s.subtopics.slice(0, 2).join(', ') : s.subtopics) ||
              'Practice Quiz',
            subject: s.subject_id ?? '',
            questionCount: s.question_count ?? 0,
            createdAt: s.created_at,
          }))
        );
      }
      setPickerDataLoaded(true);
    } catch (err) {
      console.error('Failed to load picker data:', err);
    }
  }, [session?.user?.id, pickerDataLoaded]);

  useEffect(() => {
    if (open) loadPickerData();
  }, [open, loadPickerData]);

  const triggerReviewPicker = useCallback(() => {
    
    const hasExams = completedExams.length > 0;
    const hasQuizzes = completedQuizzes.length > 0;

    if (!hasExams && !hasQuizzes) {
      setMessages(prev => [...prev, {
        id: `noreview-${Date.now()}`,
        role: 'assistant',
        content: 'You have not completed any exams or practice quizzes yet. Complete some first and then come back to review them.',
        type: 'text',
      }]);
      return;
    }

    setMessages(prev => {
      const lastMsg = prev[prev.length - 1];
      if (lastMsg?.type === 'exam_picker' || lastMsg?.type === 'quiz_picker') return prev;
      const useExams = completedExams.length >= completedQuizzes.length;
      return [...prev, {
        id: `review-picker-${Date.now()}`,
        role: 'assistant',
        content: 'Which exam or practice quiz would you like to review?',
        type: useExams ? 'exam_picker' : 'quiz_picker',
        pickerData: useExams ? completedExams : completedQuizzes,
      }];
    });
  }, [completedExams, completedQuizzes]);

  // (review picker is now triggered only from the in-header Review button)

  const tutorActions = useCreditActionId();
  const streamAiResponse = useCallback(async (
    msg: string,
    history: Array<{ role: string; content: string }>,
    examId: string | null,
    setId: string | null,
  ) => {
    setLoading(true);
    const actionKey = JSON.stringify([sessionId, examId, setId, msg]);
    const assistantId = `assistant-${Date.now()}`;
    setMessages(prev => [...prev, {
      id: assistantId,
      role: 'assistant',
      content: '',
      type: 'text',
      streaming: true,
    }]);

    try {
      const { data: { session: currentSession } } = await supabase.auth.getSession();
      if (!currentSession) throw new Error('No session');

      const response = await fetch(
        `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ai-tutor-chat`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${currentSession.access_token}`,
          },
          body: JSON.stringify({
            message: msg,
            actionId: await tutorActions.start(actionKey),
            conversationHistory: history,
            selectedExamId: examId ?? undefined,
            selectedSetId: setId ?? undefined,
            selectedTitle: selectedTitle ?? undefined,
            sessionId,
          }),
        }
      );

      if (response.status === 429) {
        const data = await response.json().catch(() => ({ message: 'Rate limit reached.' }));
        setRateLimitHit(true);
        setMessages(prev => prev.map(m => m.id === assistantId
          ? { ...m, content: data.message || 'Daily message limit reached.', streaming: false }
          : m));
        return;
      }

      if (!response.ok || !response.body) throw new Error('AI service error');

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullContent = '';
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() || '';
        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith('data:')) continue;
          const data = trimmed.slice(5).trim();
          if (data === '[DONE]') {
            await tutorActions.complete(actionKey);
            break;
          }
          try {
            const parsed = JSON.parse(data);
            if (parsed.token) {
              fullContent += parsed.token;
              setMessages(prev => prev.map(m =>
                m.id === assistantId ? { ...m, content: fullContent } : m));
            }
          } catch { /* skip */ }
        }
      }

      setMessages(prev => prev.map(m =>
        m.id === assistantId ? { ...m, streaming: false } : m));
      setMessagesSentToday(n => n + 1);
      if (!open && !splitViewOpen) setUnread(u => u + 1);
    } catch (err) {
      console.error('Chat error:', err);
      setMessages(prev => prev.map(m =>
        m.id === assistantId
          ? { ...m, content: 'Sorry, something went wrong. Please try again.', streaming: false }
          : m));
    } finally {
      setLoading(false);
    }
  }, [open, splitViewOpen, sessionId, selectedTitle, tutorActions]);

  const sendMessage = useCallback(async (text?: string) => {
    const msg = (text ?? input).trim();
    if (!msg || loading || !session) return;

    setInput('');
    if (inputRef.current) inputRef.current.style.height = 'auto';

    setMessages(prev => [...prev, {
      id: `user-${Date.now()}`,
      role: 'user',
      content: msg,
      type: 'text',
      timestamp: new Date(),
    }]);

    const intent = detectIntent(msg);
    if (isReviewIntent(intent) && !selectedExamId && !selectedSetId) {
      await new Promise(r => setTimeout(r, 400));

      if (intent === 'exam_review' && completedExams.length > 0) {
        setMessages(prev => [...prev, {
          id: `picker-${Date.now()}`,
          role: 'assistant',
          content: 'Which exam would you like to review?',
          type: 'exam_picker',
          pickerData: completedExams,
        }]);
        return;
      }

      if (intent === 'quiz_review' && completedQuizzes.length > 0) {
        setMessages(prev => [...prev, {
          id: `picker-${Date.now()}`,
          role: 'assistant',
          content: 'Which practice quiz would you like to review?',
          type: 'quiz_picker',
          pickerData: completedQuizzes,
        }]);
        return;
      }

      if (intent === 'general_review') {
        const hasExams = completedExams.length > 0;
        const hasQuizzes = completedQuizzes.length > 0;
        if (hasExams || hasQuizzes) {
          const useExams = completedExams.length >= completedQuizzes.length;
          setMessages(prev => [...prev, {
            id: `picker-${Date.now()}`,
            role: 'assistant',
            content: 'What would you like to review?',
            type: useExams ? 'exam_picker' : 'quiz_picker',
            pickerData: useExams ? completedExams : completedQuizzes,
          }]);
          return;
        }
      }
    }

    const history = messages.slice(-8)
      .map(m => ({
        role: m.role === 'system' ? 'assistant' : m.role,
        content: m.content,
      }))
      .filter(m => m.role === 'user' || m.role === 'assistant');

    await streamAiResponse(msg, history, selectedExamId, selectedSetId);
  }, [input, loading, messages, session, selectedExamId, selectedSetId, completedExams, completedQuizzes, streamAiResponse]);

  const handleExamSelect = useCallback((item: ExamPickerItem) => {
    // Use actual exam.id for both AI context lookups and review panel queries.
    // (item.id is the submission_id; item.examId is the exam_id.)
    const examIdForLookup = item.examId || item.id;
    setSelectedExamId(examIdForLookup);
    setSelectedTitle(item.title);

    setSplitViewMode('exam');
    setSplitViewContextId(examIdForLookup);
    setSplitViewTotalScore(item.score);
    setSplitViewTotalMarks(item.totalMarks);
    setSplitViewOpen(true);
    setActiveQuestionId(null);

    try {
      localStorage.setItem(LAST_REVIEW_KEY, JSON.stringify({
        mode: 'exam',
        submissionId: examIdForLookup,
        contextId: examIdForLookup,
        title: item.title,
        totalScore: item.score,
        totalMarks: item.totalMarks,
        timestamp: Date.now(),
      }));
    } catch { /* ignore */ }

    const followUp = `Let's review my ${item.title} exam. I scored ${item.pct}% (${item.score}/${item.totalMarks} marks). Go through each question I got wrong one by one. For each one: state the question briefly, state what I wrote, explain what was wrong with my answer, and give the correct answer. Be concise — one short paragraph per question.`;

    setMessages(prev => [
      ...prev,
      {
        id: `selected-${Date.now()}`,
        role: 'system',
        content: `Selected: ${item.title} (${item.pct}%)`,
        type: 'selected_exam',
      },
      {
        id: `user-followup-${Date.now()}`,
        role: 'user',
        content: followUp,
        type: 'text',
        timestamp: new Date(),
      },
    ]);

    setTimeout(() => {
      streamAiResponse(followUp, [], examIdForLookup, null);
    }, 350);
  }, [streamAiResponse]);

  const handleQuizSelect = useCallback((item: QuizPickerItem) => {
    setSelectedSetId(item.id);
    setSelectedTitle(item.title);

    setSplitViewMode('quiz');
    setSplitViewContextId(item.id);
    setSplitViewTotalScore(0);
    setSplitViewTotalMarks(0);
    setSplitViewOpen(true);
    setActiveQuestionId(null);

    try {
      localStorage.setItem(LAST_REVIEW_KEY, JSON.stringify({
        mode: 'quiz',
        submissionId: item.id,
        contextId: item.id,
        title: item.title,
        timestamp: Date.now(),
      }));
    } catch { /* ignore */ }

    const followUp = `Let's review my ${item.title} practice quiz. Go through each question I got wrong one by one. For each one: state the question briefly, state what I wrote, explain what was wrong with my answer, and give the correct answer. Be concise — one short paragraph per question.`;

    setMessages(prev => [
      ...prev,
      {
        id: `selected-${Date.now()}`,
        role: 'system',
        content: `Selected: ${item.title}`,
        type: 'selected_quiz',
      },
      {
        id: `user-followup-${Date.now()}`,
        role: 'user',
        content: followUp,
        type: 'text',
        timestamp: new Date(),
      },
    ]);

    setTimeout(() => {
      streamAiResponse(followUp, [], null, item.id);
    }, 350);
  }, [streamAiResponse]);

  const handleQuestionClick = useCallback((question: any) => {
    setActiveQuestionId(question.id);

    const starter = question.isCorrect
      ? `Can you explain Q${question.questionNumber} in more detail?`
      : `Why was I wrong on Q${question.questionNumber}?`;

    setInput(starter);

    setTimeout(() => {
      if (inputRef.current) {
        inputRef.current.focus();
        const len = starter.length;
        try { inputRef.current.setSelectionRange(len, len); } catch { /* ignore */ }
        inputRef.current.style.height = 'auto';
        inputRef.current.style.height = Math.min(inputRef.current.scrollHeight, 120) + 'px';
      }
    }, 100);
  }, []);

  const handleCloseSplitView = useCallback(() => {
    // Save summary when exiting a review session (but keep the chat panel open)
    if (selectedTitle && messages.length > 3) {
      const followupMessages = messages.filter(m => m.type === 'followup_question');
      const answeredFollowups = followupMessages.filter(m => m.followupAnswer);
      const correctFollowups = answeredFollowups.filter(m => m.followupAnswer?.isCorrect).length;
      const wrongCount = answeredFollowups.length - correctFollowups;
      const summary: SessionSummary = {
        title: selectedTitle,
        correctFollowups,
        totalFollowups: answeredFollowups.length,
        topicsReviewed: [],
        keyTakeaway: answeredFollowups.length > 0
          ? correctFollowups === answeredFollowups.length
            ? 'Good progress — you answered all follow-up questions correctly.'
            : `Still working on ${wrongCount} concept${wrongCount !== 1 ? 's' : ''} from this review.`
          : `Reviewed ${selectedTitle} with your AI tutor.`,
      };
      try {
        localStorage.setItem(SESSION_SUMMARY_KEY, JSON.stringify({ ...summary, timestamp: Date.now() }));
      } catch { /* ignore */ }
    }
    setSplitViewOpen(false);
    setActiveQuestionId(null);
  }, [selectedTitle, messages]);

  // Follow-up answer handler: marks message, sends result back to AI
  const handleFollowupAnswer = useCallback(
    (messageId: string, question: FollowUpQuestion, answer: string, isCorrect: boolean) => {
      setMessages(prev => prev.map(m =>
        m.id === messageId
          ? {
              ...m,
              followupAnswer: {
                studentAnswer: answer,
                isCorrect,
                explanation: question.explanation,
              },
            }
          : m
      ));

      const followupMsg = isCorrect
        ? `I answered the follow-up question correctly: "${answer}"`
        : `I got the follow-up question wrong. I answered "${answer}" but the correct answer was "${question.correctAnswer}". Can you explain further?`;

      setTimeout(() => {
        streamAiResponse(followupMsg, [], selectedExamId, selectedSetId);
      }, 500);
    },
    [selectedExamId, selectedSetId, streamAiResponse]
  );

  // Generate session summary from current messages
  const generateSessionSummary = useCallback((): SessionSummary | null => {
    if (!selectedTitle || messages.length < 3) return null;

    const followupMessages = messages.filter(m => m.type === 'followup_question');
    const answeredFollowups = followupMessages.filter(m => m.followupAnswer);
    const correctFollowups = answeredFollowups.filter(m => m.followupAnswer?.isCorrect).length;
    const wrongCount = answeredFollowups.length - correctFollowups;

    const summary: SessionSummary = {
      title: selectedTitle,
      correctFollowups,
      totalFollowups: answeredFollowups.length,
      topicsReviewed: [],
      keyTakeaway: answeredFollowups.length > 0
        ? correctFollowups === answeredFollowups.length
          ? 'Good progress — you answered all follow-up questions correctly.'
          : `Still working on ${wrongCount} concept${wrongCount !== 1 ? 's' : ''} from this review.`
        : `Reviewed ${selectedTitle} with your AI tutor.`,
    };

    try {
      localStorage.setItem(
        SESSION_SUMMARY_KEY,
        JSON.stringify({ ...summary, timestamp: Date.now() })
      );
    } catch { /* ignore */ }

    return summary;
  }, [selectedTitle, messages]);

  // Load saved summary when chat opens
  useEffect(() => {
    if (!open || savedSummary) return;
    try {
      const stored = localStorage.getItem(SESSION_SUMMARY_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        if (Date.now() - (parsed.timestamp ?? 0) < 7 * 24 * 60 * 60 * 1000) {
          const { timestamp: _ts, ...summary } = parsed;
          setSavedSummary(summary as SessionSummary);
        }
      }
    } catch { /* ignore */ }
  }, [open, savedSummary]);

  // Close handler — generates summary if there was a review session
  const handleClose = useCallback(() => {
    if (selectedTitle && messages.length > 3) {
      generateSessionSummary();
    }
    setSplitViewOpen(false);
    setActiveQuestionId(null);
    onOpenChange(false);
  }, [selectedTitle, messages, generateSessionSummary, onOpenChange]);

  const handleDismissSummary = useCallback(() => {
    setSavedSummary(null);
    try { localStorage.removeItem(SESSION_SUMMARY_KEY); } catch { /* ignore */ }
  }, []);

  const handleRevisitSummary = useCallback(() => {
    const title = savedSummary?.title;
    setSavedSummary(null);
    try { localStorage.removeItem(SESSION_SUMMARY_KEY); } catch { /* ignore */ }
    if (title) sendMessage(`Let's continue reviewing ${title}`);
  }, [savedSummary, sendMessage]);

  if (!session) return null;

  const chatBody = (
    <ChatBody
      messages={messages}
      input={input}
      setInput={setInput}
      loading={loading}
      rateLimitHit={rateLimitHit}
      messagesSentToday={messagesSentToday}
      inputRef={inputRef}
      bottomRef={bottomRef}
      sendMessage={sendMessage}
      handleExamSelect={handleExamSelect}
      handleQuizSelect={handleQuizSelect}
      handleFollowupAnswer={handleFollowupAnswer}
      savedSummary={savedSummary}
      onDismissSummary={handleDismissSummary}
      onRevisitSummary={handleRevisitSummary}
      lastReview={lastReview}
      onResumeReview={handleResumeReview}
      onReopenReview={(data) => {
        setSplitViewMode(data.mode);
        setSplitViewContextId(data.submissionId);
        setSelectedTitle(data.title);
        if (data.mode === 'exam') {
          setSelectedExamId(data.submissionId);
          setSelectedSetId(null);
        } else {
          setSelectedSetId(data.submissionId);
          setSelectedExamId(null);
        }
        setSplitViewOpen(true);
      }}
      onDismissReopen={(messageId) => {
        setMessages(prev => prev.filter(m => m.id !== messageId));
      }}
    />
  );

  // Group sessions by recency for the slide-in sidebar
  const groupedSessions = (() => {
    const filtered = sessions.filter(s => {
      if (!sessionSearch.trim()) return true;
      const q = sessionSearch.toLowerCase();
      const title = (s.selected_title ?? s.title ?? '').toLowerCase();
      const preview = (s.preview ?? '').toLowerCase();
      return title.includes(q) || preview.includes(q);
    });
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const startOfYesterday = startOfToday - 86400000;
    const start7d = startOfToday - 7 * 86400000;
    const groups: { label: string; items: typeof sessions }[] = [
      { label: 'Today', items: [] },
      { label: 'Yesterday', items: [] },
      { label: 'Previous 7 days', items: [] },
      { label: 'Older', items: [] },
    ];
    for (const s of filtered) {
      const t = new Date(s.updated_at).getTime();
      if (t >= startOfToday) groups[0].items.push(s);
      else if (t >= startOfYesterday) groups[1].items.push(s);
      else if (t >= start7d) groups[2].items.push(s);
      else groups[3].items.push(s);
    }
    return groups.filter(g => g.items.length > 0);
  })();

  const currentSessionMeta = sessions.find(s => s.id === sessionId);
  const headerSubtitle = currentSessionMeta?.selected_title ?? currentSessionMeta?.title ?? selectedTitle ?? 'AI revision tutor';

  const sessionSidebar = (
    <>
      {/* Scrim */}
      <button
        type="button"
        aria-label="Close menu"
        onClick={() => setSidebarOpen(false)}
        className={`absolute inset-0 z-10 bg-black/30 transition-opacity duration-200 ${sidebarOpen ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      />
      {/* Slide-in panel */}
      <aside
        className={`absolute inset-y-0 left-0 z-20 w-[300px] max-w-[85%] flex flex-col bg-[hsl(var(--surface-panel))] border-r border-border shadow-xl transition-transform duration-200 ease-out ${sidebarOpen ? 'translate-x-0' : '-translate-x-full'}`}
      >
        {/* Brand row */}
        <div className="flex items-center justify-between gap-2 px-3 py-3 border-b border-border">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-tutor-gradient flex items-center justify-center shadow-sm flex-shrink-0">
              <GraduationCap className="w-4 h-4 text-white" strokeWidth={2.2} />
            </div>
            <div className="text-sm font-semibold text-foreground truncate">Examly</div>
          </div>
          <button
            onClick={() => setSidebarOpen(false)}
            aria-label="Close menu"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Search */}
        <div className="px-3 pt-3">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground pointer-events-none" />
            <input
              value={sessionSearch}
              onChange={e => setSessionSearch(e.target.value)}
              placeholder="Search conversations"
              className="w-full h-9 pl-8 pr-3 rounded-lg bg-muted/40 border border-border text-[12.5px] text-foreground placeholder:text-muted-foreground outline-none focus:border-primary/50 focus:bg-muted/60 transition-colors"
            />
          </div>
        </div>

        {/* Action buttons */}
        <div className="px-3 pt-3 space-y-2">
          <button
            onClick={() => { handleNewChat(); setSidebarOpen(false); }}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg border border-border bg-background hover:bg-muted/60 transition-colors text-[12.5px] font-medium text-foreground"
          >
            <Plus className="w-3.5 h-3.5" /> New chat
          </button>
          <button
            onClick={() => {
              setSidebarOpen(false);
              if (!pickerDataLoaded) {
                loadPickerData().then(() => triggerReviewPicker());
              } else {
                triggerReviewPicker();
              }
            }}
            className="w-full flex items-center gap-2 px-3 py-2 rounded-lg bg-tutor-gradient text-white text-[12.5px] font-semibold shadow-sm hover:opacity-95 transition-opacity"
          >
            <BookOpen className="w-3.5 h-3.5" /> Review an exam
          </button>
        </div>

        {/* Session list */}
        <div className="flex-1 overflow-y-auto scroll-themed mt-3">
          {sessionsLoading ? (
            <div className="flex items-center justify-center h-24">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            </div>
          ) : groupedSessions.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-32 gap-2 px-4 text-center">
              <p className="text-xs text-muted-foreground">
                {sessionSearch ? 'No conversations match' : 'No past conversations yet'}
              </p>
            </div>
          ) : (
            groupedSessions.map(group => (
              <div key={group.label} className="pb-2">
                <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {group.label}
                </div>
                {group.items.map(s => (
                  <button
                    key={s.id}
                    onClick={() => { openSession(s); setSidebarOpen(false); }}
                    className={`w-full text-left px-3 py-2 hover:bg-muted/60 transition-colors group ${s.id === sessionId ? 'bg-muted/50' : ''}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="text-[12.5px] font-semibold text-foreground truncate group-hover:text-primary transition-colors">
                          {s.selected_title ?? s.title ?? 'Chat session'}
                        </div>
                        {s.preview && (
                          <div className="text-[11px] text-muted-foreground truncate mt-0.5">
                            {s.preview}
                          </div>
                        )}
                      </div>
                      {(s.selected_exam_id || s.selected_set_id) && (
                        <span className="flex-shrink-0 px-1.5 py-0.5 rounded bg-warning/15 border border-warning/30 text-[9px] font-semibold uppercase tracking-wide text-warning">
                          Review
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            ))
          )}
        </div>

        {/* Account footer */}
        {session?.user && (
          <div className="border-t border-border px-3 py-2.5 flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-full bg-tutor-gradient flex items-center justify-center text-white text-[11px] font-semibold flex-shrink-0">
              {(session.user.email ?? '?').charAt(0).toUpperCase()}
            </div>
            <div className="text-[11.5px] text-foreground truncate min-w-0 flex-1">
              {session.user.email}
            </div>
          </div>
        )}
      </aside>
    </>
  );

  return (
    <>
      {/* Split review view */}
      {splitViewOpen && (
        <SplitReviewView
          mode={splitViewMode}
          contextId={splitViewContextId}
          title={selectedTitle || ''}
          totalScore={splitViewTotalScore}
          totalMarks={splitViewTotalMarks}
          onQuestionClick={handleQuestionClick}
          onClose={handleCloseSplitView}
          activeQuestionId={activeQuestionId}
          chatContent={chatBody}
        />
      )}

      {/* Compact panel — only when split view is closed */}
      {open && !splitViewOpen && (
        <div
          className="fixed bg-background border border-border shadow-2xl flex flex-col z-[9998] rounded-2xl overflow-hidden
            inset-x-3 bottom-24 top-20
            sm:inset-x-auto sm:right-6 sm:bottom-24 sm:top-auto sm:w-[420px] sm:h-[640px]"
          style={{ animation: 'aiChatPopUp 0.25s cubic-bezier(0.16, 1, 0.3, 1)' }}
        >
          {/* Header */}
          <div className="flex items-center gap-2 px-3 py-2.5 border-b border-border bg-background/95 backdrop-blur-sm flex-shrink-0">
            <button
              onClick={() => setSidebarOpen(true)}
              aria-label="Open menu"
              className="w-8 h-8 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors flex-shrink-0"
            >
              <Menu className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-2 min-w-0 flex-1">
              <div className="w-8 h-8 rounded-xl bg-tutor-gradient flex items-center justify-center shadow-sm flex-shrink-0">
                <GraduationCap className="w-4 h-4 text-white" strokeWidth={2.2} />
              </div>
              <div className="leading-tight min-w-0">
                <div className="text-sm font-semibold text-foreground truncate">Examly</div>
                <div className="text-[11px] text-muted-foreground truncate">{headerSubtitle}</div>
              </div>
            </div>

            {selectedTitle && (
              <div className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-primary/10 text-primary max-w-[110px] flex-shrink min-w-0">
                <span className="text-[10px] font-medium truncate">{selectedTitle}</span>
                <button
                  onClick={() => {
                    setSelectedExamId(null);
                    setSelectedSetId(null);
                    setSelectedTitle(null);
                  }}
                  className="flex-shrink-0 hover:text-primary/70 transition-colors"
                  aria-label="Clear context"
                >
                  <X size={10} />
                </button>
              </div>
            )}

            <div className="flex items-center gap-1 flex-shrink-0">
              <button
                onClick={() => {
                  if (!pickerDataLoaded) {
                    loadPickerData().then(() => triggerReviewPicker());
                  } else {
                    triggerReviewPicker();
                  }
                }}
                title="Review my work"
                className="flex items-center gap-1 px-2 py-1 rounded-full text-[11px] font-medium bg-primary/10 text-primary hover:bg-primary/15 transition-colors"
              >
                <BookOpen className="w-3 h-3" />
                Review
              </button>
              <button
                onClick={handleNewChat}
                title="New chat"
                aria-label="New chat"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <Plus className="w-4 h-4" />
              </button>
              <button
                onClick={handleClose}
                aria-label="Close chat"
                className="w-7 h-7 rounded-lg flex items-center justify-center text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Body container (relative so sidebar can slide in over chat) */}
          <div className="relative flex-1 flex flex-col min-h-0">
            {chatBody}
            {sessionSidebar}
          </div>
        </div>
      )}


      <style>{`
        @keyframes aiChatPopUp {
          from { opacity: 0; transform: translateY(16px) scale(0.96); }
          to   { opacity: 1; transform: translateY(0)    scale(1);    }
        }
        @keyframes aiCursorBlink {
          0%, 100% { opacity: 1; }
          50%       { opacity: 0; }
        }
        @keyframes aiTypingBounce {
          0%, 80%, 100% { transform: translateY(0);    }
          40%            { transform: translateY(-4px); }
        }
        @keyframes aiMessageSlide {
          from { opacity: 0; transform: translateY(6px); }
          to   { opacity: 1; transform: translateY(0);   }
        }
        @keyframes aiSuggestionFade {
          from { opacity: 0; transform: translateY(4px); }
          to   { opacity: 1; transform: translateY(0);   }
        }
      `}</style>
    </>
  );
};
