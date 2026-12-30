import { ChevronLeft } from 'lucide-react';
import { useId, useMemo, type CSSProperties, type ReactNode, type Ref } from 'react';
import { SubjectPicture, SubjectTint } from '@/components/dashboard/home/SubjectPicture';
import { useDarkMode } from '@/hooks/use-dark-mode';
import type { LibraryPaper, PaperFolder } from '@/lib/paper-library-model';
import { subjectLook } from '@/lib/subject-look';
import { cn } from '@/lib/utils';

function useFolderLook(colour: string) {
  const dark = useDarkMode();
  const tint = `folder-tint-${useId().replace(/[^a-z0-9]/gi, '')}`;
  return useMemo(() => {
    const look = subjectLook(colour, dark);
    return { look, tint, style: { '--glow': look.glow, '--base': look.base, '--back': look.folder.back, '--edge-line': look.folder.edge, '--deep': look.folder.deep, '--lift': look.folder.lift, '--shine': look.folder.shine } as CSSProperties };
  }, [colour, dark, tint]);
}

/** A closed folder with up to three papers showing. They fan out on hover and lift out when it opens. */
export function ClosedFolder({ folder, note, opening, onOpen }: { folder: PaperFolder; note: string; opening: boolean; onOpen: () => void }) {
  const { look, tint, style } = useFolderLook(folder.colour);
  const top = folder.papers.slice(0, 3);
  return (
    <button type="button" className={cn('pl-folder', opening && 'is-opening')} style={style} data-folder={folder.key} aria-label={`${folder.name}, ${note}`} onClick={onOpen}>
      <SubjectTint id={tint} look={look} />
      <span className="pl-folder-back" />
      {top.map((paper: LibraryPaper, index) => <span key={paper.id} className="pl-peek" data-place={index}>{index === 0 && paper.title}</span>).reverse()}
      <span className="pl-folder-front">
        <SubjectPicture name={folder.name} saved={folder.art} tint={tint} size="small" />
        <span><strong>{folder.name}</strong><small>{note}</small></span>
      </span>
    </button>
  );
}

/** An open folder with nothing in it. */
export function EmptyFolder({ folder, title, reason, action }: { folder?: PaperFolder; title: string; reason: string; action?: ReactNode }) {
  const { look, tint, style } = useFolderLook(folder?.colour ?? '#2471D5');
  return (
    <div className="pl-nothing">
      <span className="pl-folder is-bare" aria-hidden="true" style={style}>
        <SubjectTint id={tint} look={look} />
        <span className="pl-folder-back" /><span className="pl-slot" />
        <span className="pl-folder-front">{folder && <SubjectPicture name={folder.name} saved={folder.art} tint={tint} size="small" />}</span>
      </span>
      <h3>{title}</h3>
      <p>{reason}</p>
      {action}
    </div>
  );
}

/** An open folder. It always reaches the bottom of the screen, however few papers it holds. */
export function OpenFolder({ folder, summary, onClose, closeRef, empty, children }: {
  folder: PaperFolder; summary: string; onClose: () => void; closeRef: Ref<HTMLButtonElement>; empty: ReactNode; children: ReactNode;
}) {
  const { look, tint, style } = useFolderLook(folder.colour);
  const filled = folder.papers.length > 0;
  return (
    <section className="pl-open" style={style} aria-label={folder.name}>
      <SubjectTint id={tint} look={look} />
      <button ref={closeRef} type="button" className="pl-tab-back" onClick={onClose}><ChevronLeft aria-hidden="true" /><span>All folders</span></button>
      {filled && <SubjectPicture name={folder.name} saved={folder.art} tint={tint} size="large" className="pl-open-art" />}
      <header><h2>{folder.name}</h2><p role="status">{summary}</p></header>
      {filled ? <div className="pl-papers">{children}</div> : empty}
    </section>
  );
}
