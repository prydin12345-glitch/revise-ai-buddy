/**
 * Code is literal, untrusted text. Separate it before doing any typography,
 * maths, table, or blank-field processing. Keep the original slices for
 * storage so reading and saving a question never rewrites its program.
 */
type Segment = { kind: "text" | "code"; text: string; language?: string };
type Block = { start: number; end: number; text: string; language?: string };

const fence = /^[ \t]*(`{3,}|~{3,})[ \t]*([\w.+#-]*)[ \t]*$/;
// Legacy plain text. Prefer missing a snippet to interpreting a derivation,
// indented paragraph, or bullet list as code. Require multiple lines plus a
// block header or executable statements, not indentation or '=' on its own.
const blockStart = /^(?:(?:async\s+)?(?:def|fn|func|function|class|procedure|subroutine)\s+[\w$]+(?:\s*\(.*\))?\s*[:{]|for\s+\w+\s+in\s+.+:|(?:if|while)\s+(?:\w+|.+[<>=!].+):|[\w$ .:*<>]+\([^)]*\)\s*\{|(?:const|let|var)\s+\w+\s*=.*\{)\s*(?:#.*|\/\/.*)?$/i;
const statement = /^(?:(?:import|from|return|yield|const|let|var|print|output|input|end(?:if|for|while|function)?|else|elif|except)\b|(?:[\w$.]+\s*\(|[\w$.]+\s*(?:=|<-|:=|←))|[{}]|#|\/\/)/;
const signal = /^(?:import |from \S+ import |(?:const|let|var) \w+\s*=|(?:print|console\.log|printf|println|input)\(|[\w.]+\(.*\);|(?:OUTPUT|INPUT)\s+)/;

export function programmingBlocks(text: string): Block[] {
  if (!text.includes("\n")) return [];
  const lines = text.split("\n");
  const starts: number[] = [];
  let pos = 0;
  for (const line of lines) {
    starts.push(pos);
    pos += line.length + 1;
  }
  const line = (i: number) => lines[i].replace(/\r$/, "");
  const end = (i: number) => starts[i] + line(i).length;
  const found: Block[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    const opener = line(i).match(fence);
    if (opener) {
      let j = i + 1;
      while (j < lines.length) {
        const close = line(j).trim();
        if (close.startsWith(opener[1]) && [...close].every(c => c === opener[1][0])) break;
        j++;
      }
      if (j === lines.length) break;
      if (!/^(?:math|latex|tex|katex)$/i.test(opener[2])) {
        found.push({ start: starts[i], end: end(j), language: opener[2] || undefined,
          text: text.slice(starts[i + 1], j === i + 1 ? starts[j] : end(j - 1)) });
      }
      i = j;
      continue;
    }
    const first = line(i).trim();
    if (!blockStart.test(first) && !signal.test(first) && !statement.test(first)) continue;
    let last = i;
    let executable = signal.test(first) || blockStart.test(first);
    for (let j = i + 1; j < lines.length; j++) {
      const current = line(j);
      if (!current.trim()) continue;
      if (fence.test(current)) break;
      const body = current.trim();
      if (!statement.test(body) && !blockStart.test(body) && !/^[ \t]/.test(current)) break;
      executable ||= signal.test(body) || blockStart.test(body);
      last = j;
    }
    if (last > i && executable) {
      found.push({ start: starts[i], end: end(last), text: text.slice(starts[i], end(last)) });
    }
    i = last;
  }
  return found;
}

export function splitProgrammingContent(text: string): Segment[] {
  const segments: Segment[] = [];
  let pos = 0;
  for (const block of programmingBlocks(text)) {
    if (block.start > pos) segments.push({ kind: "text", text: text.slice(pos, block.start) });
    segments.push({ kind: "code", text: block.text, language: block.language });
    pos = block.end;
  }
  if (pos < text.length || !segments.length) segments.push({ kind: "text", text: text.slice(pos) });
  return segments;
}

export function proseOnly(text: string): string {
  return splitProgrammingContent(text).map(s => s.kind === "code" ? "\n" : s.text).join("");
}

export function protectProgrammingContent(text: string, transform: (plain: string) => string): string {
  const ranges = programmingBlocks(text);
  if (!ranges.length) return transform(text);
  let result = "", pos = 0;
  // A normalizer may trim its input. Keep whitespace next to the code
  // verbatim, including the newline separating adjacent fenced blocks.
  const plain = (to: number) => {
    const raw = text.slice(pos, to);
    if (!raw.trim()) return raw;
    const start = pos ? raw.length - raw.trimStart().length : 0;
    const stop = to === text.length ? raw.length : raw.trimEnd().length;
    return raw.slice(0, start) + transform(raw.slice(start, stop)) + raw.slice(stop);
  };
  for (const block of ranges) {
    result += plain(block.start) + text.slice(block.start, block.end);
    pos = block.end;
  }
  return result + plain(text.length);
}

// Do not guess missing whitespace. Request a complete replacement only for
// clear damage, allowing valid one-line functions and deliberate debugging.
export function damagedProgram(text: string): boolean {
  if (!text || /\b(?:debug|syntax error|indentation error|corriger|déboguer|erreur de syntaxe|depurar|error de sintaxis)\b/i.test(proseOnly(text))) return false;
  const lines = text.split(/\r?\n/);
  let delimiter = "";
  for (const [i, line] of lines.entries()) {
    const marker = line.match(fence);
    if (marker) {
      if (!delimiter) delimiter = marker[1];
      else if (!marker[2] && marker[1].startsWith(delimiter)) delimiter = "";
      continue;
    }
    // A block header followed by an assignment AND a second statement
    // without a line/statement separator is not a valid single-line suite.
    if (/\b(?:def|for|while|if)\s+[^:]+:\s*\w+\s*=[^;#"'\n]+\s+(?:return\b|(?:for|while|if)\b[^:]*:|\w+\s*=(?!=))/.test(line) &&
        /\bdef\s+\w+\s*\(/.test(text)) return true;
    if (/^def\s+\w+\s*\([^)]*\)\s*:\s*$/.test(line) &&
        /^(?:return |for |while |if |\w+\s*=(?!=))/.test(lines[i+1] ?? "")) return true;
  }
  return !!delimiter;
}
