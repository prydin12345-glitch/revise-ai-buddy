import { useLaunch } from "@/launch";
import { ukSubject } from "../../../../supabase/functions/_shared/launch-policy";
/** Step 1: search, filter and choose subjects, or add your own. */
import { useMemo, useState } from "react";
import { Check, Plus, Search, X } from "lucide-react";
import type { Subject } from "@/hooks/useSubjects";
import type { SetupSubject } from "@/lib/account-setup";

const AREAS = [
  ["sciences", "Sciences"], ["maths", "Maths"], ["languages", "Languages"], ["humanities", "Humanities"], ["other", "Arts and practical"],
] as const;
const areaOf = (category: string) => category === "mathematics" ? "maths" : AREAS.some(([id]) => id === category) ? category : "other";

/** Shown first in each area. The rest follow in alphabetical order. */
const COMMON = [
  "Mathematics", "Biology", "Chemistry", "Physics", "Psychology", "Computer Science", "Environmental Science", "English", "French",
  "Spanish", "German", "Mandarin Chinese", "Arabic", "History", "Geography", "Economics", "Business Studies", "Law", "Sociology",
  "Art & Design", "Music", "Media Studies", "Design & Technology", "Physical Education", "Drama & Theatre",
];
const rank = (name: string) => { const at = COMMON.indexOf(name); return at < 0 ? COMMON.length : at; };

/** Everyday words that should find a subject. */
const ALSO: Record<string, string> = {
  "Mathematics": "maths", "Computer Science": "coding programming computing", "Information Technology": "it ict computing",
  "Physical Education": "pe sport", "Religious Studies": "re religion theology", "Business Studies": "management",
  "Design & Technology": "dt", "Health & Social Care": "nursing", "English": "literature language", "Art & Design": "drawing painting",
};
const matches = (name: string, query: string) => {
  const words = `${name} ${ALSO[name] ?? ""}`.toLowerCase().split(/[\s&]+/).filter(Boolean);
  const wanted = query.toLowerCase().split(/[\s&]+/).filter(Boolean).join(" ");
  return words.some((_, i) => words.slice(i).join(" ").startsWith(wanted));
};
const list = (names: string[]) => names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0];
const SHORT = 6;

interface Item { id: string; name: string; area: string }
interface SubjectPickerProps {
  subjects: Subject[];
  loading: boolean;
  chosen: SetupSubject[];
  letters: Map<string, string>;
  saving: boolean;
  onAdd(name: string, subjectId?: string): void;
  onRemove(name: string): void;
  onContinue(): void;
}

