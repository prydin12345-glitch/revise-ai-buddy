// Mark-cap gate: trims extra long-answer questions from free-form papers.
// It must never run when a saved layout (user blueprint or saved profile
// plan, any subject) exists, because those layouts are authoritative.
export interface MarkCapRow { question_number?: unknown; marks?: unknown }

export function savedLayoutActive(opts: {
  paperBlueprint?: unknown;
  plan?: { parts?: unknown[] } | null;
}): boolean {
  const bp = opts.paperBlueprint as { sections?: unknown[] } | null | undefined;
  if (Array.isArray(bp?.sections) && bp!.sections!.length > 0) return true;
  return Array.isArray(opts.plan?.parts) && opts.plan!.parts!.length > 0;
}

export function applyMarkCap<T extends MarkCapRow>(rows: T[]): { rows: T[]; droppedEssays: number; droppedExtended: number } {
  const marks = (q: T) => Number(q.marks) || 0;
  const essays = rows.filter(q => marks(q) >= 15).sort((a, b) => marks(b) - marks(a));
  let out = rows;
  let droppedEssays = 0;
  if (essays.length > 1) {
    const keep = essays[0];
    out = out.filter(q => marks(q) < 15 || q === keep);
    droppedEssays = essays.length - 1;
  }
  let seen = 0;
  const before = out.length;
  out = out.filter(q => {
    const m = marks(q);
    if (m < 9 || m >= 15) return true;
    return ++seen <= 3;
  });
  return { rows: out, droppedEssays, droppedExtended: before - out.length };
}
