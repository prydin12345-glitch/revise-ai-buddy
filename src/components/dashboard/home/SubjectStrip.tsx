import { ArrowUpDown, Check, ChevronLeft, ChevronRight, ListFilter, Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { filterChoices, moveSubject, NO_FILTERS, orderedSubjects, visibleSubjects, type HomeSubject, type SubjectFilters, type SubjectSort } from '@/lib/student-home-model';
import type { SubjectLook } from '@/lib/subject-look';
import { cn } from '@/lib/utils';
import { SubjectPicture } from './SubjectPicture';
import { pullRow } from './use-row-pull';
import { useTileDrag } from './use-tile-drag';

const SORTS: [SubjectSort, string][] = [['mine', 'My order'], ['az', 'A to Z'], ['recent', 'Last used'], ['low', 'Lowest score']];

interface Props {
  subjects: HomeSubject[]; looks: Map<string, SubjectLook>; tints: Map<string, string>;
  current: string; onPick(key: string): void;
  order: string[]; onOrder(keys: string[]): void; sort: SubjectSort; onSort(sort: SubjectSort): void;
  stacked: boolean; perRow: number; open: '' | 'filter' | 'sort'; onOpen(panel: '' | 'filter' | 'sort'): void;
}

/** The student's subjects, with search, filter and sort once there are too many to see at a glance. */
export function SubjectStrip({ subjects, looks, tints, current, onPick, order, onOrder, sort, onSort, stacked, perRow, open, onOpen }: Props) {
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<SubjectFilters>(NO_FILTERS);
  const [first, setFirst] = useState(0);
  const [held, setHeld] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);

  const tools = subjects.length > 5;
  const found = visibleSubjects(subjects, { order, sort, filters, search });
  const sorting = open === 'sort', movable = sorting && sort === 'mine';
  const furthest = Math.max(0, found.length - perRow);
  const from = sorting || stacked ? 0 : Math.min(first, furthest);
  const active = filters.from.length + filters.board.length + filters.level.length;
  const holding = held === null ? null : found.find(subject => subject.key === held) ?? null;

  const close = useCallback(() => { onOpen(''); setHeld(null); }, [onOpen]);
  const place = useCallback((at: number, to: number) => {
    const keys = orderedSubjects(subjects, order).map(subject => subject.key);
    if (found[at] && found[to]) onOrder(moveSubject(keys, found[at].key, found[to].key));
  }, [found, onOrder, order, subjects]);
  const { lift, slide } = useTileDrag(place);

  useEffect(() => {
    if (!open) return;
    const outside = (event: globalThis.MouseEvent) => { if (!box.current?.contains(event.target as Node)) close(); };
    document.addEventListener('click', outside);
    return () => document.removeEventListener('click', outside);
  }, [open, close]);

  // On phones the chosen subject can start off screen.
  useEffect(() => {
    if (!stacked || sorting) return;
    const row = strip.current, tile = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!row || !tile) return;
    const left = tile.offsetLeft - (row.firstElementChild as HTMLElement).offsetLeft;
    if (left < row.scrollLeft || left + tile.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollLeft = left - (row.clientWidth - tile.offsetWidth) / 2;
  }, [stacked, sorting, current]);

  const show = (panel: 'filter' | 'sort') => {
    setHeld(null);
    onOpen(open === panel ? '' : panel);
    // The panel opens downwards, so bring the row up to make room for it on a phone.
    if (stacked && open !== panel) window.setTimeout(() => {
      const top = box.current?.getBoundingClientRect().top;
      if (top !== undefined) window.scrollTo({ top: top + window.scrollY - 22, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }, 60);
  };
  const toggle = (key: keyof SubjectFilters, value: string) => {
    setFirst(0);
    setFilters(now => ({ ...now, [key]: now[key].includes(value) ? now[key].filter(item => item !== value) : [...now[key], value] }));
  };
  const clear = () => { setFilters(NO_FILTERS); setSearch(''); setFirst(0); };

  const press = (event: MouseEvent<HTMLButtonElement>, subject: HomeSubject, index: number) => {
    if (!movable) { onPick(subject.key); close(); return; }
    if (held === null) setHeld(subject.key);
    else {
      const at = found.findIndex(item => item.key === held);
      setHeld(null);
      if (at >= 0 && at !== index) slide(event.currentTarget.closest<HTMLElement>('.student-home'), at, index);
    }
  };
  const tile = (subject: HomeSubject, index: number) => {
    const look = looks.get(subject.key)!, shown = stacked || sorting || (index >= from && index < from + perRow);
    const chosen = movable ? held === subject.key : subject.key === current;
    const label = !movable ? undefined : !holding ? `Move ${subject.name}, number ${index + 1}` : chosen ? `Put ${subject.name} back` : `Put ${holding.name} here, number ${index + 1}`;
    return (
      <button key={subject.key} type="button" className={cn('sh-tile', chosen && (!sorting || movable) && 'is-chosen', movable && 'is-movable')} data-sort-tile={sorting ? '' : undefined}
        aria-label={label} aria-pressed={chosen} aria-hidden={!shown || undefined} tabIndex={shown ? 0 : -1} title={subject.name}
        style={{ '--sh-ink': look.ink, '--sh-glow': look.glow, '--sh-base': look.base } as React.CSSProperties}
        onPointerDown={event => { if (movable) lift(event, index, () => setHeld(null)); }} onClick={event => press(event, subject, index)}>
        <SubjectPicture name={subject.name} saved={subject.art} tint={tints.get(subject.key)!} size="small" />
        <span>{subject.name}</span>
        {sorting && <i data-place aria-hidden="true">{index + 1}</i>}
      </button>
    );
  };

  const top = sorting ? found.slice(0, perRow) : found;
  const filterName = active ? `Filter (${active})` : 'Filter';
  return (
    <div ref={box} className={cn('sh-subjects', open && 'is-open')} data-per={perRow}
      onKeyDown={(event: KeyboardEvent) => { if (open && event.key === 'Escape') { event.stopPropagation(); close(); } }}>
      {tools && <div className="sh-tools">
        <label className="sh-search">
          <Search aria-hidden="true" />
          <input type="search" aria-label="Search subjects" placeholder="Search subjects" value={search} onChange={event => { setSearch(event.target.value); setFirst(0); }} />
        </label>
        <button type="button" className="sh-tool" aria-expanded={open === 'filter'} aria-label={stacked ? filterName : undefined} onClick={() => show('filter')}>
          <ListFilter aria-hidden="true" />{stacked ? active > 0 && <span className="sh-badge" aria-hidden="true">{active}</span> : filterName}
        </button>
        <button type="button" className="sh-tool" aria-expanded={sorting} aria-label={stacked ? 'Sort' : undefined} onClick={() => show('sort')}><ArrowUpDown aria-hidden="true" />{!stacked && 'Sort'}</button>
        {!stacked && <>
          <button type="button" className="sh-tool is-square" aria-label="Earlier subjects" aria-disabled={from === 0} onClick={() => setFirst(Math.max(0, from - perRow))}><ChevronLeft aria-hidden="true" /></button>
          <button type="button" className="sh-tool is-square" aria-label="More subjects" aria-disabled={sorting || from >= furthest} onClick={() => setFirst(Math.min(furthest, from + perRow))}><ChevronRight aria-hidden="true" /></button>
        </>}
      </div>}

      {!found.length ? <p className="sh-no-subjects">No subjects match.<button type="button" className="sh-link" onClick={clear}>Show all</button></p>
        : stacked && !sorting ? <div ref={strip} className="sh-swipe sh-strip" role="group" aria-label="Pick a subject, swipe for more" onPointerDown={event => pullRow(event, false)}>{top.map(tile)}</div>
        : <div className="sh-window"><div className="sh-strip sh-slider" role="group" aria-label="Pick a subject" data-few={subjects.length < 6 || undefined}
          style={{ transform: `translateX(calc((100% + 12px) * ${-from / perRow}))` }}>{top.map(tile)}</div></div>}

      {open === 'filter' && <div className="sh-sheet" role="dialog" aria-label="Filter subjects">
        <div className="sh-filters">{filterChoices(subjects, filters).map(group => (
          <div key={group.key} role="group" aria-label={group.name}>
            <p>{group.name}</p>
            <div className="sh-checks">{group.options.map(({ value, count }) => {
              const on = filters[group.key].includes(value), dead = !on && !count;
              return <button key={value} type="button" role="checkbox" aria-checked={on} aria-disabled={dead} className="sh-check" onClick={() => { if (!dead) toggle(group.key, value); }}>
                <i aria-hidden="true"><Check strokeWidth={4} /></i><span>{value}</span><small>{count}</small>
              </button>;
            })}</div>
          </div>
        ))}</div>
        <div className="sh-sheet-foot">
          {active > 0 ? <button type="button" className="sh-link" onClick={() => { setFilters(NO_FILTERS); setFirst(0); }}>Clear filters</button> : <span />}
          <button type="button" className="sh-go is-small" onClick={close}>Done</button>
        </div>
      </div>}

      {sorting && <div className="sh-sheet" role="dialog" aria-label="Sort subjects">
        <p role="status" className="sh-hint">{!movable ? 'The top row shows first.' : holding ? `Now tap where ${holding.name} should go.` : 'Drag to reorder, or tap one to move it.'}</p>
        <div className="sh-rest">{found.slice(perRow).map((subject, index) => tile(subject, index + perRow))}</div>
        <div className="sh-sheet-foot">
          <div className="sh-choices" role="group" aria-label="Sort by">{SORTS.map(([id, name]) => <button key={id} type="button" aria-pressed={sort === id} onClick={() => { onSort(id); setHeld(null); setFirst(0); }}>{name}</button>)}</div>
          <button type="button" className="sh-go is-small" onClick={close}>Done</button>
        </div>
      </div>}
    </div>
  );
}
