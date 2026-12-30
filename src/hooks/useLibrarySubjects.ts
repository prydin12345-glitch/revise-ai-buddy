import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useUserSubjects } from './useUserSubjects';
import { useWorkspaceQueryScope } from './use-workspace-query-client';
import { homeOrder } from './useHomeOrder';

/** Use the saved order without fetching a second copy of dashboard activity. */
export function useLibrarySubjects() {
  const { subjects } = useUserSubjects();
  const { client, ownerId, ready } = useWorkspaceQueryScope();
  const preference = useQuery({
    queryKey: ['library-order', ownerId],
    enabled: ready && !!ownerId,
    retry: false,
    queryFn: async () => {
      if (!ownerId) return null;
      const { data, error } = await supabase.from('user_preferences')
        .select('home_subject_order').eq('user_id', ownerId).maybeSingle();
      if (error) throw error;
      return data?.home_subject_order ?? null;
    },
  }, client);

  return useMemo(() => {
    const { keys, sort } = homeOrder(ownerId, preference.data);
    const position = new Map(keys.map((id, i) => [id, i]));
    return [...subjects].sort((a, b) => sort === 'az'
      ? a.subject_name.localeCompare(b.subject_name)
      : (position.get(a.id) ?? keys.length) - (position.get(b.id) ?? keys.length));
  }, [ownerId, preference.data, subjects]);
}
