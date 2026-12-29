import { beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSubjectProfileStats, subjectProfileStatsQuery } from '@/lib/subject-profile-stats-query';
import { WorkspaceStore } from '@/hooks/use-workspace-session';
import { workspaceQueryClient } from '@/lib/workspace-query-client';
import { selectSubjectProfileStats } from '@/lib/subject-profile-stats';
const state = vi.hoisted(() => ({ rows: {} as Record<string, Record<string, unknown>[]>, failed: '', authOwner: 'owner', calls: [] as { table: string; steps: unknown[][] }[] }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth: { getUser: async () => ({ data: { user: { id: state.authOwner } }, error: null }) }, from(table: string) {
  const call = { table, steps: [] as unknown[][] }; state.calls.push(call); const q: Record<string, unknown> = {};
  for (const method of ['select', 'eq', 'in', 'gte', 'lte', 'order', 'range', 'not', 'abortSignal', 'maybeSingle']) q[method] = (...args: unknown[]) => { call.steps.push([method, ...args]); return q; };
  q.then = (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
    let rows = [...(state.rows[table] || [])];
    for (const [method, column, value] of call.steps) {
      if (method === 'eq' && typeof column === 'string' && !column.includes('.')) rows = rows.filter(row => row[column] === value);
      if (method === 'in' && typeof column === 'string') rows = rows.filter(row => (value as unknown[]).includes(row[column]));
      if (method === 'range') rows = rows.slice(Number(column), Number(value) + 1);
    }
    const data = call.steps.some(step => step[0] === 'maybeSingle') ? rows[0] || null : rows;
    return Promise.resolve({ data, error: state.failed === table ? new Error('Fixture failure') : null }).then(resolve, reject);
  }; return q;
} } }));
const now = new Date('2026-10-24T12:00:00Z'), date = '2026-10-23T10:00:00Z';
const submission = (id: string, release: boolean, status = 'graded') => ({ id: 'sub-' + id, exam_id: id, student_id: 'owner', submitted_at: date, total_score: release ? 5 : null, total_marks: release ? 10 : null, status, time_taken_seconds: 3600, exams: { title: id, subject_id: 'Biology', profile_id: 'full', grade_released: release } });
beforeEach(() => { state.authOwner = 'owner'; state.failed = ''; state.calls = []; state.rows = {
  exam_submission_metadata: [submission('released', true), submission('locked', false), submission('pending', true, 'marking_failed')],
  user_subjects: [{ id: 'subject-id', subject_name: 'Biology', subject_color: '#123456', exam_board: 'OCR', user_id: 'owner' }],
  subject_exam_profiles: [{ id: 'full', profile_name: 'Paper 1', subject_name: 'Biology', educational_tier: 'alevel', exam_board: 'OCR', assessment_tier: 'not_tiered', user_id: 'owner' }],
  exam_questions: [{ id: 'q1', exam_id: 'released', question_number: '2(b)', marks: 4, topic_tag: 'cell alias' }, { id: 'q2', exam_id: 'released', question_number: '3', marks: 3, topic_tag: 'Cells' }, { id: 'secret-q', exam_id: 'locked', question_number: '1', marks: 5, topic_tag: 'Private' }],
  student_answers: [{ id: 'a1', student_id: 'owner', exam_id: 'released', question_id: 'q1', score: 0, submitted_at: date }, { id: 'a2', student_id: 'owner', exam_id: 'released', question_id: 'q2', score: null, submitted_at: date }, { id: 'private', student_id: 'owner', exam_id: 'locked', question_id: 'secret-q', score: 0, submitted_at: date }, { id: 'another', student_id: 'another-owner', exam_id: 'released', question_id: 'q1', score: 4, submitted_at: date }],
  practice_set_progress: [{ id: 'progress', set_id: 'set', user_id: 'owner', completed_at: date, time_spent_seconds: 1800, practice_question_sets: { id: 'set', subject_id: 'Biology', set_name: 'Quiz', profile_id: 'full', total_questions_generated: 2 } }],
  practice_questions: [{ id: 'pq1', set_id: 'set', subtopic: 'Cells', marks: 2 }, { id: 'pq2', set_id: 'set', subtopic: 'Cells', marks: 2 }],
  practice_question_answers: [{ id: 'pa1', user_id: 'owner', set_id: 'set', question_id: 'pq1', score: 2, submitted_at: date }, { id: 'pa2', user_id: 'owner', set_id: 'set', question_id: 'pq2', score: null, submitted_at: date }],
  topic_aliases: [{ alias: 'cell alias', canonical_topic: 'Cells' }],
  revision_tasks: [{ id: 'task', subject: 'Biology', user_id: 'owner', date, duration: 60, is_completed: true }],
  revision_goals: [{ user_id: 'owner', subject: 'Biology', target_percentage: 80, deadline: null }],
  user_streaks: [{ user_id: 'owner', current_streak: 3, longest_streak: 5, last_exam_submitted_at: date }],
}; });

