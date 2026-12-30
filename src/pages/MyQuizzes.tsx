import { quizLibraryQuery } from "@/lib/library-navigation-data";
import { workspaceQueryClient } from "@/lib/workspace-query-client";
import { PaperLibrary } from "@/components/library/PaperLibrary";
import { inLibraryTab, libraryScores, paperStage, type LibraryPaper, type LibraryTab } from "@/lib/paper-library-model";
import { useSubjectProfileStats } from "@/hooks/useSubjectProfileStats";
import { LibraryDeleteDialog } from "@/components/shared/LibraryDeleteDialog";
import { useLibraryItemActions } from "@/hooks/use-library-item-actions";
import { LIBRARY_REVISION } from "@/lib/library-item-cache";
import { useState, useEffect, useMemo, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";
import { ArrowUpDown, ListFilter } from "lucide-react";
import { PracticeSetCard } from "@/components/practice/PracticeSetCard";
import { useUserSubjects } from "@/hooks/useUserSubjects";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EXAM_BOARD_OPTIONS } from "@/lib/board-scrubber";
import { useRetainedState, useWorkspaceSession } from "@/hooks/use-workspace-session";
import { RefreshableList } from "@/components/shared/RefreshableList";
import { LoadError } from "@/components/shared/ListFeedback";
import { useOptimisticFavourites } from "@/hooks/use-optimistic-favourites";

interface PracticeSet {
  id: string;
  set_name: string;
  subject_id: string;
  subtopics: string[];
  difficulty_mode: string;
  difficulty_level: string;
  question_count: number;
  created_at: string;
  educational_tier?: string;
  exam_board?: string;
  status: string;
  user_id?: string;
}

interface PracticeSetProgress {
  questions_attempted: number;
  last_accessed_at: string;
  completed_at?: string;
  time_spent_seconds: number;
}

type SortType = 'date_created' | 'last_accessed' | 'progress' | 'name';

const SORT_OPTIONS: { value: SortType; label: string }[] = [
  { value: 'date_created', label: 'Date Created' },
  { value: 'last_accessed', label: 'Last Accessed' },
  { value: 'progress', label: 'Progress' },
  { value: 'name', label: 'Name (A–Z)' },
];

