/** Example questions for the home page animation. Display only: nothing here is
 * saved, generated or marked. To add a subject, add an entry. */
export interface ExamExample {
  subject: string;
  topic: string;
  number: string;
  marks: number;
  awarded: number;
  /** Clock shown while the question is written, answered and marked. */
  times: [string, string, string];
  question: string;
  extract?: string;
  /** Typed answer. */
  answer?: string;
  options?: { text: string; correct?: boolean }[];
  graph?: 'quadratic' | 'motion';
  feedback: string;
}

export const EXAM_EXAMPLES: ExamExample[] = [
  {
    subject: 'Mathematics', topic: 'Sketching quadratics', number: '2', marks: 3, awarded: 3, times: ['0:21', '0:39', '0:47'],
    question: 'The curve C has equation y\u00a0=\u00a0x²\u00a0−\u00a06x\u00a0+\u00a05. Sketch C, showing the turning point and where C crosses the axes.',
    graph: 'quadratic',
    feedback: 'Turning point (3, −4) correct and every axis crossing labelled.',
  },
  {
    subject: 'English', topic: 'Reading closely', number: '5', marks: 4, awarded: 3, times: ['0:18', '1:52', '2:06'],
    extract: '“The house breathed in the dark. Every board had something to say, and said it slowly.”',
    question: 'How does the writer make the house feel alive?',
    answer: 'It “breathed”, as if it were a sleeping animal. The boards “say” things “slowly”, so the creaking sounds deliberate.',
    feedback: 'Two good quotations, both explained. Next, say how this makes the reader feel.',
  },
  {
    subject: 'Physics', topic: 'Motion graphs', number: '4', marks: 4, awarded: 4, times: ['0:24', '0:42', '0:53'],
    question: 'The graph shows a cyclist’s journey. Calculate the total distance travelled in the first 8 seconds.',
    graph: 'motion',
    feedback: 'Area under the graph = 9 + 12 + 9 = 30 m. All three sections correct.',
  },
  {
    subject: 'Chemistry', topic: 'Rates of reaction', number: '1', marks: 1, awarded: 1, times: ['0:14', '0:16', '0:19'],
    question: 'Which change would increase the rate of reaction between magnesium and dilute hydrochloric acid?',
    options: [{ text: 'Using a lower concentration of acid' }, { text: 'Using larger pieces of magnesium' }, { text: 'Increasing the temperature of the acid', correct: true }, { text: 'Removing some of the acid' }],
    feedback: 'Hotter particles collide more often and with more energy.',
  },
];
