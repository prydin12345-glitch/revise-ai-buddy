import { markSchemeConsistencyIssues } from "./mark-scheme-consistency.ts";

type Issue = { kind: "scheme" | "question"; reason: string };

// Advisory only. Inspect the task and the private key, never the student's
// response. Unsupported algebra, uncertain labels and estimates are left to
// the normal marking call. Nothing in this file sets a score or edits a key.
function normalise(text: string) {
  return text.replace(/[ \t]+/g, " ").replace(/[−–]/g, "-").replace(/²|\^\{2\}/g, "^2")
    .replace(/\\(?:left|right)\b|\\[()[\],! ]|\$/g, "")
    .replace(/\\(?:Rightarrow|implies|to)\b|=>/g, "⇒")
    .replace(/\\(?:times|cdot)\b|×/g, "*")
    .replace(/(?:\\pi|(?<![a-z])pi)(?![a-z])/gi, "π")
    .replace(/(?:\\?sqrt|√)\s*(?:\{(\d+)\}|\((\d+)\)|(\d+))/gi, "√$1$2$3")
    .replace(/\\(?:mathrm|text)\{([A-Za-z]{1,4})\}/g, "$1")
    .replace(/\\[dt]?frac\s*\{([^{}]{1,80})\}\s*\{([^{}]{1,80})\}/g, "(($1)/($2))");
}

function badFactors(text: string): string | undefined {
  // A monic quadratic and the immediately asserted factorisation must
  // agree in both coefficients. Ignore separate equations and trial work.
  // x(x ± k) = c has the same coefficient check as x² ± kx − c = 0.
  const expanded = text.replace(/\b([a-z])\s*\*?\s*\(\s*\1\s*([+-])\s*(\d{1,6})\s*\)\s*=\s*(\d{1,8})\b(?!\.\d)/g,
    "$1^2 $2 $3$1 - $4 = 0");
  const quadratic = /(?<![\w.*])([a-z])\s*\^\s*2\s*([+-])\s*(\d{0,6})\s*\*?\s*\1\s*([+-])\s*(\d{1,8})\s*=\s*0\b(?!\.\d)/gi;
  for (const match of expanded.matchAll(quadratic)) {
    const before = expanded.slice(Math.max(0, match.index! - 20), match.index!);
    if (/(?:[+*/-]|\d) *$/.test(before) && !/\b[MAB]\d\s*$/i.test(before)) continue;
    const after = expanded.slice(match.index! + match[0].length, match.index! + match[0].length + 140);
    const pair = /\(([a-z])\s*([+-])\s*(\d{1,6})\)\s*\*?\s*\(\1\s*([+-])\s*(\d{1,6})\)\s*=\s*0\b(?!\.\d)/i.exec(after);
    if (!pair || pair[1] !== match[1]) continue;
    const link = after.slice(0, pair.index);
    if (/[=?!]|\b(?:not|wrong|incorrect|error|avoid|example|alternative|if|try|reject|another|instead)\b/i.test(link) ||
        (!/factor|thus|hence|therefore|so|gives|⇒|→|implies/i.test(link) && /\w/.test(link))) continue;
    const b = Number(match[2] + (match[3] || "1")), c = Number(match[4] + match[5]);
    const left = Number(pair[2] + pair[3]), right = Number(pair[4] + pair[5]);
    if (left + right === b && left * right === c) continue;
    const d = b * b - 4 * c;
    const noInteger = d < 0 || !Number.isInteger(Math.sqrt(d));
    return "The proposed factors expand to a different quadratic." +
      (noInteger ? " The discriminant of the preceding equation rules out integer roots." : "");
  }
}

