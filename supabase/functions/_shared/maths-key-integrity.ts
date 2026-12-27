import { proseOnly } from "./programming-content.ts";

// One evidence boundary for generation and advisory marking. Never inspect
// student answers or interpolate code. Unrecognised forms are inconclusive.
export type KeyIssue = { kind: "scheme" | "question"; reason: string };

function normalise(text: string) {
  return proseOnly(text).replace(/[ \t]+/g, " ").replace(/[−–]/g, "-").replace(/²|\^\{2\}/g, "^2")
    .replace(/\\(?:left|right)\b|\\[()[\],! ]|\$/g, "")
    .replace(/\\(?:Rightarrow|implies|to)\b|=>/g, "⇒")
    .replace(/\\(?:times|cdot)\b|×/g, "*")
    .replace(/(?:\\pi|(?<![a-z])pi)(?![a-z])/gi, "π")
    .replace(/\\(?:text|mathrm)\s*\{([^{}]{1,50})\}/g, "$1")
    .replace(/(?:\\?sqrt|√)\s*(?:\{(\d+)\}|\((\d+)\)|(\d+))/gi, "√$1$2$3")
    .replace(/\\([dt]?frac)\s*(\d)\s*\{/g, "\\$1{$2}{")
    .replace(/\\[dt]?frac\s*\{([^{}]{1,80})\}\s*\{([^{}]{1,80})\}/g, "(($1)/($2))");
}

// These monic equations have bounded integral coefficients, making the
// expansion and discriminant exact within the safe integer range.
function quadratics(text: string) {
  // Cross-multiply only a complete A/t × B/(t−k) = P/Q with a nonzero
  // integral product. A ruled-out root of this necessary equation also
  // rules out a solution of the original fractions.
  const source = text
    .replace(/\(\((\d{1,3})\)\/\(([a-z](?:\s*[+-]\s*\d{1,3})?|\d{1,3})\)\)/g, "$1/($2)")
    .replace(/\b([1-9]\d{0,2})\s*\/\s*(?:\(([a-z])\)|([a-z]))\s*\*\s*([1-9]\d{0,2})\s*\/\s*\(([a-z])\s*([+-])\s*(\d{1,3})\)\s*=\s*([1-9]\d{0,2})\s*\/\s*(?:\(([1-9]\d{0,2})\)|([1-9]\d{0,2}))(?=\s*(?:$|[;,]|\.(?!\d)|⇒))/g,
      (original, a, t1, t2, b, t, sign, k, numerator, d1, d2) => {
        const product = Number(a) * Number(b) * Number(d1 ?? d2) / Number(numerator);
        return (t1 ?? t2) === t && Number.isInteger(product) && product < 1e8
          ? `${t}(${t}${sign}${k})=${product}` : original;
      })
    .replace(/\b([a-z])\s*\*?\s*\(\s*\1\s*([+-])\s*(\d{1,6})\s*\)\s*=\s*(\d{1,8})\b(?!\.\d)/g,
    "$1^2 $2 $3$1 - $4 = 0");
  const pattern = /(?<![\w.*])([a-z])\s*\^\s*2\s*(?:([+-])\s*(\d{0,6})\s*\*?\s*\1\s*)?([+-])\s*(\d{1,8})\s*=\s*(0\b(?!\.\d)|(?=\())/g;
  return [...source.matchAll(pattern)].flatMap(match => {
    const before = source.slice(Math.max(0, match.index - 75), match.index);
    if (/(?:[+*/^-]|\d)[ \t]*$/.test(before) && !/\b[MAB]\d\s*$/.test(before)) return [];
    const after = source.slice(match.index + match[0].length, match.index + match[0].length + 160);
    if (match[6] && /^(?:\s*[+*/^−-]|\s*(?:\(|\\p?)?mod\b)/i.test(after)) return [];
    const b = match[2] ? Number(match[2] + (match[3] || "1")) : 0;
    const c = Number(match[4] + match[5]), discriminant = b * b - 4 * c;
    const noInteger = discriminant < 0 || !Number.isInteger(Math.sqrt(discriminant));
    return [{ before, after, variable: match[1], b, c, discriminant, noInteger, equation: !!match[6] }];
  });
}

const challenge = /\b(?:whether|if|possible|decide|claims?|claimed|incorrect|wrong|errors?|mistakes?|cannot|impossible|disprove|not|false|no|aucun|si|faux|falso|imposible)\b/i;

function badFactors(text: string): string | undefined {
  for (const { before, after, variable, b, c, noInteger, equation } of quadratics(text)) {
    const pair = /\(\s*([a-z])\s*([+-])\s*(\d{1,6})\s*\)\s*\*?\s*\(\s*\1\s*([+-])\s*(\d{1,6})\s*\)/.exec(after);
    if (!pair || pair[1] !== variable) continue;
    const link = after.slice(0, pair.index);
    const end = after.slice(pair.index + pair[0].length);
    if (challenge.test(before.split(/[.!?;\n]/).at(-1) ?? "") ||
        /[=?!≠]|\b(?:not|wrong|incorrect|error|avoid|example|alternative|if|try|reject|another|instead|incorrectly|mistakenly|or|cannot|never|fails?)\b/i.test(link) ||
        // Adjacent equations alone needn't represent a claimed equivalence.
        (equation ? !/(?:\bfactor|\b(?:thus|hence|therefore|so|gives|implies)\b|⇒|→)/i.test(link) : link.trim()) ||
        !/^\s*(?:=\s*0\b(?!\.\d)(?!\s*[+*/^-])|$|[,.;\n]|(?:giving|hence|so|thus)\b)/i.test(end) ||
        /^\s*(?:=\s*0\b)?\s*(?:is|was)\s+(?:incorrect|wrong|false)/i.test(end)) continue;
    const left = Number(pair[2] + pair[3]), right = Number(pair[4] + pair[5]);
    if (left + right === b && left * right === c) continue;
    return "The proposed factors expand to a different quadratic." +
      (noInteger ? " The discriminant of the preceding equation rules out integer roots." : "");
  }
}

// A request to find the specified value presupposes its existence. Open
// requests to solve over a domain, test a claim, or prove impossibility do not.
function impossibleRoot(question: string): boolean {
  const equations = quadratics(question).filter(q => q.equation);
  if (!equations.length || equations.some(q => q.variable !== equations[0].variable ||
      q.b !== equations[0].b || q.c !== equations[0].c)) return false;
  const { before, after, variable, discriminant, b, c, noInteger } = equations[0];
  const command = /\b(?:find|calculate|determine|give)\s+(?:(?:the\s+)?value of\s+)?(?:the\s+|an?\s+)?(?:(positive|negative)\s+)?(integer|real)(?:\s+(?:value of|solution(?:\s+of)?|number))?\s+([a-z])?\s*(?:such that|satisfying|that satisfies|for which|given that|to)?\s*[:,]?\s*$/i.exec(before)
    ?? /^\s*[,.;:]\s*(?:find|calculate|determine|give)\s+(?:the\s+|an?\s+)?(?:(positive|negative)\s+)?(integer|real)\s+(?:value of\s+)?([a-z])\s*\.?\s*$/i.exec(after);
  if (!command || command[3] && command[3] !== variable) return false;
  const sign = command[1]?.toLowerCase();
  if (discriminant < 0 || (command[2].toLowerCase() === "integer" && noInteger)) return true;
  // Real roots have sum -b and product c. If c is negative they have opposite signs.
  return c >= 0 && (sign === "positive" && b >= 0 || sign === "negative" && b <= 0);
}

// Exact arithmetic for short closed expressions in a single square root.
// Represent (a + b√r) / d, optionally multiplied by π. Decline unsupported
// terms, multiple radicands, mixed powers of π and incomplete parses.
type Exact = { a: bigint; b: bigint; d: bigint; pi: boolean; r: bigint };
function exact(raw: string): Exact | undefined {
  // A slash followed by an ungrouped implicit product (e.g. 1/2√3)
  // has two plausible readings. Do not select one for a blocking check.
  if (!raw || raw.length > 200 || /\d\s+\d|\/\s*\d+\s*[π√(]/.test(raw)) return;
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
  // Derive the coefficients from the given expression, never from a key
  // that might itself be wrong. Require the same non-square radicand.
  const form = /\b(?:write|express|simplify|rewrite|(?:show|prove|verify)\s+that|montrer\s+que|démontrer\s+que|demostrar\s+que)\s+([0-9π√+*/()\s-]{1,200}?)\s*(?:=|\bas\b|\bin (?:the )?form\b|\bcan be (?:written|expressed) (?:as|in (?:the )?form)\b)\s*([a-z])\s*[+-]\s*([a-z])\s*\*?\s*√(\d{1,8})\s*,?\s*(?:where|with|où|donde)\s+\2\s+(?:and|et|y)\s+\3\s+(?:(?:are\s+)?integers?|sont (?:des )?entiers|son (?:números )?enteros)\b/i.exec(question);
  if (!form || form[2] === form[3]) return false;
  const value = exact(form[1]);
  return !!value && !value.pi && value.r === BigInt(form[4]) && (value.a % value.d !== 0n || value.b % value.d !== 0n);
}

export function calculationIssue(task: string, scheme: unknown): KeyIssue | undefined {
  const question = task && task.length <= 12000 ? normalise(task) : "";
  const key = typeof scheme === "string" && scheme.length <= 16000 ? normalise(scheme) : "";
  if (question && !challenge.test(question) && !/\?|\b(?:or|either|unless|alternatively|modulo)\b|\s(?:ou|o)\s/i.test(question)) {
    if (impossibleForm(question))
      return { kind: "question", reason: "The given expression requires non-integer coefficients in the requested integer form." };
    if (impossibleRoot(question))
      return { kind: "question", reason: "The specified quadratic has no root in the required domain. Check the givens and the required solution together." };
    if (/\b(?:show|prove|verify)\s+that\b/i.test(question)) {
      const reason = badFactors(question);
      if (reason) return { kind: "question", reason };
    }
    // A standalone factorisation as the key may omit the step it
    // purports to replace. Link it only to an explicit single task.
    const direct = /^(solve|factorise|factorize|factor|résoudre|factoriser)\s+(?:the (?:equation|quadratic|expression)\s*:?\s*)?([a-z0-9\s^=+*/()-]{1,125})\.?$/i.exec(question.trim());
    if (direct && /^\s*(?:answer\s*[:=]\s*)?\(/i.test(key)) {
      const expression = direct[2].trim();
      const reason = /^factor/i.test(direct[1]) && !expression.includes("=")
        ? badFactors(expression + " = " + key.trim())
        : badFactors(expression + " ⇒ " + key.trim());
      if (reason) return { kind: "scheme", reason };
    }
  }
  const reason = key && badFactors(key);
  if (reason) return { kind: "scheme", reason };
}

function quantity(raw: string) {
  const unit = raw.match(/\s*(?:mm|cm|m|km)(?:\^[23])?\s*$/)?.[0] ?? "";
  const value = exact(raw.slice(0, raw.length - unit.length));
  return value && { ...value, unit: unit.trim() };
}

export function conflictingFinal(scheme: string): boolean {
  if (!scheme || scheme.length > 16000) return false;
  const text = normalise(scheme);
  if (/\b(?:approx(?:imate(?:ly)?)?|estimates?|alternative|round(?:ed|ing)?|nearest|significant figures?|decimal places?|[sd]\.?[fp]|ecf|follow.through)\b|≈/i.test(text)) return false;
  const [first, ...rest] = text.trim().split(/[;\n]|\.(?=\s)|\b(?:working|mark scheme)\s*:/i);
  const head = quantity(first.replace(/^\s*(?:(?:final\s+)?answer|headline|result)\s*[:=]\s*/i, ""));
  if (!head) return false;
  for (const line of rest.reverse()) {
    if (/\b(?:example|if|instead|not|reject|incorrect|M\d+)\b/i.test(line)) continue;
    const final = /\b(?:total(?: (?:surface )?(?:area|volume))?|final(?: answer| result| simplified form)?|full marks for (?:correctly )?reaching)\s*(?::|=|is\b)?\s*(.+)$/i.exec(line);
    if (!final) continue;
    // A bare total can refer to an intermediate quantity. Require a named
    // final result for plain numbers (including fractions) unless both
    // expressions exhibit the same distinctive symbolic form.
    if (!head.pi && !head.r && !/\b(?:final|full marks)\b/i.test(final[0])) continue;
    const worked = quantity(final[1].split(/\s+\(or\b/i)[0].replace(/\.\s*$/, ""));
    if (!worked || worked.unit !== head.unit || head.pi !== worked.pi || head.r && worked.r && head.r !== worked.r) return false;
    return head.a * worked.d !== worked.a * head.d || head.b * worked.d !== worked.b * head.d;
  }
  return false;
}
