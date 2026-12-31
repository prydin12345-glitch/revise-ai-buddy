import { useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { useOptimisticFavourites } from './use-optimistic-favourites';
import { useWorkspaceSession } from './use-workspace-session';
import { toast } from './use-toast';
import { supabase } from '@/integrations/supabase/client';
import { cameFromFolder, paperFolderPath } from '@/lib/paper-folder-navigation';
import { refreshLibraryReads, type LibraryKind } from '@/lib/library-item-cache';

export function usePaperCover(kind: LibraryKind, item: { id: string; user_id?: string } | null, subject?: string) {
  const { ownerId, store } = useWorkspaceSession();
  const client = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const owned = !!ownerId && item?.user_id === ownerId;
  const [stars, setStars] = useState(new Set<string>());
  const trigger = useRef<HTMLButtonElement | null>(null);

  const favourite = useOptimisticFavourites(stars, setStars, async (id, selected) => {
    try {
      const {data: {user}, error} = await supabase.auth.getUser();
      if (error || !user || user.id !== ownerId) throw new Error('Please sign in again.');
      const request = kind === 'exam'
        ? selected
          ? supabase.from('favourite_exams').insert({ user_id: user.id, exam_id: id })
          : supabase.from('favourite_exams').delete().eq('user_id', user.id).eq('exam_id', id)
        : selected
          ? supabase.from('favourite_practice_sets').insert({ user_id: user.id, set_id: id })
          : supabase.from('favourite_practice_sets').delete().eq('user_id', user.id).eq('set_id', id);
      const result = await request;
      if (result.error) throw result.error;
    } catch (error) {
      toast({ title: 'Couldn’t save your star', description: 'Please try again.', variant: 'destructive' });
      throw error; // The shared hook rolls back the optimistic change.
    }
    const change = (ids: Set<string>) => {
      const next = new Set(ids);
      if (selected) next.add(id); else next.delete(id);
      return next;
    };
    if (kind === 'exam') store.set<string[]>('exams:favouriteExamIds', ids => [...change(new Set(ids))], []);
    else store.set<Set<string>>('quizzes:favourites', change, new Set());
    await refreshLibraryReads(store, client, kind);
  });

  return {
    owned, ownerId, setStars,
    starred: !!item && stars.has(item.id),
    starPending: !!item && favourite.pending.has(item.id),
    toggleStar: () => { if (item) void favourite.toggle(item.id); },
    back: () => {
      if (cameFromFolder(kind, subject, location.state)) navigate(-1);
      else navigate(paperFolderPath(kind, subject), { replace: true });
    },
    remember: (button: HTMLButtonElement) => { trigger.current = button; },
    restoreFocus: (event: Event) => {
      if (!trigger.current?.isConnected) return;
      event.preventDefault();
      trigger.current.focus({ preventScroll: true });
      trigger.current = null;
    },
    async edited(changes: { subject_id: string; created_at: string; title?: string; set_name?: string }) {
      if (!owned || !item) return;
      const keys = kind === 'exam' ? ['exams:exams', 'tutor-exams:exams'] : ['quizzes:practiceSets'];
      for (const key of keys) {
        store.set<{id: string}[]>(key, rows => rows.map(row => row.id === item.id ? { ...row, ...changes } : row), []);
      }
      await refreshLibraryReads(store, client, kind);
    },
  };
}
