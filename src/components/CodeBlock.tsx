import { splitProgrammingContent } from '@/lib/programming-content';

/** Leave source as literal, selectable text. Never interpret it as HTML or maths. */
export function CodeBlock({ text, language, inline }: { text: string; language?: string; inline?: boolean }) {
  const classes = 'not-prose my-3 block max-w-full overflow-x-auto whitespace-pre rounded-lg border border-border bg-muted/50 p-3 font-mono text-sm leading-6 text-foreground [tab-size:4]';
  // Options and insert paragraphs use phrasing content, where <pre> is invalid.
  if (inline) return <code dir="ltr" data-language={language} className={classes}>{text}</code>;
  return (
    <pre tabIndex={0} dir="ltr" className={classes}>
      <code data-language={language}>{text}</code>
    </pre>
  );
}

/** Insert text that was previously rendered as ordinary plain text. */
export function TextWithCode({ text }: { text: string }) {
  return <>{splitProgrammingContent(String(text ?? '')).map((part, index) => part.kind === 'code'
    ? <CodeBlock key={index} inline {...part} /> : part.text)}</>;
}
