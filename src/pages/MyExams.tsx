import type { MarkingStep } from "@/lib/exam-navigation";
import { examLibraryQuery } from "@/lib/library-navigation-data";
import { workspaceQueryClient } from "@/lib/workspace-query-client";
import { PaperLibrary } from "@/components/library/PaperLibrary";
import { compareLastAccessed, inPaperDateRange, inLibraryTab, libraryScores, paperStage, type LibraryPaper, type LibraryTab } from "@/lib/paper-library-model";
import { useSubjectProfileStats } from "@/hooks/useSubjectProfileStats";
import { LibraryDeleteDialog } from "@/components/shared/LibraryDeleteDialog";
import { useLibraryItemActions } from "@/hooks/use-library-item-actions";
import { LIBRARY_REVISION } from "@/lib/library-item-cache";
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/exam-metadata-client";
import { toast } from "@/hooks/use-toast";
import { ArrowUpDown, ListFilter, X } from "lucide-react";
import { ExamCard } from "@/components/exam/ExamCard";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useLibrarySubjects } from "@/hooks/useLibrarySubjects";
import { useRetainedState, useWorkspaceSession } from "@/hooks/use-workspace-session";
import { RefreshableList } from "@/components/shared/RefreshableList";
import { LoadError } from "@/components/shared/ListFeedback";
import { ResponsiveActionSheet } from "@/components/ui/responsive-action-sheet";
import { useOptimisticFavourites } from "@/hooks/use-optimistic-favourites";
import { EXAM_BOARD_OPTIONS } from "@/lib/board-scrubber";

interface Exam {
  id: string;
  title: string;
  subject_id: string;
  created_at: string;
  status: string;
  user_id?: string;
  type: string;
  display_order?: number;
  exam_board?: string;
  qualification_level?: string;
  exam_topics: Array<{ topic_name: string }>;
}

export interface ExamProgress {
  questionsCompleted: number;
  totalQuestions: number;
  totalMarks?: number | null;
  percentComplete: number;
  durationMinutes?: number;
  timeRemaining: string;
  lastAccessed: string;
  submissionStatus?: string | null;
  markingStep?: MarkingStep;
  examState: 'not-started' | 'in-progress' | 'completed';
}

type SortType = 'last-accessed' | 'created' | 'title' | 'progress';

const SORT_OPTIONS: { value: SortType; label: string }[] = [
  { value: 'last-accessed', label: 'Last accessed' },
  { value: 'created', label: 'Created date' },
  { value: 'title', label: 'Title (A–Z)' },
  { value: 'progress', label: 'Progress (high → low)' },
];

