import katex from 'katex';
import 'katex/dist/katex.min.css';
import { readRuns, splitAnswer } from '../../../supabase/functions/_shared/math-response';

export function AnswerView({ value }: { value: string }) {
  return (
    <div className='whitespace-pre-wrap break-words min-w-0'>
      {readRuns(value).map(({ kind, value: s }, i) => {
        if (kind === 'text') return s;
        const latex = s.replace(/\\placeholder(?:\[[^\]]*\])?\{[^{}]*\}/g, '\\square ') || '\\square';
        const html = katex.renderToString(latex, {
          throwOnError: false,
          trust: false,
          maxExpand: 200,
          maxSize: 10,
        });
        return (
          <span
            key={i}
            className='inline-block align-middle max-w-full overflow-x-auto py-1 px-0.5'
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      })}
    </div>
  );
}
export function DownloadAnswer({ value }: { value: string }) {
  function download() {
    const url = URL.createObjectURL(new Blob([value], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'examly-answer.txt';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <button
      type='button'
      onClick={download}
      className='text-xs font-medium text-primary underline underline-offset-4 print:hidden'
    >
      Download answer with LaTeX
    </button>
  );
}

export function SavedAnswer({ value, download = false }: { value: string; download?: boolean }) {
  const pair = splitAnswer(value);
  return (
    <>
      {pair
        ? (
          <div className='space-y-2'>
            <div>
              <strong>Working</strong>
              <AnswerView value={pair.working || '—'} />
            </div>
            <div>
              <strong>Final answer</strong>
              <AnswerView value={pair.answer || '—'} />
            </div>
          </div>
        )
        : <AnswerView value={value} />}
      {download && <DownloadAnswer value={value} />}
    </>
  );
}