describe('profile-aware Stats metadata loader', () => {
  it('loads only released valid exam question metadata and never selects private answer material', async () => {
    const data = await loadSubjectProfileStats('owner', new AbortController().signal, now);
    expect(data.subjects[0]).toMatchObject({ id: 'subject-id', educationLevel: 'alevel' });
    expect(data.attempts).toHaveLength(1); expect(data.pending).toHaveLength(3); // Locked, marking failure and incomplete quiz.
    expect(data.wrongQuestions).toHaveLength(1); expect(data.wrongQuestions[0]).toMatchObject({ questionId: 'q1', score: 0, topic: 'Cells', profileId: 'full', profileName: 'Paper 1' });
    expect(data.topicAnswers.some(row => row.topic === 'Private')).toBe(false);
    for (const call of state.calls) for (const step of call.steps.filter(step => step[0] === 'select')) expect(String(step[1])).not.toMatch(/correct_answer|response_key|question_text|answer_text|marking_scheme/);
    for (const call of state.calls.filter(call => call.table === 'exam_questions' || call.table === 'student_answers')) expect(call.steps).toContainEqual(['in', 'exam_id', ['released']]);
    const selected = selectSubjectProfileStats(data, { subjectId: 'subject-id' }, now);
    expect(selected.topics[0]).toMatchObject({ examScore: 0, practiceScore: 100, unifiedScore: 33.33, pendingQuestionCount: 2 });
    expect(selected.unassignedStudyHours).toBe(1); expect(selected.targetPercentage).toBe(80);
  });
  it.each(['exam_submission_metadata', 'practice_set_progress', 'subject_exam_profiles', 'user_subjects', 'revision_tasks', 'revision_goals', 'user_streaks', 'exam_submissions', 'subject_master_topics', 'exam_questions', 'student_answers', 'practice_questions', 'practice_question_answers', 'topic_aliases'])('surfaces %s failure instead of returning a healthy empty view', async table => {
    state.failed = table;
    await expect(loadSubjectProfileStats('owner', new AbortController().signal, now)).rejects.toThrow(/load|activity/);
  });
  it('excludes failed, unsubmitted and invalid question marks from mistakes while preserving a true zero', async () => {
    state.rows.student_answers.push({ id: 'newer-null', student_id: 'owner', exam_id: 'released', question_id: 'q1', score: null, submitted_at: '2026-10-23T11:00:00Z' });
    const data = await loadSubjectProfileStats('owner', new AbortController().signal, now);
    expect(data.wrongQuestions).toEqual([]); expect(data.topicAnswers.find(row => row.questionId === 'q1')?.score).toBeNull();
  });
  it('resolves a subject-specific alias before a global fallback without merging another subject’s alias', async () => {
    state.rows.topic_aliases = [
      { alias: 'cell alias', canonical_topic: 'Biology cells', subject: 'Biology' },
      { alias: 'cell alias', canonical_topic: 'Global cells', subject: null },
      { alias: 'cell alias', canonical_topic: 'Chemistry atoms', subject: 'Chemistry' },
    ];
    let data = await loadSubjectProfileStats('owner', new AbortController().signal, now);
    expect(data.topicAnswers.find(row => row.questionId === 'q1')?.topic).toBe('Biology cells');
    state.rows.topic_aliases.shift();
    data = await loadSubjectProfileStats('owner', new AbortController().signal, now);
    expect(data.topicAnswers.find(row => row.questionId === 'q1')?.topic).toBe('Global cells');
    state.rows.topic_aliases = [{ alias: 'cell alias', canonical_topic: 'Chemistry atoms', subject: 'Chemistry' }];
    data = await loadSubjectProfileStats('owner', new AbortController().signal, now);
    expect(data.topicAnswers.find(row => row.questionId === 'q1')?.topic).toBe('cell alias');
  });
  it('does not reuse an older released submission after a newer marking failure', async () => {
    state.rows.exam_submission_metadata.unshift({ ...submission('released', true, 'marking_failed'), submitted_at: '2026-10-24T10:00:00Z' });
    const data = await loadSubjectProfileStats('owner', new AbortController().signal, now);
    expect(data.attempts).toEqual([]); expect(data.wrongQuestions).toEqual([]);
    expect(data.topicAnswers.filter(row => row.source === 'exam')).toEqual([]);
    expect(state.calls.filter(call => call.table === 'exam_questions')).toHaveLength(0);
  });
  it('honours cancellation and does not read rows for another account', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(loadSubjectProfileStats('owner', controller.signal, now)).rejects.toMatchObject({ name: 'AbortError' });
    const data = await loadSubjectProfileStats('another-owner', new AbortController().signal, now);
    expect(data.attempts).toEqual([]); expect(data.wrongQuestions).toEqual([]); expect(data.topicAnswers).toEqual([]);
  });
  it('trusts authorised metadata totals for owner or assignment release even when the paper-wide flag is false', async () => {
    state.rows.exam_submission_metadata[0] = { ...submission('released', true), exams: { ...(submission('released', true).exams), grade_released: false } };
    const data = await loadSubjectProfileStats('owner', new AbortController().signal, now);
    expect(data.attempts.find(row => row.id === 'released')?.score).toBe(50);
    expect(data.wrongQuestions.find(row => row.questionId === 'q1')?.score).toBe(0);
    expect(data.pending.some(row => row.id === 'locked')).toBe(true);
  });
  it('keeps authorised question review available while explicitly flagging missing raw topic access', async () => {
    state.rows.exam_question_metadata = state.rows.exam_questions.map(({ id, exam_id, question_number, marks }) => ({ id, exam_id, question_number, marks }));
    state.rows.exam_questions = [];
    const data = await loadSubjectProfileStats('owner', new AbortController().signal, now);
    expect(data.attempts).toHaveLength(1);
    expect(data.wrongQuestions[0]).toMatchObject({ questionId: 'q1', score: 0, topic: 'Question 2(b)' });
    expect(data.topicUnavailableExams).toEqual([{ examId: 'released', subject: 'Biology', profileId: 'full' }]);
    expect(selectSubjectProfileStats(data, { subjectId: 'subject-id', profileId: 'full' }, now).topicUnavailableCount).toBe(1);
    expect(selectSubjectProfileStats(data, { subjectId: 'subject-id', profileId: 'unprofiled' }, now).topicUnavailableCount).toBe(0);
  });

  it('does not silently discard authorised history whose exam identity is not readable', async () => {
    state.rows.exam_submission_metadata.push({ ...submission('restricted-identity', true), exams: null });
    const data = await loadSubjectProfileStats('owner', new AbortController().signal, now);
    expect(data.unavailableExamCount).toBe(1);
    expect(data.attempts.some(row => row.id === 'restricted-identity')).toBe(false);
    expect(state.calls.find(call => call.table === 'exam_submission_metadata')?.steps.find(step => step[0] === 'select')?.[1]).not.toContain('!inner');
  });
  it('does not call incomplete revision tasks recorded study time', async () => {
    for (const [index, is_completed] of [false, null, undefined].entries()) {
      state.rows.revision_tasks.push({ id: `todo-${index}`, user_id: 'owner', subject: 'Biology', date, duration: 120, is_completed });
    }
    const data = await loadSubjectProfileStats('owner', new AbortController().signal, now);
    expect(selectSubjectProfileStats(data, { subjectId: 'subject-id' }, now).unassignedStudyHours).toBe(1);
    expect(state.calls.find(call => call.table === 'revision_tasks')?.steps).toContainEqual(['eq', 'is_completed', true]);
  });

  it('shares the same verified-owner query definition between route preparation and page reads', async () => {
    const store = new WorkspaceStore('owner');
    try {
      const query = subjectProfileStatsQuery(store);
      expect(query.queryKey).toEqual(['workspace-subject-profile-stats:v1', 'owner']);
      const data = await workspaceQueryClient(store).fetchQuery(query);
      expect(data.subjects[0]?.id).toBe('subject-id');
      expect(data.attempts[0]?.id).toBe('released');
    } finally { workspaceQueryClient(store).clear(); }
  });
  it('refuses a changed account in the route preparation query before any metadata is read', async () => {
    state.authOwner = 'someone-else';
    const store = new WorkspaceStore('owner');
    try {
      await expect(subjectProfileStatsQuery(store).queryFn()).rejects.toThrow('Your account changed');
      expect(state.calls).toEqual([]);
    } finally { workspaceQueryClient(store).clear(); }
  });

});