const MyExams = () => {
  const navigate = useNavigate();
  const subjects = useLibrarySubjects();
  const { data: stats } = useSubjectProfileStats();
  const [exams, setExams] = useRetainedState<Exam[]>("exams:exams", []);
  const { ownerId, ready, store } = useWorkspaceSession();
  const [libraryRevision] = useRetainedState(LIBRARY_REVISION, 0);
  const itemActions = useLibraryItemActions("exam");
  const [loaded, setLoaded] = useRetainedState("exams:loaded", false);
  const [loading, setLoading] = useState(!loaded);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadRequest = useRef<Promise<void> | null>(null);
  const loadedRevision = useRef<number | null>(null);
  const loadExamsRef = useRef<() => Promise<void>>();
  // Tab, sort, search state
  const [activeTab, setActiveTab] = useRetainedState<LibraryTab>("exams:activeTab", 'all');
  // The initial view prioritises unfinished work. An explicit sort orders the entire folder.
  const [chosenSort, setSortBy] = useRetainedState<SortType | null>("exams:sortBy", null);
  const sortBy = chosenSort ?? 'last-accessed';
  const [searchQuery, setSearchQuery] = useRetainedState("exams:searchQuery", '');
  const [debouncedSearch, setDebouncedSearch] = useRetainedState("exams:debouncedSearch", '');
  const [filterPanelOpen, setFilterPanelOpen] = useState(false);
  const [completedExamIds, setCompletedExamIds] = useRetainedState<string[]>("exams:completedExamIds", []);
  const [favouriteExamIds, setFavouriteExamIds] = useRetainedState<string[]>("exams:favouriteExamIds", []);
  const [examStates, setExamStates] = useRetainedState<Map<string, 'not-started' | 'in-progress' | 'completed'>>("exams:examStates", new Map());
  const [examProgress, setExamProgress] = useRetainedState<Map<string, ExamProgress>>("exams:examProgress", new Map());
  const [filters, setFilters] = useRetainedState("exams:filters", {
    status: [] as string[],
    dateRange: { start: '', end: '' },
    dateType: 'published' as 'published' | 'accessed',
    board: 'all' as string,
  });

  // Safety cleanup: sometimes a modal (e.g. Quit dialog) can leave the page in a
  // non-interactive state by setting pointer-events: none on a top-level element.
  // Ensure My Exams is always clickable when it mounts.
  const restoreGlobalPointerEvents = useCallback(() => {
    if (typeof document === 'undefined') return;

    const candidates: Array<HTMLElement | null> = [
      document.body,
      document.documentElement,
      document.getElementById('root'),
    ];

    for (const el of candidates) {
      if (!el) continue;
      if (el.style.pointerEvents === 'none') {
        el.style.pointerEvents = '';
      }
    }

    // Also clear any stale inline pointer-events left on other containers.
    // (We avoid touching class-based pointer-events like `disabled:pointer-events-none`.)
    const inlineStyled = document.querySelectorAll<HTMLElement>('[style*="pointer-events"]');
    inlineStyled.forEach((el) => {
      if (el.style.pointerEvents === 'none') el.style.pointerEvents = '';
    });
  }, []);

  // Debounce search
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchQuery);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchQuery, setDebouncedSearch]);

  useEffect(() => {
    if (!ready) return;
    setLoading(!store.get("exams:loaded", false));
    restoreGlobalPointerEvents();
    let cancelled = false;
    let userIdForChannel: string | null = null;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (cancelled) return;
      userIdForChannel = user?.id ?? null;
      if (loadedRevision.current !== libraryRevision) void loadExamsRef.current?.();

      // Scope realtime subscription to current user only — avoids reloading
      // on unrelated changes elsewhere in the table.
      if (userIdForChannel) {
        channel = supabase
          .channel(`exams-changes-${userIdForChannel}`)
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'exams', filter: `user_id=eq.${userIdForChannel}` },
            () => loadExamsRef.current?.()
          )
          .subscribe();
      }
    })().catch(() => { if (!cancelled) { setLoadError("Couldn’t check your account. Please retry."); setLoading(false); } });

    return () => {
      cancelled = true;
      if (channel) supabase.removeChannel(channel);
    };
  }, [ownerId, ready, store, restoreGlobalPointerEvents, libraryRevision]);

  const loadExams = (): Promise<void> => {
    if (loadRequest.current) return loadRequest.current;
    const revision = store.get(LIBRARY_REVISION, 0);
    let superseded = false;
    let recovered = false;
    const favouriteVersion = favouriteAction.version();
    const request = (async () => {
      setLoadError(null);
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;

        // Safety net: recover any of this user's exams that finished generating
        // but were never explicitly published (e.g. user closed the completion
        // modal without clicking Begin / Save). For each one, invoke publish-exam
        // so the question drafts become real exam_questions and the exam appears
        // in this list.
        try {
          const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
          const { data: lostExams } = await supabase
            .from('exams')
            .select('id')
            .eq('user_id', user.id)
            .eq('status', 'draft')
            .eq('extraction_status', 'completed')
            .gte('created_at', sevenDaysAgo);

          if (lostExams && lostExams.length > 0) {
            recovered = true;
            await Promise.allSettled(
              lostExams.map(e =>
                supabase.functions.invoke('publish-exam', { body: { draftId: e.id } })
              )
            );
          }
        } catch (recoverErr) {
          console.warn('Exam recovery check failed:', recoverErr);
        }


        const prepared = store.get<Awaited<ReturnType<ReturnType<typeof examLibraryQuery>["queryFn"]>> | null>("navigation:exam-library", null);
        store.set("navigation:exam-library", null, null);
        const snapshot = prepared && !recovered ? prepared : await workspaceQueryClient(store).fetchQuery({ ...examLibraryQuery(store), staleTime: 0 });
        if (revision !== store.get(LIBRARY_REVISION, 0)) { superseded = true; return; }
        if (snapshot.favouritesError) setLoadError(snapshot.favouritesError.message || "Couldn’t load your favourites. Please retry.");
        if (!snapshot.favouritesError && favouriteVersion === favouriteAction.version()) setFavouriteExamIds(Array.from(favouriteAction.reconcile(new Set(snapshot.favouriteIds))));
        setCompletedExamIds(snapshot.completedExamIds);
        setExamStates(snapshot.statesMap);
        setExamProgress(snapshot.progressMap);
        setExams(snapshot.exams);
        setLoaded(true);
        loadedRevision.current = revision;
      } catch (error: any) {
        if (revision !== store.get(LIBRARY_REVISION, 0)) { superseded = true; return; }
        setLoadError(error.message || "Couldn’t load your exams.");
        toast({ title: "Load Failed", description: error.message, variant: "destructive" });
      } finally {
        setLoading(false);
        loadRequest.current = null;
        if (superseded) queueMicrotask(() => {
          if (loadedRevision.current !== store.get(LIBRARY_REVISION, 0)) void loadExamsRef.current?.();
        });
      }
    })();
    loadRequest.current = request;
    return request;
  };

  loadExamsRef.current = loadExams;

  const favouriteAction = useOptimisticFavourites(new Set(favouriteExamIds),
    update => setFavouriteExamIds(previous => Array.from(update(new Set(previous)))),
    async (examId, selected) => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user || (ownerId && user.id !== ownerId)) throw new Error('Sign in to save favourites.');
      const result = selected
        ? await supabase.from('favourite_exams').insert({ user_id: user.id, exam_id: examId })
        : await supabase.from('favourite_exams').delete().eq('user_id', user.id).eq('exam_id', examId);
      if (result.error) throw result.error;
    });


  // Marks come from the shared statistics, which only include released ones.
  const { scores, waiting } = useMemo(() => libraryScores(stats, 'exam'), [stats]);
  const stageOf = useCallback((exam: Exam) => {
    const finished = completedExamIds.includes(exam.id);
    return paperStage({
      published: exam.status === 'published',
      finished,
      waiting: examProgress.get(exam.id)?.submissionStatus === 'marking' || (finished && waiting.has(exam.id)),
    });
  }, [completedExamIds, examProgress, waiting]);

  const getFilteredExamsByTab = useCallback(() => exams.filter(exam =>
    inLibraryTab(activeTab, { stage: stageOf(exam), archived: exam.status === 'archived', starred: favouriteExamIds.includes(exam.id) })
  ), [activeTab, exams, stageOf, favouriteExamIds]);

  const applyFilters = useCallback((examsToFilter: Exam[]) => {
    let filtered = examsToFilter;

    // Apply search
    if (debouncedSearch.trim()) {
      const query = debouncedSearch.toLowerCase();
      filtered = filtered.filter(e =>
        e.title.toLowerCase().includes(query) ||
        e.subject_id.toLowerCase().includes(query) ||
        e.exam_topics.some(t => t.topic_name.toLowerCase().includes(query))
      );
    }

    // Board filter
    if (filters.board && filters.board !== 'all') {
      filtered = filtered.filter(e => e.exam_board === filters.board);
    }

    if (filters.status.length > 0) {
      filtered = filtered.filter(e => {
        if (filters.status.includes('active') && e.status === 'published') return true;
        if (filters.status.includes('in-progress') && examStates.get(e.id) === 'in-progress' && stageOf(e) !== 'waiting') return true;
        if (filters.status.includes('finished') && completedExamIds.includes(e.id)) return true;
        return false;
      });
    }

    if (filters.dateRange.start || filters.dateRange.end) {
      filtered = filtered.filter(e => inPaperDateRange(
        filters.dateType === 'accessed' ? examProgress.get(e.id)?.lastAccessed : e.created_at,
        filters.dateRange,
      ));
    }

    return filtered;
  }, [debouncedSearch, filters, completedExamIds, examStates, examProgress, stageOf]);

  const sortedExams = useMemo(() => {
    const filtered = applyFilters(getFilteredExamsByTab());

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'last-accessed':
          return compareLastAccessed(examProgress.get(a.id)?.lastAccessed, examProgress.get(b.id)?.lastAccessed);
        case 'created':
          return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
        case 'title':
          return a.title.localeCompare(b.title);
        case 'progress': {
          const aPercent = examProgress.get(a.id)?.percentComplete || 0;
          const bPercent = examProgress.get(b.id)?.percentComplete || 0;
          return bPercent - aPercent;
        }
        default:
          return 0;
      }
    });
  }, [applyFilters, getFilteredExamsByTab, sortBy, examProgress]);

  const getSortLabel = () => {
    return SORT_OPTIONS.find(o => o.value === sortBy)?.label || 'Sort';
  };

  const papers = useMemo<(LibraryPaper & { exam: Exam })[]>(() => sortedExams.map(exam => ({ id: exam.id, subject: exam.subject_id, title: exam.title || 'Untitled exam', stage: stageOf(exam), exam })), [sortedExams, stageOf]);
  const activeFilters = filters.status.length + (filters.board !== 'all' ? 1 : 0) + (filters.dateRange.start || filters.dateRange.end ? 1 : 0);
  const clearFilters = () => setFilters({ status: [], dateRange: { start: '', end: '' }, dateType: 'published', board: 'all' });
  const boards = [...new Set(exams.map(e => e.exam_board).filter(Boolean))] as string[];

  return (
    <DashboardLayout>
      <RefreshableList onRefresh={loadExams}>
      <PaperLibrary
        kind="exam"
        papers={papers}
        subjects={subjects}
        tab={activeTab}
        onTab={setActiveTab}
        search={searchQuery}
        onSearch={setSearchQuery}
        searched={debouncedSearch}
        filtered={activeFilters > 0}
        onClearFilters={clearFilters}
        todoFirst={!chosenSort}
        loading={loading && !loaded}
        ready={loaded || !loadError}
        notice={loadError && <LoadError message={loadError} onRetry={() => void loadExams()} />}
        onCreate={subject => navigate(subject ? `/upload?subject=${encodeURIComponent(subject)}` : '/upload')}
        tools={<>
          <button type="button" className="pl-tool" title="Filters" aria-label={activeFilters ? `Open filter panel (${activeFilters} on)` : 'Open filter panel'} data-filter-button onClick={() => setFilterPanelOpen(true)}>
            <ListFilter aria-hidden="true" />{activeFilters > 0 && <span aria-hidden="true">{activeFilters}</span>}
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="pl-tool" title={getSortLabel()} aria-label={`Sort exams, ${getSortLabel()}`}><ArrowUpDown aria-hidden="true" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {SORT_OPTIONS.map((option) => (
                <DropdownMenuItem
                  key={option.value}
                  onClick={() => setSortBy(option.value)}
                  className={`min-h-11 cursor-pointer text-[15px] ${sortBy === option.value ? 'bg-accent' : ''}`}
                >
                  {option.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </>}
        renderPaper={({ exam }, folder) => (
          <ExamCard
            exam={exam}
            progress={examProgress.get(exam.id) || {
              questionsCompleted: 0,
              totalQuestions: 0,
              percentComplete: 0,
              timeRemaining: "No timer",
              lastAccessed: "Never",
              examState: 'not-started' as const,
            }}
            subjectColor={folder.colour}
            subjectName={folder.name}
            score={scores.get(exam.id)}
            waiting={stageOf(exam) === "waiting"}
            isArchived={exam.status === 'archived'}
            actions={exam.user_id === ownerId ? { canArchive: ['published', 'archived'].includes(exam.status), pending: itemActions.pending.has(exam.id), onDelete: () => itemActions.requestDelete(exam), onArchive: () => void itemActions.archive(exam) } : undefined}
            favourite={{ selected: favouriteExamIds.includes(exam.id), pending: favouriteAction.pending.has(exam.id), failed: favouriteAction.failed.has(exam.id), onToggle: () => void favouriteAction.toggle(exam.id) }}
          />
        )}
      />
      </RefreshableList>

      <LibraryDeleteDialog title={itemActions.deleteItem?.title} pending={!!itemActions.deleteItem && itemActions.pending.has(itemActions.deleteItem.id)} error={itemActions.deleteError} onCancel={itemActions.closeDelete} onConfirm={() => void itemActions.confirmDelete()} />

      {/* Filter actions use a bottom sheet on phones and a dialog on tablets. */}
      <ResponsiveActionSheet open={filterPanelOpen} onOpenChange={setFilterPanelOpen} title="Filter Exams" description="Apply filters to find specific exams"
        trigger={<Button variant="outline" size="sm" className="hidden" tabIndex={-1} aria-hidden="true" />} returnFocus={() => document.querySelector<HTMLButtonElement>('[data-filter-button]')?.focus()}>
          <div className="space-y-6 py-6">
            {/* Board Filter */}
            {boards.length > 0 && <div className="space-y-3">
              <Label className="text-base font-semibold">Exam board</Label>
              <Select value={filters.board} onValueChange={(v) => setFilters({ ...filters, board: v })}>
                <SelectTrigger aria-label="Filter by exam board">
                  <SelectValue placeholder="All Boards" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Boards</SelectItem>
                  {boards.map(boardId => (
                    <SelectItem key={boardId} value={boardId}>
                      {EXAM_BOARD_OPTIONS.find(b => b.id === boardId)?.name || boardId}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>}

            {/* Status Filter */}
            <div className="space-y-3">
              <Label className="text-base font-semibold">Status</Label>
              <div className="space-y-2">
                {['active', 'in-progress', 'finished'].map((status) => (
                  <div key={status} className="flex items-center space-x-2">
                    <Checkbox
                      id={`status-${status}`}
                      checked={filters.status.includes(status)}
                      onCheckedChange={(checked) => {
                        if (checked) {
                          setFilters({ ...filters, status: [...filters.status, status] });
                        } else {
                          setFilters({ ...filters, status: filters.status.filter(s => s !== status) });
                        }
                      }}
                    />
                    <label
                      htmlFor={`status-${status}`}
                      className="text-sm font-medium leading-none peer-disabled:cursor-not-allowed peer-disabled:opacity-70 capitalize cursor-pointer"
                    >
                      {status.replace('-', ' ')}
                    </label>
                  </div>
                ))}
              </div>
            </div>

            {/* Date Filter */}
            <div className="space-y-3">
              <Label className="text-base font-semibold">Time & Date</Label>

              <Select
                value={filters.dateType}
                onValueChange={(value: 'published' | 'accessed') =>
                  setFilters({ ...filters, dateType: value })
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="published">Published Date</SelectItem>
                  <SelectItem value="accessed">Last Accessed</SelectItem>
                </SelectContent>
              </Select>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-2">
                  <Label htmlFor="date-start" className="text-xs">From</Label>
                  <Input
                    id="date-start"
                    type="date"
                    value={filters.dateRange.start}
                    onChange={(e) => setFilters({
                      ...filters,
                      dateRange: { ...filters.dateRange, start: e.target.value }
                    })}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="date-end" className="text-xs">To</Label>
                  <Input
                    id="date-end"
                    type="date"
                    value={filters.dateRange.end}
                    onChange={(e) => setFilters({
                      ...filters,
                      dateRange: { ...filters.dateRange, end: e.target.value }
                    })}
                  />
                </div>
              </div>
            </div>

            {/* Active Filters Display */}
            {(filters.status.length > 0 || filters.dateRange.start || filters.dateRange.end) && (
              <div className="space-y-2">
                <Label className="text-sm font-medium">Active Filters</Label>
                <div className="flex flex-wrap gap-2">
                  {filters.status.map((status) => (
                    <Badge key={status} variant="secondary" className="gap-1 capitalize">
                      {status.replace('-', ' ')}
                      <X
                        className="h-3 w-3 cursor-pointer"
                        onClick={() => setFilters({
                          ...filters,
                          status: filters.status.filter(s => s !== status)
                        })}
                      />
                    </Badge>
                  ))}
                  {(filters.dateRange.start || filters.dateRange.end) && (
                    <Badge variant="secondary" className="gap-1">
                      {filters.dateRange.start || '...'} - {filters.dateRange.end || '...'}
                      <X
                        className="h-3 w-3 cursor-pointer"
                        onClick={() => setFilters({
                          ...filters,
                          dateRange: { start: '', end: '' }
                        })}
                      />
                    </Badge>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="flex gap-2 sticky bottom-0 bg-card py-2">
            <Button
              variant="outline"
              onClick={clearFilters}
              className="flex-1"
            >
              Clear Filters
            </Button>
            <Button
              onClick={() => setFilterPanelOpen(false)}
              className="flex-1"
            >
              Apply
            </Button>
          </div>
      </ResponsiveActionSheet>

    </DashboardLayout>
  );
};

export default MyExams;