export function SubjectPicker({ subjects, loading, chosen, letters, saving, onAdd, onRemove, onContinue }: SubjectPickerProps) {
  const [query, setQuery] = useState("");
  const [area, setArea] = useState("all");
  const [sort, setSort] = useState<"area" | "name">("area");
  const [opened, setOpened] = useState<string[]>([]);
  const names = chosen.map(subject => subject.name);
  const isChosen = (name: string) => names.includes(name);

  const access = useLaunch();
  const presets = useMemo<Item[]>(() => subjects.filter(s => access.curriculum || ukSubject(s.name)).map(({ id, name, category }) => ({ id, name, area: areaOf(category) }))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name)), [subjects,access.curriculum]);
  const own: Item[] = chosen.filter(subject => !subject.subjectId).map(subject => ({ id: "", name: subject.name, area: "own" }));
  const all = [...own, ...presets];
  const search = query.trim();
  const order = (items: Item[]) => sort === "name" ? [...items].sort((a, b) => a.name.localeCompare(b.name)) : items;

  const groups: { id: string; title: string; items: Item[]; short?: boolean }[] = [];
  if (search) {
    const found = order(all.filter(item => matches(item.name, search)));
    if (found.length) groups.push({ id: "found", title: found.length === 1 ? "1 match" : `${found.length} matches`, items: found });
  } else if (area === "chosen") {
    if (names.length) groups.push({ id: "chosen", title: "Your subjects", items: order(all.filter(item => isChosen(item.name))) });
  } else if (area !== "all") {
    groups.push({ id: area, title: AREAS.find(([id]) => id === area)?.[1] ?? "", items: order(presets.filter(item => item.area === area)) });
  } else if (sort === "name") {
    groups.push({ id: "every", title: "All subjects", items: order(all) });
  } else {
    if (own.length) groups.push({ id: "own", title: "Added by you", items: own });
    for (const [id, title] of AREAS) {
      const items = presets.filter(item => item.area === id);
      if (items.length) groups.push({ id, title, items, short: items.length > SHORT });
    }
  }
  const canAdd = access.curriculum && !!search && !all.some(item => item.name.toLowerCase() === search.toLowerCase());
  const addOwn = () => { if(!canAdd) return; onAdd(search[0].toLocaleUpperCase() + search.slice(1)); setQuery(""); };
  const filters: [string, string, number][] = [
    ["all", "All", all.length],
    ...AREAS.filter(([id]) => access.curriculum || presets.some(item=>item.area===id)).map(([id, title]): [string, string, number] => [id, title, presets.filter(item => item.area === id).length]),
    ["chosen", "Chosen", names.length],
  ];

  return (
    <>
      <h1 className="setup-say">I am studying <b>{names.length ? `${names.length > 4 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : list(names)}.` : "…"}</b></h1>
      <div className="setup-tools">
        <div className="setup-search">
          <Search aria-hidden="true" />
          <input className="join-input" type="search" aria-label="Search for a subject or course" placeholder="Search for a subject or course"
            maxLength={80} value={query} onChange={event => setQuery(event.target.value)} />
        </div>
        <div className="setup-sort" role="group" aria-label="Sort subjects">
          <button type="button" aria-pressed={sort === "area"} onClick={() => setSort("area")}>By area</button>
          <button type="button" aria-pressed={sort === "name"} onClick={() => setSort("name")}>A to Z</button>
        </div>
      </div>
      <div className="setup-find">
        <div className="setup-filters" role="group" aria-label="Show one area">
          {filters.map(([id, title, count]) => (
            <button key={id} type="button" aria-pressed={!search && area === id} onClick={() => { setArea(id); setQuery(""); }}>{title}<span>{count}</span></button>
          ))}
        </div>
        <div className="setup-results">
          {loading && !subjects.length && <p className="setup-quiet" role="status">Loading subjects…</p>}
          {groups.map(group => {
            const open = !group.short || opened.includes(group.id);
            return (
              <section key={group.id}>
                <div className="setup-group">
                  <h2>{group.title}</h2>
                  {group.short && (
                    <button type="button" className="join-link" aria-expanded={open}
                      onClick={() => setOpened(open ? opened.filter(id => id !== group.id) : [...opened, group.id])}>
                      {open ? "Show fewer" : `Show all ${group.items.length}`}<span className="sr-only"> in {group.title}</span>
                    </button>
                  )}
                </div>
                <div className="setup-grid">
                  {(open ? group.items : group.items.slice(0, SHORT)).map(item => {
                    const on = isChosen(item.name);
                    return (
                      <label key={item.name} className="setup-subject" data-on={on}>
                        <input type="checkbox" className="sr-only" aria-label={item.name} checked={on} onChange={() => on ? onRemove(item.name) : onAdd(item.name, item.id)} />
                        <span aria-hidden="true">{on ? <Check /> : letters.get(item.name)}</span>
                        <span>{item.name}</span>
                      </label>
                    );
                  })}
                </div>
              </section>
            );
          })}
          {!loading && !groups.length && <p className="setup-quiet">{search ? `No preset subject matches “${search}”.` : "You have not chosen any yet."}</p>}
          {canAdd && <button type="button" className="setup-add" onClick={addOwn}><Plus aria-hidden="true" />Add “{search}” as my own subject or course</button>}
          {access.curriculum && !search && area !== "chosen" && <p className="setup-quiet">Can’t see yours? Type its name in the search box to add it.</p>}
        </div>
      </div>
      <div className="setup-dock">
        <div role="group" aria-label="Your subjects">
          {names.map(name => <button key={name} type="button" className="setup-chip" aria-label={`Remove ${name}`} onClick={() => onRemove(name)}>{name}<X aria-hidden="true" /></button>)}
          {!names.length && <span className="setup-quiet">Choose at least one.</span>}
        </div>
        <button type="button" className="join-button join-main-button" disabled={!names.length || saving} onClick={onContinue}>{saving ? "Saving…" : "Continue"}</button>
      </div>
    </>
  );
}
