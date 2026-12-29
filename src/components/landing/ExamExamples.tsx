/**
 * The animated exam examples on the home page. Each one plays the same acts:
 * the topic is typed, the paper is written, the answer appears and it is
 * marked. Then the next example slides in. Display only.
 */
import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { EXAM_EXAMPLES, type ExamExample } from './exam-examples';

type Act = 'topic' | 'creating' | 'question' | 'answer' | 'marked';
const ACTS: Act[] = ['topic', 'creating', 'question', 'answer', 'marked'];
const HOLD_MARKED_MS = 6500;

const Caret = () => <span className="home-caret" />;

function Quadratic({ drawn, marked, animate }: { drawn: boolean; marked: boolean; animate: boolean }) {
  return (
    <svg viewBox="0 0 300 200">
      <path className="home-graph-grid" d="M46 12V192M80 12V192M114 12V192M148 12V192M182 12V192M216 12V192M250 12V192M284 12V192M12 38H292M12 64H292M12 90H292M12 142H292M12 168H292" />
      <path className="home-graph-axis" d="M12 116H292M46 194V8" />
      <path className="home-graph-line" data-drawn={drawn} data-animate={animate} pathLength={1} d="M32.4 17.7Q148 318.3 263.6 17.7" />
      <g className="home-graph-marks" data-shown={marked}>
        <circle cx="80" cy="116" r="3.2" /><circle cx="216" cy="116" r="3.2" /><circle cx="148" cy="168" r="3.2" /><circle cx="46" cy="51" r="3.2" />
        <text x="86" y="110">1</text><text x="204" y="110">5</text><text x="54" y="50">5</text><text x="148" y="187" textAnchor="middle">(3, −4)</text>
      </g>
    </svg>
  );
}

/** Speeds up to 6 m/s at 3 s, holds to 5 s, stops at 8 s: 9 + 12 + 9 = 30 m. */
function Motion({ drawn, marked, animate }: { drawn: boolean; marked: boolean; animate: boolean }) {
  return (
    <svg viewBox="0 0 300 200">
      <path className="home-graph-grid" d="M36 40H284M36 80H284M36 120H284M66 24V160M96 24V160M126 24V160M156 24V160M186 24V160M216 24V160M246 24V160M276 24V160" />
      <path className="home-graph-axis" d="M36 160H288M36 160V22" />
      <polygon className="home-graph-area" data-shown={marked} points="36,160 126,40 186,40 276,160" />
      <path className="home-graph-line" data-drawn={drawn} data-animate={animate} pathLength={1} d="M36 160L126 40H186L276 160" />
      <g className="home-graph-scale">
        <text x="28" y="44" textAnchor="end">6</text><text x="28" y="84" textAnchor="end">4</text><text x="28" y="124" textAnchor="end">2</text><text x="28" y="164" textAnchor="end">0</text>
        <text x="126" y="176" textAnchor="middle">3</text><text x="186" y="176" textAnchor="middle">5</text><text x="276" y="176" textAnchor="middle">8</text>
        <text x="156" y="194" textAnchor="middle">Time (s)</text><text x="36" y="14">Velocity (m/s)</text>
      </g>
      <text className="home-graph-result" data-shown={marked} x="156" y="112" textAnchor="middle">30 m</text>
    </svg>
  );
}

/** One paper at a given moment. `typed` counts the characters shown so far. The
 * rest is laid out but invisible, so nothing moves while it types. */