// Synthetic allocations reproduce the published aggregates only. No saved student data.
describe('completed papers and frozen choices', () => {
  const after = new Date('2026-12-29T10:00:00Z');
  const load = () => loadSubjectProfileStats('owner', new AbortController().signal, after);
  beforeEach(() => {
    for (const key of Object.keys(state.rows)) state.rows[key] = [];
    state.rows.exam_submissions = [];
  });
  function paper(id: string, title: string, when: string, grade: number, total: number,
    groups: Record<string, [number, number | null][]>, profile: string | null = null,
    method: string | null = null) {
    const exams = { title, subject_id: 'Mathematics', profile_id: profile, grade_released: false, exam_board: 'Edexcel', qualification_level: profile ? 'GCSE' : 'A-level' };
    const sub = { ...submission(id, true), exams, submitted_at: when, total_score: grade, total_marks: total, marking_method: method };
    state.rows.exam_submission_metadata.push(sub);
    const frozen: Record<string, unknown> = { id: sub.id, exam_id: id, student_id: 'owner', status: 'graded', exam_choice_marking: null, exams };
    state.rows.exam_submissions.push(frozen);
    let n = 0;
    for (const [topic_tag, parts] of Object.entries(groups)) for (const [marks, score] of parts) {
      const number = String(++n), q = id + '-' + number;
      state.rows.exam_questions.push({ id: q, exam_id: id, question_number: number, root_question_number: number, marks, topic_tag });
      if (score !== null) state.rows.student_answers.push({ id: 'a-' + q, exam_id: id, student_id: 'owner', question_id: q, score, submitted_at: '2026-06-10T10:00:00Z' });
    }
    return frozen;
  }

  it('reconciles Paper 1H, Chicken but and mamamia across Dashboard, Stats and topic history', async () => {
    paper('g','QA — GCSE Maths Paper 1H (PR90–91 retest)','2026-12-27T14:57:00Z',62,80,{
      Number:[[3,3],[3,3],[4,4],[4,4]], Statistics:[[4,3],[4,4]],
      'Ratio, proportion and rates of change':[[3,3],[4,2],[4,4]],
      Algebra:[[2,2],[2,2],[3,3],[3,3],[3,3],[4,2],[5,2]],
      Probability:[[4,3],[4,2]], 'Geometry and measures':[[4,3],[4,3],[4,2],[5,2]],
    },'higher');
    paper('c','Chicken but','2026-12-28T16:28:00Z',15,28,{Algebra:[[8,5]],Functions:[[6,3],[7,3],[7,4]]});
    paper('m','mamamia','2026-12-28T21:35:00Z',12,23,{'Quadratic graphs':[[7,5],[7,5]],'Transformations of Graphs':[[9,2]]});
    state.rows.student_answers.push(state.rows.student_answers[0]);
    const originalAlgebra = state.rows.exam_questions.filter(row=>row.topic_tag==='Algebra' && row.exam_id==='g');
    const oldMean = originalAlgebra.reduce((sum,q)=>sum+Number(state.rows.student_answers.find(a=>a.question_id===q.id)?.score)/Number(q.marks),0)/originalAlgebra.length;
    expect(oldMean*100).toBeCloseTo(84.29,2);
    state.rows.exam_submission_metadata.push(state.rows.exam_submission_metadata[0], submission('withheld', false));
    const data = await load();
    const { loadDashboardScores } = await import('@/lib/dashboard-score-loader');
    const dashboard = await loadDashboardScores('owner','2026',new AbortController().signal,after);
    expect(dashboard.scores.attempts).toEqual(data.attempts);
    expect(data.attempts.map(a=>[a.id,a.earnedMarks,a.totalMarks])).toEqual([['m',12,23],['c',15,28],['g',62,80]]);
    expect(data.topicAnswers).toHaveLength(29);
    for (const attempt of data.attempts) {
      const rows = data.topicAnswers.filter(q=>q.parentId===attempt.id);
      expect(rows.every(q=>q.date===attempt.date)).toBe(true);
      expect(rows.reduce((sum,q)=>sum+q.score!,0)).toBe(attempt.earnedMarks);
      expect(rows.reduce((sum,q)=>sum+q.marks,0)).toBe(attempt.totalMarks);
    }
    const topics = selectSubjectProfileStats(data,{subjectId:'history:mathematics'},after).topics;
    expect(topics.filter(t=>t.topic==='Algebra').map(t=>t.examScore).sort()).toEqual([62.5,77.27]);
    expect(topics.find(t=>t.topic.startsWith('Ratio'))?.examScore).toBe(81.82);
    expect(data.wrongQuestions.find(q=>q.questionId==='m-3')?.date).toBe('2026-12-28T21:35:00Z');
  });

  it.each(['self','ai'])('uses only locked Geography alternatives, including unanswered Q4, for %s', async method => {
    const frozen = paper('geo','Geography',date,64,120,{A:[[36,24]], B:[[36,0],[36,32],[36,null]], C:[[48,0],[48,40]]},'geo',method);
    frozen.exam_choice_marking = { totalMarks:120,markCaps:{'geo-1':36,'geo-4':36,'geo-6':48} };
    const data = await load();
    expect(data.attempts[0]).toMatchObject({earnedMarks:64,totalMarks:120,markingMethod:method});
    expect(data.topicAnswers.map(q=>q.questionId)).toEqual(['geo-1','geo-4','geo-6']);
    expect(data.wrongQuestions.map(q=>q.score)).toEqual([24,0,40]);
  });

  it('counts two History essays, excludes abandoned work and refuses to guess a missing or stale route',async()=>{
    const frozen = paper('h','History',date,60,80,{Interpretations:[[30,20]],Essays:[[25,0],[25,15],[25,25]]});
    frozen.exam_choice_marking={totalMarks:80,markCaps:{'h-1':30,'h-3':25,'h-4':25}};
    expect((await load()).topicAnswers.map(q=>q.questionId)).toEqual(['h-1','h-3','h-4']);
    for (const snapshot of [null,{totalMarks:80,markCaps:{'h-4':35}}]) {
      frozen.exam_choice_marking=snapshot;
      const data=await load();
      expect(data.attempts).toHaveLength(1);
      expect(data.wrongQuestions).toEqual([]);
      expect(data.topicAnswers).toEqual([]);
    }
  });

  it('recovers missing tags from the frozen part and records blank compulsory questions without guessing an unmarked grade',async()=>{
    const frozen=paper('f','International',date,2.5,10,{unknown:[[5,2.5],[5,null]]},'fr');
    frozen.exams={parts:[{partId:'a',parentId:'1',questionNumber:'1',marks:5,topic:'Analyse'},{partId:'b',parentId:'2',questionNumber:'2',marks:5,topic:'Probabilités'}]};
    state.rows.exam_questions[0].topic_tag=null;
    const data=await load();
    expect(data.topicAnswers.map(q=>[q.topic,q.score])).toEqual([['Analyse',2.5],['Probabilités',0]]);
    expect(data.wrongQuestions).toHaveLength(2);
  });

  it('keeps identical topics separated across boards, tiers, levels and education systems, including legacy work', async () => {
    state.rows.subject_master_topics=[{user_id:'owner',subject_name:'Mathematics',topic:'Algebra',id:'master-algebra'}];
    for(const [id, qualification_level, exam_board, tier, educationSystem] of [
      ['g','GCSE','Edexcel','higher','GB'],['gf','GCSE','Edexcel','foundation','GB'],
      ['ga','GCSE','AQA','higher','GB'],['a','A-level','Edexcel',null,'GB'],
      ['bac','Baccalauréat','Ministère',null,'FR'],['other','Baccalauréat','Ministère',null,'OTHER'],
    ]) {
      const frozen = paper(id!,id!,date,1,2,{Algebra:[[2,1]]});
      frozen.exams={qualification_level,exam_board,tier,identity:{educationSystem}};
    }
    const data=await load();
    const topics=selectSubjectProfileStats(data,{subjectId:'history:mathematics'},after).topics;
    expect(new Set(topics.map(row=>row.topicKey)).size).toBe(6);
    expect(topics.every(row=>row.topicId==='master-algebra' && row.availableMarks===2)).toBe(true);
  });

  it('combines marks from a quiz and exam inside one profile once and leaves a second profile separate', async () => {
    paper('a','Paper',date,1.5,2,{Algebra:[[2,1.5]]},'first');
    paper('b','Other paper',date,2,2,{Algebra:[[2,2]]},'second');
    const set = {id:'set',set_name:'Quiz',subject_id:'Mathematics',profile_id:'first',educational_tier:'GCSE',exam_board:'Edexcel'};
    state.rows.practice_set_progress=[{id:'p',user_id:'owner',set_id:'set',completed_at:date,practice_question_sets:set}];
    state.rows.practice_questions=[{id:'pq',set_id:'set',marks:8,subtopic:'Algebra'}];
    const grade={id:'pa',set_id:'set',user_id:'owner',question_id:'pq',score:4,submitted_at:date};
    state.rows.practice_question_answers=[grade,grade,{...grade,score:0,submitted_at:'2026-09-20T00:00:00Z'}];
    const data=await load();
    expect(data.attempts).toHaveLength(3);
    const topics=selectSubjectProfileStats(data,{subjectId:'history:mathematics'},after).topics;
    expect(topics).toMatchObject([
      {profileId:'first',examScore:75,practiceScore:50,earnedMarks:5.5,availableMarks:10,unifiedScore:55},
      {profileId:'second',examScore:100,practiceScore:null,unifiedScore:100},
    ]);
  });

  it('does not silently select a missing essay at expiry or lower the submission denominator',async()=>{
    const frozen=paper('expired','History',date,30,80,{Extracts:[[30,30]],Essays:[[25,null],[25,null],[25,null]]});
    frozen.exam_choice_marking={totalMarks:80,markCaps:{'expired-1':30}};
    const data=await load();
    expect(data.attempts[0].score).toBe(37.5);
    expect(data.topicAnswers.map(q=>q.topic)).toEqual(['Extracts']);
    expect(data.wrongQuestions).toEqual([]);
  });

  it('keeps a paper-wide language adjustment in the submission and raw question marks in topics',async()=>{
    paper('lang','Mathematics',date,11,20,{Analyse:[[5,3],[5,3]],Probabilités:[[5,2],[5,2]]},'fr','self');
    // 10/20 raw becomes 9/18 + 2/2. No invented extra language question.
    const data=await load();
    expect(data.attempts[0]).toMatchObject({earnedMarks:11,totalMarks:20});
    expect(data.topicAnswers.map(q=>q.marks)).toEqual([5,5,5,5]);
  });

  it('keeps class results separate by student even on the same paper with different final routes',async()=>{
    const { loadTutorTopicRows, tutorTopicSummary } = await import('@/lib/tutor-topic-query');
    const frozen=paper('choice','History',date,7,10,{Essays:[[10,7],[10,0]]},'history');
    Object.assign(frozen,state.rows.exam_submission_metadata[0],{exam_choice_marking:{totalMarks:10,markCaps:{'choice-1':10}}});
    state.rows.exam_submissions.push({...frozen,id:'other',student_id:'other',total_score:4,
      exam_choice_marking:{totalMarks:10,markCaps:{'choice-2':10}}});
    state.rows.student_answers.push({...state.rows.student_answers[1],id:'other-grade',student_id:'other',score:4});
    const rows=await loadTutorTopicRows(['owner','other','owner']);
    expect(tutorTopicSummary(rows)).toMatchObject([{avgScore:55,totalAttempts:2,incorrectCount:2}]);
  });
});
