const fixture = new URLSearchParams(location.search).get('fixture');
const subject = location.hash === '#prose' || fixture === 'uuid-history' ? 'History' : 'Mathematics';
const subjectId = 'f798a261-e3d7-420a-8f74-1199eaec7737';
const uuidSet = fixture?.startsWith('uuid-');
const practiceSet = {
  set_name: fixture === 'keyboard' ? 'Mathematics · Algebra practice' : 'Offline test with a long title for a narrow quiz header and a full question number',
  subject_id: uuidSet ? subjectId : subject,
  generation_context: fixture === 'uuid-context' ? { subject_name: subject } : null,
  question_count: 1,
};
const user = { id: 'synthetic' };
const load = (key: string) => JSON.parse(localStorage.getItem(key) ?? 'null');
const save = (key: string, record: any) => localStorage.setItem(key, JSON.stringify(record));
const questions = ['a', 'b'].map((id, i) => ({
  id,
  question_number: '1(' + id + ')',
  question_number_int: i + 1,
  root_question_number: '1',
  question_type: 'written',
  marks: fixture === 'uuid-short' ? 2 : 4,
  question_text: i ? 'Describe the method.' : fixture === 'keyboard' ? 'Rearrange 2y = x + 1 to make y the subject. Show your working.' : 'State your result.',
  subject: uuidSet ? undefined : subject,
  ...(!i && fixture === 'interpretation' ? {
    question_type: 'graph_interpretation',
    diagram_config: {
      graphType: 'interpretation',
      graphConfig: {
        domainX: [0, 5], domainY: [0, 5],
        series: [{ name: 'Line', data: [{ x: 0, y: 0 }, { x: 4, y: 4 }] }],
      },
      interpretationFields: [
        { id: 'line', type: 'text', question: 'Write down the equation of the line.' },
        { id: 'description', type: 'text', question: 'Describe the trend.' },
        { id: 'number', type: 'numeric', question: 'Give the gradient.' },
        { id: 'selection', type: 'mcq', question: 'Choose a label.', options: ['A', 'B'] },
      ],
    },
  } : {}),
  ...(!i && fixture === 'graph' ? {
    question_type: 'graph_transformation',
    question_text: 'Use the graph to complete the parts below.',
    diagram_config: {
      graphType: 'transformation',
      graphConfig: { domainX: [-5, 5], domainY: [-5, 5] },
      originalFunction: { description: 'y = f(x)', keyPoints: [{ x: 0, y: 0, label: 'A' }] },
      parts: [
        { id: 'c', questionType: 'equation', prompt: 'Write the equation.' },
        { id: 'd', questionType: 'set', prompt: 'Give the range in set notation.' },
        { id: 'e', questionType: 'text', prompt: 'Describe the change.' },
        { id: 'f', questionType: 'value', prompt: 'Give a number.' },
      ].map(part => ({ ...part, transformation: 'y = f(x)', marks: 1, correctAnswer: {} })),
    },
  } : {}),
}));
export const supabase = {
  rpc: async (name: string) => {
    if (name !== 'examly_credit_summary') return {data:null,error:null};
    return {data:{
      allowance:250, balance:2,
      prices:{exam_generation:10,exam_marking:5,practice_generation:3,practice_marking:1,profile_creation:5,tutoring:1},
      history:[],
    },error:null};
  },
  auth: {
    getUser: async () => ({ data: { user } }),
    getSession: async () => ({ data: { session: { user, access_token: 'mock' } } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
  },
  from(table: string) {
    const chain: any = {};
    let matchedSubject = false;
    for (
      const k of [
        'select',
        'eq',
        'ilike',
        'single',
        'maybeSingle',
        'order',
        'in',
        'update',
        'upsert',
        'insert',
        'delete',
        'limit',
      ]
    ) {
      chain[k] = (value: any, match?: string) => {
        if (table === 'subjects' && k === 'eq' && value === 'id' && match === subjectId) {
          matchedSubject = true;
          save('subjectLookup', match);
        }
        if (k === 'upsert' && table === 'practice_set_progress') {
          save('progress', { ...load('progress'), ...value });
        }
        return chain;
      };
    }
    chain.then = (done: any) =>
      Promise.resolve({
        data: table === 'exams'
          ? { title: 'Offline test', subject_id: subject }
          : table === 'practice_question_sets'
          ? practiceSet
          : table === 'subjects' && matchedSubject && fixture !== 'uuid-context' && fixture !== 'uuid-missing'
          ? { id: subjectId, name: subject }
          : table === 'practice_question_answers'
          ? load('graded') ?? []
          : table === 'practice_set_progress'
          ? load('progress')
          : null,
        error: null,
      }).then(done);
    return chain;
  },
  functions: {
    invoke: async (name: string, { body }: any = {}) => {
      if (name === 'get-exam-questions') {
        const rows = load('rows') ?? {};
        const method = load('method');
        const completed = !!load('submitted');
        const marking = method === 'self' && body.selfMarking;
        const answered = questions.filter(q => rows[q.id]?.answer_text?.trim()).length;
        return {
          data: {
            questions: marking ? questions.map(q => ({
              ...q, answerPresent: !!rows[q.id]?.answer_text?.trim(), scoreIncrement: 1,
              selfCriteria: 'Offline marking guide for ' + q.question_number,
            })) : completed ? questions.map(q => ({
              ...q, correct_answer: 'Offline marking guide for ' + q.question_number,
            })) : questions,
            existingAnswers: completed ? questions.map(q => ({
              ...rows[q.id],
              question_id: q.id,
              score: method === 'self' ? load('marks')[q.id] :
                rows[q.id]?.answer_text?.trim() ? 4 / answered : 0,
            })) : Object.values(rows),
            timer: fixture === 'expiry' ? {enabled:true, duration_minutes:90, time_remaining_seconds:2} : null,
            canSelfMark: true, selfTotalMarks: 8,
            submission: {
              status: completed ? 'graded' : method ? 'submitted' : 'in_progress',
              marking_method: method, total_score: load('score'), total_marks: 8,
              ...(marking && {self_marks: load('marks') ?? {}, self_mark_revision: load('revision') ?? 0}),
            },
          },
        };
      }
      if (name === 'submit-student-answer') {
        if (load('method')) throw new Error('Cannot change a frozen answer');
        save('rows', {
          ...load('rows'),
          [body.questionId]: {
            question_id: body.questionId,
            answer_text: body.answerText,
            answer_latex: body.answerLatex,
            answer_format: body.answerFormat,
            is_flagged: body.isFlagged,
          },
        });
      }
      if (name === 'submit-exam') {
        save('methods', [...load('methods') ?? [], body.method]);
        if (body.method === 'freeze') {
          save('method', 'pending');
          return {data:{success:true,method:'pending',frozen:true}};
        }
        if (body.method === 'self') {
          save('method', 'self');
          return {data:{success:true,method:'self',frozen:true}};
        }
        if (body.method === 'save_self') {
          if (JSON.stringify(load('marks')) === JSON.stringify(body.marks)) {
            return {data:{success:true, revision:load('revision'),marks:load('marks')}};
          }
          if (body.revision !== (load('revision') ?? 0)) return {data:{conflict:true}};
          save('revision', body.revision + 1);
          save('marks', body.marks);
          return {data:{success:true, revision:body.revision + 1, marks:body.marks}};
        }
        if (body.method === 'finish_self') {
          if (body.revision !== load('revision')) return {data:{conflict:true}};
          save('score', Object.values<number>(load('marks')).reduce((sum, v) => sum + v, 0));
        } else if (body.method === 'ai' || body.method === 'upgrade') {
          if (body.method === 'upgrade' && (!load('submitted') || load('method') !== 'self')) {
            throw new Error('No finished self-marked attempt');
          }
          save('method', 'ai');
          save('score', 4);
        } else {
          throw new Error('Unexpected marking method');
        }
        save('submitted', true);
        return {data:{success:true,totalScore:load('score'),totalMarks:8,percentage:load('score') * 12.5}};
      }
      if (name === 'question-response') return { data: { questions: [questions[0]] } };
      if (name === 'grade-practice-question') {
        save('calls', [...load('calls') ?? [], body]);
        const grade = { score: 2, isCorrect: false, feedback: 'Mock partial credit' };
        save('graded', [{
          ...grade,
          answer_text: body.answerText,
          question_id: body.questionId,
          submitted_at: '2026-01-02',
        }]);
        return { data: grade };
      }
      return { data: { success: true } };
    },
  },
};
