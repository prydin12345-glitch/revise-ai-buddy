import { ChevronLeft, Download, PencilLine, Star, Trash2 } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { SubjectPicture, SubjectTint } from '@/components/dashboard/home/SubjectPicture';
import { ScoreRing } from '@/components/shared/ScoreRing';
import { useDarkMode } from '@/hooks/use-dark-mode';
import { liftedPaper } from '@/lib/paper-lift';
import type { PaperPageWords } from '@/lib/paper-page-model';
import { subjectLook } from '@/lib/subject-look';
import '@/styles/paper-page.css';

export interface PaperPageProps {
  /** Null while it loads. */ paper: {
    title: string;
    subject: string; colour: string; art: string | null;
    /** Such as "A-Level" and "AQA style". */ level: string[];
    /** The exact paper it follows, when there is one. */ paperLabel?: string | null;
    topics: string[];
    words: PaperPageWords;
    owned: boolean;
    starred: boolean;
    starPending?: boolean;
  } | null;
  /** The page's own name for its library, until the subject is known. */ backLabel: string;
  onBack: () => void; onStart: () => void; onStar: () => void; onPdf: (button: HTMLButtonElement) => void; onEdit: (button: HTMLButtonElement) => void; onDelete: () => void;
}

const MOST_TOPICS = 6;
const stillness = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** One exam or quiz, out of its folder and ready to start. The pages own the data and every action. */
export function PaperPage({ paper, backLabel, onBack, onStart, onStar, onPdf, onEdit, onDelete }: PaperPageProps) {
  const dark = useDarkMode();
  const tint = `paper-tint-${useId().replace(/[^a-z0-9]/gi, '')}`;
  const [lift] = useState(liftedPaper);
  const [moving] = useState(() => !!lift && !stillness());
  const sheet = useRef<HTMLElement>(null);
  const known = paper ?? lift;
  const colour = known?.colour;
  const look = useMemo(() => subjectLook(colour ?? '#2471D5', dark), [colour, dark]);
  // Paper stays pale in both themes, so its ink is always the light theme's.
  const paperInk = useMemo(() => subjectLook(colour ?? '#2471D5', false).ink, [colour]);

  useLayoutEffect(() => {
    const page = sheet.current;
    if (!moving || !lift || !page?.animate) return;
    const to = page.getBoundingClientRect();
    if (!to.width) return;
    page.animate([
      { transform: `translate(${lift.left - to.left}px, ${lift.top - to.top}px) scale(${lift.width / to.width})`, opacity: 0.75 },
      { transform: 'none', opacity: 1 },
    ], { duration: 460, easing: 'cubic-bezier(.2, .85, .25, 1)' });
  }, [lift, moving]);

  const words = paper?.words;
  const topics = paper?.topics.filter(Boolean) ?? [];
  const longest = Math.max(0, ...(known?.title ?? '').split(/[\s-]+/).map(word => word.length));
  const style = { '--glow': look.glow, '--base': look.base, '--deep': look.folder.deep, '--edge-line': look.folder.edge, '--subject-ink': look.ink, '--paper-ink': paperInk } as CSSProperties;

  return (
    <section className="paper-page" style={style} data-plain={!known || undefined} data-moving={moving || undefined} aria-busy={!paper || undefined} aria-label={known?.title}>
      <SubjectTint id={tint} look={look} />
      {known && <SubjectPicture name={known.subject} saved={paper?.art ?? null} tint={tint} size="large" className="pp-scene" />}
      <div className="pp-in">
        {moving && <span className="pp-folder" aria-hidden="true" />}
        <button type="button" className="pp-back" onClick={onBack} aria-label={`Back to ${known?.subject ?? backLabel}`}><ChevronLeft aria-hidden="true" /><span>{known?.subject ?? backLabel}</span></button>
        <div className="pp-lay">
          <article ref={sheet} className="pp-sheet" data-scored={words?.score ? true : undefined}>
            <p className="pp-kicker"><b>{known?.subject}</b>{!!paper?.level.length && <span>{paper.level.join(', ')}</span>}</p>
            {known ? <h1 data-long={longest > 13 || known.title.length > 46 || undefined}>{known.title}</h1> : <span className="pp-bone is-title" />}
            {paper?.paperLabel && <p className="pp-label">{paper.paperLabel}</p>}
            {!words ? <LoadingPaper /> : <>
              {words.facts.length > 0 && <dl className="pp-facts">{words.facts.map(fact => <div key={fact.label}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>}
              {topics.length > 0 && <><h2>Topics</h2>
                <ul>{topics.slice(0, MOST_TOPICS).map((topic, index) => <li key={`${topic}-${index}`}>{topic}</li>)}{topics.length > MOST_TOPICS && <li>{topics.length - MOST_TOPICS} more</li>}</ul></>}
              {words.rules.length > 0 && <><h2>{words.rulesTitle}</h2>
                <ul>{words.rules.map(rule => <li key={`${rule.title}-${rule.text}`}>{rule.title && <><b>{rule.title}</b>: </>}{rule.text}</li>)}</ul></>}
              {words.score && <ScoreRing percent={words.score.percent} className="pp-ring" />}
            </>}
          </article>

          {paper && words && <div className="pp-aside">
            <div className="pp-state" role="status">
              {words.blocks && <span className="pp-blocks" aria-hidden="true">{words.blocks.map((on, index) => <i key={index} data-on={on || undefined} />)}</span>}
              <strong>{words.headline}</strong>
              {words.note && <span>{words.note}</span>}
            </div>
            {words.action && <div className="pp-dock"><button type="button" className="pp-go" onClick={onStart}>{words.action}</button></div>}
            <div className="pp-acts" role="group" aria-label="More for this paper">
              <button type="button" disabled={paper.starPending} aria-pressed={paper.starred} aria-label="Star" onClick={onStar}><Star aria-hidden="true" /><span>{paper.starred ? 'Starred' : 'Star'}</span></button>
              <button type="button" onClick={event => onPdf(event.currentTarget)}><Download aria-hidden="true" /><span>PDF</span></button>
              {paper.owned && <button type="button" onClick={event => onEdit(event.currentTarget)}><PencilLine aria-hidden="true" /><span>Edit</span></button>}
              {paper.owned && <button type="button" onClick={onDelete}><Trash2 aria-hidden="true" /><span>Delete</span></button>}
            </div>
          </div>}
        </div>
      </div>
    </section>
  );
}

function LoadingPaper() {
  return (
    <div role="status" className="pp-loading">
      <span className="pp-bone is-facts" /><span className="pp-bone" /><span className="pp-bone is-short" /><span className="pp-bone" />
      <span className="sr-only">Opening your paper…</span>
    </div>
  );
}
