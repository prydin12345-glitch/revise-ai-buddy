const fixture = new URLSearchParams(location.search).get('fixture');
const subject = location.hash === '#prose' || fixture === 'uuid-history' ? 'History' : 'Mathematics';
const subjectId = 'f798a261-e3d7-420a-8f74-1199eaec7737';
const uuidSet = fixture?.startsWith('uuid-');
const practiceSet = {
  set_name: 'Offline test with a long title for a narrow quiz header and a full question number',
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
  question_text: i ? 'Describe the method.' : 'State your result.',
  subject: uuidSet ? undefined : subject,
}));
export const supabase = {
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
        return {
          data: {
            questions,
            existingAnswers: Object.values(load('rows') ?? {}),
            timer: null,
            submission: { status: load('submitted') ? 'graded' : 'in_progress', score: 4, total_marks: 8 },
          },
        };
      }
      if (name === 'submit-student-answer') {
        save('rows', {
          ...load('rows'),
          [body.questionId]: {
            question_id: body.questionId,
            answer_text: body.answerText,
            answer_latex: body.answerLatex,
            answer_format: body.answerFormat,
            is_flagged: body.isFlagged,
            score: 2,
          },
        });
      }
      if (name === 'submit-exam') save('submitted', true);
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