const MyQuizzes = () => {
  const navigate = useNavigate();
  const { subjects } = useUserSubjects();
  const { data: stats } = useSubjectProfileStats();
  const [practiceSets, setPracticeSets] = useRetainedState<PracticeSet[]>("quizzes:practiceSets", []);
  const { ownerId, ready, store } = useWorkspaceSession();
  const [libraryRevision] = useRetainedState(LIBRARY_REVISION, 0);
  const itemActions = useLibraryItemActions("quiz");
  const [loaded, setLoaded] = useRetainedState("quizzes:loaded", false);
  const [loading, setLoading] = useState(!loaded);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadRequest = useRef<Promise<void> | null>(null);
  const loadedRevision = useRef<number | null>(null);
  const listActions = useRef<{ load: () => Promise<void>; favourites: () => Promise<void>; recover: () => Promise<void> }>();
  const [activeTab, setActiveTab] = useRetainedState<LibraryTab>("quizzes:activeTab", 'all');
  const [filterBoard, setFilterBoard] = useRetainedState("quizzes:filterBoard", 'all');
  const [sortBy, setSortBy] = useRetainedState<SortType>("quizzes:sortBy", 'date_created');
  const [searchQuery, setSearchQuery] = useRetainedState("quizzes:searchQuery", '');
  const [debouncedSearch, setDebouncedSearch] = useRetainedState("quizzes:debouncedSearch", '');
  const [favourites, setFavourites] = useRetainedState<Set<string>>("quizzes:favourites", new Set());
  const [progressMap, setProgressMap] = useRetainedState<Record<string, PracticeSetProgress>>("quizzes:progressMap", {});
  const [totalMarks, setTotalMarks] = useRetainedState<Record<string, number | null>>("quizzes:totalMarks", {});
  const [recoveredCount, setRecoveredCount] = useState(0);



  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, setDebouncedSearch]);

  useEffect(() => {
    if (!ready) return;
    setLoading(!store.get("quizzes:loaded", false));
    if (loadedRevision.current !== libraryRevision) void listActions.current?.load();
    void listActions.current?.favourites();
    void listActions.current?.recover();
  }, [ownerId, ready, store, libraryRevision]);

  const recoverLostSets = async () => {
    try {
      const recoveredFlag = localStorage.getItem('practice_sets_recovered');
      if (recoveredFlag) return;

      const { data: lostSets, error } = await supabase
        .from('practice_question_sets')
        .select('id')
        .eq('extraction_status', 'completed')
        .eq('status', 'draft');

      if (error) throw error;

      if (lostSets && lostSets.length > 0) {
        const { error: updateError } = await supabase
          .from('practice_question_sets')
          .update({ status: 'published' })
          .eq('extraction_status', 'completed')
          .eq('status', 'draft');

        if (updateError) throw updateError;

        setRecoveredCount(lostSets.length);
        localStorage.setItem('practice_sets_recovered', 'true');
        // Prepared data can predate this confirmed publication. Reload the
        // opened list rather than reusing its pre-recovery status snapshot.
        store.set("navigation:quiz-library", null, null);
        store.set<number>(LIBRARY_REVISION, value => value + 1, 0);
        await workspaceQueryClient(store).cancelQueries({ queryKey: ["workspace-library", "quiz"] });

        toast({
          title: "Practice Sets Restored",
          description: `We've restored ${lostSets.length} practice set${lostSets.length > 1 ? 's' : ''} that were previously unsaved. You can find them below.`,
        });
      }
    } catch (error: any) {
      console.error('Error recovering lost sets:', error);
    }
  };

  const loadPracticeSets = (): Promise<void> => {
    if (loadRequest.current) return loadRequest.current;
    const revision = store.get(LIBRARY_REVISION, 0);
    let superseded = false;
    const request = (async () => {
      setLoadError(null);
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;

        const prepared = store.get<Awaited<ReturnType<ReturnType<typeof quizLibraryQuery>["queryFn"]>> | null>("navigation:quiz-library", null);
        store.set("navigation:quiz-library", null, null);
        const snapshot = prepared || await workspaceQueryClient(store).fetchQuery({ ...quizLibraryQuery(store), staleTime: 0 });
        if (revision !== store.get(LIBRARY_REVISION, 0)) { superseded = true; return; }
        if (snapshot.marksError) setLoadError("Couldn’t load mark totals. Your quizzes are still available; retry to load the totals.");
        setTotalMarks(snapshot.totalMarks);
        setProgressMap(snapshot.progressMap);
        setPracticeSets(snapshot.sets);
        setLoaded(true);
        loadedRevision.current = revision;
      } catch (error: any) {
        if (revision !== store.get(LIBRARY_REVISION, 0)) { superseded = true; return; }
        setLoadError(error.message || "Couldn’t load your practice sets.");
        toast({ title: "Error", description: error.message, variant: "destructive" });
      } finally {
        setLoading(false);
        loadRequest.current = null;
        if (superseded) queueMicrotask(() => {
          if (loadedRevision.current !== store.get(LIBRARY_REVISION, 0)) void listActions.current?.load();
        });
      }
    })();
    loadRequest.current = request;
    return request;
  };

  const loadFavourites = async () => {
    const version = favouriteAction.version();
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { data, error } = await supabase
        .from('favourite_practice_sets')
        .select('set_id')
        .eq('user_id', user.id);

      if (error) throw error;
      if (version === favouriteAction.version()) setFavourites(favouriteAction.reconcile(new Set(data.map(f => f.set_id))));
    } catch (error: any) {
      setLoadError(error.message || 'Couldn’t load your favourites.');
    }
  };

  listActions.current = { load: loadPracticeSets, favourites: loadFavourites, recover: recoverLostSets };

  const favouriteAction = useOptimisticFavourites(favourites, setFavourites, async (setId, selected) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user || (ownerId && user.id !== ownerId)) throw new Error('Sign in to save favourites.');
    const result = selected
      ? await supabase.from('favourite_practice_sets').insert({ user_id: user.id, set_id: setId })
      : await supabase.from('favourite_practice_sets').delete().eq('user_id', user.id).eq('set_id', setId);
    if (result.error) throw result.error;
  });

  const { scores } = useMemo(() => libraryScores(stats, 'quiz'), [stats]);
  // Sets are only listed once they are ready, so anything not archived counts as published here.
  const stageOf = (set: PracticeSet) => paperStage({ published: true, finished: !!progressMap[set.id]?.completed_at, waiting: false });

  const filteredSets = practiceSets.filter(set => {
    if (!inLibraryTab(activeTab, { stage: stageOf(set), archived: set.status === 'archived', starred: favourites.has(set.id) })) return false;
    if (filterBoard !== 'all' && set.exam_board !== filterBoard) return false;
    if (debouncedSearch && ![set.set_name, set.subject_id, ...(set.subtopics ?? [])].some(text => text?.toLowerCase().includes(debouncedSearch.trim().toLowerCase()))) return false;
    return true;
  });

  const sortedSets = [...filteredSets].sort((a, b) => {
    switch (sortBy) {
      case 'date_created':
        return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
      case 'last_accessed':
        const aAccessed = progressMap[a.id]?.last_accessed_at || a.created_at;
        const bAccessed = progressMap[b.id]?.last_accessed_at || b.created_at;
        return new Date(bAccessed).getTime() - new Date(aAccessed).getTime();
      case 'progress':
        const aProgress = progressMap[a.id]?.questions_attempted || 0;
        const bProgress = progressMap[b.id]?.questions_attempted || 0;
        return bProgress - aProgress;
      case 'name':
        return a.set_name.localeCompare(b.set_name);
      default:
        return 0;
    }
  });

  const getSortLabel = () => {
    return SORT_OPTIONS.find(o => o.value === sortBy)?.label || 'Sort';
  };

  const papers: (LibraryPaper & { set: PracticeSet })[] = sortedSets.map(set => ({ id: set.id, subject: set.subject_id, title: set.set_name || 'Untitled quiz', stage: stageOf(set), set }));
  const boards = [...new Set(practiceSets.map(s => s.exam_board).filter(Boolean))] as string[];
  const menuItem = (on: boolean) => `min-h-11 cursor-pointer text-[15px] ${on ? 'bg-accent' : ''}`;

  return (
    <DashboardLayout>
      <RefreshableList onRefresh={() => Promise.all([loadPracticeSets(), loadFavourites()])}>
      <PaperLibrary
        kind="quiz"
        papers={papers}
        subjects={subjects}
        tab={activeTab}
        onTab={setActiveTab}
        search={searchQuery}
        onSearch={setSearchQuery}
        searched={debouncedSearch}
        filtered={filterBoard !== 'all'}
        onClearFilters={() => setFilterBoard('all')}
        todoFirst={sortBy === 'date_created'}
        loading={loading && !loaded}
        ready={loaded || !loadError}
        notice={loadError && <LoadError message={loadError} onRetry={() => void Promise.all([loadPracticeSets(), loadFavourites()])} />}
        onCreate={subject => navigate(subject ? `/create-practice-questions?subject=${encodeURIComponent(subject)}` : '/create-practice-questions')}
        tools={<>
          {boards.length > 0 && <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="pl-tool" title="Exam board" aria-label="Filter by exam board"><ListFilter aria-hidden="true" />{filterBoard !== 'all' && <span aria-hidden="true">1</span>}</button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {['all', ...boards].map(id => <DropdownMenuItem key={id} onClick={() => setFilterBoard(id)} className={menuItem(filterBoard === id)}>{id === 'all' ? 'All boards' : EXAM_BOARD_OPTIONS.find(b => b.id === id)?.name || id}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="pl-tool" title={getSortLabel()} aria-label={`Sort quizzes, ${getSortLabel()}`}><ArrowUpDown aria-hidden="true" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {SORT_OPTIONS.map(option => <DropdownMenuItem key={option.value} onClick={() => setSortBy(option.value)} className={menuItem(sortBy === option.value)}>{option.label}</DropdownMenuItem>)}
            </DropdownMenuContent>
          </DropdownMenu>
        </>}
        renderPaper={({ set }, folder) => (
          <PracticeSetCard
            set={set}
            progress={progressMap[set.id] || { questions_attempted: 0, last_accessed_at: set.created_at, time_spent_seconds: 0 }}
            subjectColor={folder.colour}
            subjectName={folder.name}
            score={scores.get(set.id)}
            totalMarks={totalMarks[set.id]}
            actions={set.user_id === ownerId ? { canArchive: ['published', 'archived'].includes(set.status), pending: itemActions.pending.has(set.id), onDelete: () => itemActions.requestDelete({ ...set, title: set.set_name }), onArchive: () => void itemActions.archive({ ...set, title: set.set_name }) } : undefined}
            favourite={{ selected: favourites.has(set.id), pending: favouriteAction.pending.has(set.id), failed: favouriteAction.failed.has(set.id), onToggle: () => void favouriteAction.toggle(set.id) }}
          />
        )}
      />
      </RefreshableList>
      <LibraryDeleteDialog title={itemActions.deleteItem?.title} pending={!!itemActions.deleteItem && itemActions.pending.has(itemActions.deleteItem.id)} error={itemActions.deleteError} onCancel={itemActions.closeDelete} onConfirm={() => void itemActions.confirmDelete()} />
    </DashboardLayout>
  );
};

export default MyQuizzes;