function ExampleCard({ example, act, typed }: { example: ExamExample; act: Act; typed: number }) {
  const at = ACTS.indexOf(act);
  const marked = act === 'marked';
  const full = example.awarded === example.marks;
  const shown = act === 'question' ? typed : at > 2 ? example.question.length : 0;
  const answer = example.answer ?? '';
  const answered = act === 'answer' ? typed : marked ? answer.length : 0;
  const Graph = example.graph === 'quadratic' ? Quadratic : example.graph === 'motion' ? Motion : null;
  return (
    <div aria-hidden="true">
      <div className="home-card-bar">
        <b>{example.subject}</b>
        <span>{at < 2 ? '0:00' : example.times[at - 2]}</span>
        <span className="home-card-marks" data-result={marked ? (full ? 'full' : 'part') : undefined}>
          {marked ? `${example.awarded} out of ${example.marks}` : `${example.marks} mark${example.marks === 1 ? '' : 's'}`}
        </span>
      </div>
      <div className="home-card-body">
        <div className="home-card-topic"><span>Topic</span>{act === 'topic' ? example.topic.slice(0, typed) : example.topic}{act === 'topic' && <Caret />}</div>
        <div className="home-card-area">
          {act === 'creating' && <p className="home-card-status">Writing your paper…</p>}
          {at > 1 && (
            <div className="home-card-paper" data-graph={!!Graph}>
              <div>
                {example.extract && <p className="home-card-extract">{example.extract}</p>}
                <div className="home-card-question">
                  <b>{example.number}</b>
                  <span>{example.question.slice(0, shown)}{act === 'question' && <Caret />}<span className="home-unseen">{example.question.slice(shown)}</span></span>
                  <span>({example.marks})</span>
                </div>
                {example.options && (
                  <ol className="home-card-options">
                    {example.options.map((option, i) => (
                      <li key={option.text} data-correct={marked && !!option.correct}>
                        <b>{'ABCD'[i]}</b><span>{option.text}</span>{marked && option.correct && <em>Correct</em>}
                      </li>
                    ))}
                  </ol>
                )}
                {answer && (
                  <div className="home-card-answer">{answer.slice(0, answered)}{act === 'answer' && <Caret />}<span className="home-unseen">{answer.slice(answered)}</span></div>
                )}
              </div>
              {Graph && <div><Graph drawn={at > 2} marked={marked} animate={act === 'answer'} /></div>}
            </div>
          )}
          <div className="home-card-feedback" data-shown={marked} data-result={full ? 'full' : 'part'}>
            <b>{full ? (example.marks === 1 ? 'Correct' : 'Full marks') : `${example.marks - example.awarded} mark missed`}</b>
            <span>{example.feedback}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

const slide = {
  enter: (dir: number) => ({ opacity: 0, x: dir * 40 }),
  center: { opacity: 1, x: 0 },
  exit: (dir: number) => ({ opacity: 0, x: dir * -40 }),
};

export function ExamExamples() {
  const reduced = !!useReducedMotion();
  // Opens on a finished example, so the page never starts with an empty card.
  const [{ index, act, typed, turn, dir }, setStep] = useState({ index: 0, act: 'marked' as Act, typed: 0, turn: 0, dir: 1 });
  const [playing, setPlaying] = useState(true);
  const still = reduced || !playing;
  const count = EXAM_EXAMPLES.length;
  const example = EXAM_EXAMPLES[index];
  const previous = EXAM_EXAMPLES[(index - 1 + count) % count];
  const next = EXAM_EXAMPLES[(index + 1) % count];

  const goTo = useCallback((target: number, direction: number) => {
    setStep(step => ({ index: (target + count) % count, act: still ? 'marked' : 'topic', typed: 0, turn: step.turn + 1, dir: direction }));
  }, [count, still]);

  useEffect(() => {
    if (reduced) setStep(step => (step.act === 'marked' ? step : { ...step, act: 'marked', typed: 0 }));
  }, [reduced]);

  useEffect(() => {
    if (still) return;
    const type = (text: string, by: number, every: number, hold: number, then: Act) => typed < text.length
      ? { after: every, act, typed: Math.min(text.length, typed + by) }
      : { after: hold, act: then, typed: 0 };
    const step = act === 'topic' ? type(example.topic, 1, 55, 500, 'creating')
      : act === 'creating' ? { after: 1400, act: 'question' as Act, typed: 0 }
      : act === 'question' ? type(example.question, 2, 44, 500, 'answer')
      : act === 'answer' ? (example.answer ? type(example.answer, 2, 44, 700, 'marked') : { after: example.options ? 1300 : 2700, act: 'marked' as Act, typed: 0 })
      : null;
    const timer = setTimeout(() => {
      if (step) setStep(current => ({ ...current, act: step.act, typed: step.typed }));
      else goTo(index + 1, 1);
    }, step ? step.after : HOLD_MARKED_MS);
    return () => clearTimeout(timer);
  }, [act, typed, index, still, example, goTo]);

  const peek = (side: 'previous' | 'next', shown: ExamExample, by: number) => (
    <div className="home-peek" data-side={side}>
      <button type="button" aria-label={`Show the ${shown.subject} example`} onClick={() => goTo(index + by, by)}>
        <ExampleCard example={shown} act="marked" typed={0} />
      </button>
    </div>
  );

  return (
    <section className="home-examples" aria-label="Example questions">
      <div className="home-stage">
        {peek('previous', previous, -1)}
        <div className="home-card-slot">
          <AnimatePresence custom={dir} initial={false}>
            <motion.div
              key={turn}
              className="home-card"
              custom={dir}
              variants={slide}
              initial={reduced ? false : 'enter'}
              animate="center"
              exit={reduced ? undefined : 'exit'}
              transition={{ duration: reduced ? 0 : 0.45, ease: [0.32, 0.72, 0, 1] }}
              drag={reduced ? false : 'x'}
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={0.6}
              onDragEnd={(_, info) => {
                if (info.offset.x < -70) goTo(index + 1, 1);
                else if (info.offset.x > 70) goTo(index - 1, -1);
              }}
            >
              <ExampleCard example={example} act={act} typed={typed} />
            </motion.div>
          </AnimatePresence>
        </div>
        {peek('next', next, 1)}
      </div>
      <p className="sr-only">
        Example: {example.subject}, {example.topic}. {example.question} {example.awarded} out of {example.marks}. {example.feedback}
      </p>
      <div className="home-example-controls">
        {EXAM_EXAMPLES.map((item, i) => (
          <button key={item.subject} type="button" className="home-dot" aria-label={`Show the ${item.subject} example`}
            aria-current={i === index} onClick={() => goTo(i, i >= index ? 1 : -1)}><span /></button>
        ))}
        {!reduced && <button type="button" className="home-pause" onClick={() => setPlaying(!playing)}>{playing ? 'Pause' : 'Play'}</button>}
      </div>
    </section>
  );
}
