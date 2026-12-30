/** Remembers the paper a student just picked up in the library, so its own page can grow from the same place. */
export interface PaperLift { left: number; top: number; width: number; title: string; subject: string; colour: string }

let lifted: (PaperLift & { at: number }) | null = null;

export function liftPaper(paper: HTMLElement, details: Pick<PaperLift, 'title' | 'subject' | 'colour'>) {
  const { left, top, width } = paper.getBoundingClientRect();
  lifted = { ...details, left, top, width, at: Date.now() };
}

/** Only a paper picked up a moment ago counts, so direct links, refreshes and the back button open normally. */
export const liftedPaper = (): PaperLift | null => lifted && Date.now() - lifted.at < 2500 ? lifted : null;