// Exact arithmetic for short closed expressions in a single square root.
// Represent (a + b√r) / d, optionally multiplied by π. Decline unsupported
// terms, multiple radicands, mixed powers of π and incomplete parses.
type Exact = { a: bigint; b: bigint; d: bigint; pi: boolean; r: bigint };
function exact(raw: string): Exact | undefined {
  if (!raw || raw.length > 200 || /\d\s+\d/.test(raw)) return;
  const tokens = raw.match(/√\d+|\d+|\S/g) ?? [];
  if (tokens.length > 48 || tokens.some(t => t.length > 9)) return;
  const roots = [...new Set(tokens.filter(t => t.startsWith("√")))];
  if (roots.length > 1) return;
  const r = BigInt(roots[0]?.slice(1) ?? 0);
  if (roots.length && Number.isInteger(Math.sqrt(Number(r)))) return;
  let i = 0;
  const take = (token: string) => {
    if (tokens[i] !== token) return false;
    i++;
    return true;
  };
  // Limit intermediate numerators too. Nested reciprocal terms can grow
  // much faster than the input even under a fixed token limit.
  const withinBounds = (x: Exact) => [x.a, x.b, x.d].every(n => n.toString().length <= 100);
  function atom(): Exact | undefined {
    if (take("(")) {
      const value = sum();
      return take(")") ? value : undefined;
    }
    const t = tokens[i++];
    if (!t || !/^(?:\d+|√\d+|π)$/.test(t)) return;
    const pi = t === "π", root = t.startsWith("√");
    return { a: root ? 0n : pi ? 1n : BigInt(t), b: root ? 1n : 0n, d: 1n, pi, r };
  }
  function product(): Exact | undefined {
    let x = atom();
    while (x && i < tokens.length && !["+", "-", ")"].includes(tokens[i])) {
      const divide = take("/");
      if (!divide && !take("*") && !/^[π√(]/.test(tokens[i])) return;
      let y = atom();
      if (!y || (y.pi && (divide || x.pi))) return;
      if (divide) {
        const norm = y.a * y.a - r * y.b * y.b;
        if (norm === 0n) return;
        y = { ...y, a: y.a * y.d, b: -y.b * y.d, d: norm };
      }
      x = { a: x.a * y.a + x.b * y.b * r, b: x.a * y.b + x.b * y.a,
        d: x.d * y.d, pi: x.pi || y.pi, r };
      if (!withinBounds(x)) return;
    }
    return x;
  }
  function sum(): Exact | undefined {
    const negative = take("-");
    let x = product();
    if (x && negative) x = { ...x, a: -x.a, b: -x.b };
    while (x && ["+", "-"].includes(tokens[i])) {
      const sign = tokens[i++] === "+" ? 1n : -1n;
      const y = product();
      if (!y || x.pi !== y.pi) return;
      x = { a: x.a * y.d + sign * y.a * x.d, b: x.b * y.d + sign * y.b * x.d,
        d: x.d * y.d, pi: x.pi, r };
      if (!withinBounds(x)) return;
    }
    return x;
  }
  const value = sum();
  return i === tokens.length ? value : undefined;
}

function impossibleForm(question: string): boolean {
  // Only flag an explicit demand for integer coefficients when the given
  // expression itself proves it impossible. A task asking whether it is
  // possible, or a key alone claiming fractions, is insufficient.
  if (/[?]|\b(?:whether|if|possible|prove|decide|claim|cannot|impossible|not)\b/i.test(question)) return false;
  const form = /\b(?:write|express|simplify|rewrite)\s+([0-9π√+*/()\s-]{1,200}?)\s+(?:as|in (?:the )?form)\s+([a-z])\s*[+-]\s*([a-z])\s*\*?\s*√(\d{1,8})\s*,?\s*(?:where|with)\s+\2\s+and\s+\3\s+(?:are\s+)?integers?\b/i.exec(question);
  if (!form || form[2] === form[3]) return false;
  const value = exact(form[1]);
  return !!value && !value.pi && value.r === BigInt(form[4]) && (value.a % value.d !== 0n || value.b % value.d !== 0n);
}

function quantity(raw: string) {
  const unit = raw.match(/\s*(?:mm|cm|m|km)(?:\^[23])?\s*$/)?.[0] ?? "";
  const value = exact(raw.slice(0, raw.length - unit.length));
  return value && { ...value, unit: unit.trim() };
}

function conflictingFinal(text: string): boolean {
  if (/\b(?:approximate(?:ly)?|estimate|alternative|rounded|ecf|follow.through)\b|≈/i.test(text)) return false;
  const [first, ...rest] = text.trim().split(/[;\n]|\.(?=\s)|\b(?:working|mark scheme)\s*:/i);
  const head = quantity(first.replace(/^\s*(?:(?:final\s+)?answer|headline|result)\s*[:=]\s*/i, ""));
  if (!head || (!head.pi && !head.r)) return false;
  for (const line of rest.reverse()) {
    if (/\b(?:example|if|instead|not|reject|incorrect)\b/i.test(line)) continue;
    const final = /\b(?:total(?: (?:surface )?(?:area|volume))?|final(?: answer| result| simplified form)?|full marks for (?:correctly )?reaching)\s*(?::|=|is\b)?\s*(.+)$/i.exec(line);
    if (!final) continue;
    const worked = quantity(final[1].split(/\s+\(or\b/i)[0].replace(/\.\s*$/, ""));
    if (!worked || worked.unit !== head.unit || head.pi !== worked.pi || head.r && worked.r && head.r !== worked.r) return false;
    return head.a * worked.d !== worked.a * head.d || head.b * worked.d !== worked.b * head.d;
  }
  return false;
}

export function auditMarkingKey(questionText: string, scheme: unknown): Issue | undefined {
  if (questionText && questionText.length <= 12000 && impossibleForm(normalise(questionText))) {
    return { kind: "question", reason: "The given expression requires non-integer coefficients in the requested integer form." };
  }
  if (typeof scheme !== "string" || !scheme.trim() || scheme.length > 16000) return;
  const text = normalise(scheme);
  const reason = badFactors(text);
  if (reason) return { kind: "scheme", reason };
  if (conflictingFinal(text)) return { kind: "scheme", reason: "The headline answer and the worked exact result disagree." };
  // The existing named-quantity reader accepts literal numbers. Avoid
  // interpreting a leading operand of an expression as a stated result.
  const arithmetic = /[π√]|\d\s*(?:[+*/-]\s*\d|[a-z]+\s*[+*/-]\s*\d)/i.test(text.replace(/(\d)(?:\s*\*\s*10\^|e)\{?[+-]?\d+\}?/gi, "$1"));
  if (!arithmetic && markSchemeConsistencyIssues(scheme).length) {
    return { kind: "scheme", reason: "A stated numerical result conflicts with the working or accepted range." };
  }
}
