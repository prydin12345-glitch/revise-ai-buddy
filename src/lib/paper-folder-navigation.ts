import type { Location } from 'react-router-dom';
import type { LibraryKind } from './library-item-cache';
import { statsSubjectKey } from './subject-profile-stats';

const shelf = (kind: LibraryKind) => kind === 'exam' ? '/my-exams' : '/quizzes';

export function paperFolderPath(kind: LibraryKind, subject?: string) {
  return shelf(kind) + (subject ? '?subject=' + encodeURIComponent(subject) : '');
}

// Only a card on an open shelf can vouch for the previous entry. Never navigate
// to a URL supplied by history state, including after a move to a new subject.
export function paperOrigin(kind: LibraryKind, location: Pick<Location, 'pathname' | 'search'>) {
  const subject = new URLSearchParams(location.search).get('subject');
  return location.pathname === shelf(kind) && subject
    ? { fromPaperFolder: paperFolderPath(kind, statsSubjectKey(subject)) } : null;
}

export function cameFromFolder(kind: LibraryKind, subject: string | undefined, state: unknown) {
  return !!subject && (state as { fromPaperFolder?: unknown } | null)?.fromPaperFolder ===
    paperFolderPath(kind, statsSubjectKey(subject));
}
