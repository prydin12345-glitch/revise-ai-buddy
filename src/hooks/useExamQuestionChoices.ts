import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';

export interface ExamChoiceSection {
  id: string;
  title: string;
  answerCount: number;
  parentIds: string[];
}

interface ChoiceSnapshot {
  selectedParentIds: string[];
  revision: number;
}

interface ChoiceAttempt {
  examId: string;
  ownerId: string;
  editable: boolean;
  sections: ExamChoiceSection[];
}

interface ChoiceState extends ChoiceSnapshot {
  attempt: ChoiceAttempt | null;
  pending: string[][];
  conflict: boolean;
  saving: boolean;
  message: string | null;
}

const EMPTY: ChoiceState = { attempt: null, selectedParentIds: [], revision: 0, pending: [], conflict: false, saving: false, message: null };
const draftKey = ({ examId, ownerId }: ChoiceAttempt) => `exam:${examId}:user:${ownerId}:question-choices`;
const asRecord = (value: unknown) => value !== null && typeof value === 'object' && !Array.isArray(value)
  ? value as Record<string, unknown> : null;

function readSections(value: unknown): ExamChoiceSection[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new Error('The exam question choices could not be loaded.');
  const ids = new Set<string>();
  const parents = new Set<string>();
  return value.map(raw => {
    const section = asRecord(raw);
    if (!section || typeof section.id !== 'string' || !section.id || ids.has(section.id) ||
        typeof section.title !== 'string' || typeof section.answerCount !== 'number' ||
        !Array.isArray(section.parentIds) || !Number.isInteger(section.answerCount) ||
        section.answerCount < 1 || section.answerCount >= section.parentIds.length) {
      throw new Error('The exam question choices could not be loaded.');
    }
    ids.add(section.id);
    const parentIds = section.parentIds.map(parent => {
      if (typeof parent !== 'string' || !parent || parents.has(parent)) {
        throw new Error('The exam question choices could not be loaded.');
      }
      parents.add(parent);
      return parent;
    });
    return { id: section.id, title: section.title, answerCount: section.answerCount, parentIds };
  });
}

function readSelection(raw: unknown, sections: ExamChoiceSection[]): string[] | null {
  if (!Array.isArray(raw) || raw.some(id => typeof id !== 'string')) return null;
  const ids = new Set<string>(raw);
  if (ids.size !== raw.length) return null;
  const ordered = sections.flatMap(section => section.parentIds.filter(id => ids.has(id)));
  if (ordered.length !== raw.length || sections.some(section =>
    section.parentIds.filter(id => ids.has(id)).length > section.answerCount)) return null;
  return ordered;
}

function readSnapshot(ids: unknown, revision: unknown, sections: ExamChoiceSection[]): ChoiceSnapshot | null {
  const selectedParentIds = readSelection(ids, sections);
  return selectedParentIds && typeof revision === 'number' && Number.isInteger(revision) && revision >= 0
    ? { selectedParentIds, revision } : null;
}

const SAVE_ERROR = 'Question choices could not be saved. Please retry.';
const CONFLICT = 'Choices changed in another tab. Check your selected questions.';

function sameSelection(a: string[], b: string[]) {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

// Record the in-flight selection as well as later switches, so a refresh between
// the database commit and its acknowledgement can continue at the right revision.
function storeDraft(attempt: ChoiceAttempt, pending: string[][], revision: number) {
  try {
    if (pending.length) {
      sessionStorage.setItem(draftKey(attempt), JSON.stringify({
        version: 2, examId: attempt.examId, ownerId: attempt.ownerId, expectedRevision: revision, pending,
      }));
    } else sessionStorage.removeItem(draftKey(attempt));
  } catch { /* Server acknowledgement remains authoritative without local storage. */ }
}

function readDraft(attempt: ChoiceAttempt, saved: ChoiceSnapshot): string[][] {
  try {
    const draft = asRecord(JSON.parse(sessionStorage.getItem(draftKey(attempt)) ?? 'null'));
    if (!draft || draft.examId !== attempt.examId || draft.ownerId !== attempt.ownerId) return [];
    const raw = draft.version === 1 ? [draft.selectedParentIds] : draft.version === 2 ? draft.pending : null;
    if (!Array.isArray(raw) || !raw.length) return [];
    const pending: string[][] = [];
    for (const selection of raw) {
      const ids = readSelection(selection, attempt.sections);
      if (!ids) return [];
      pending.push(ids);
    }
    const acknowledged = sameSelection(pending[0], saved.selectedParentIds);
    if (draft.expectedRevision === saved.revision) return acknowledged ? pending.slice(1) : pending;
    if (draft.expectedRevision === saved.revision - 1 && acknowledged) return pending.slice(1);
  } catch { /* Use the saved selection if the local draft is unreadable. */ }
  return [];
}

/** Saves one whole-choice snapshot at a time before answers can be submitted. */
export function useExamQuestionChoices() {
  const [state, setState] = useState(EMPTY);
  const current = useRef(state);
  const running = useRef<{ attempt: ChoiceAttempt; promise: Promise<void> } | null>(null);

  useEffect(() => () => {
    current.current = EMPTY;
    running.current = null;
  }, []);

  const publish = useCallback((next: ChoiceState) => {
    current.current = next;
    setState(next);
  }, []);

  const reset = useCallback(() => publish(EMPTY), [publish]);

  const savedRevision = useCallback(() => current.current.attempt ? current.current.revision : undefined, []);
  const includesParent = useCallback((parentId: string) => {
    const { attempt, selectedParentIds } = current.current;
    return !attempt?.sections.some(section => section.parentIds.includes(parentId)) || selectedParentIds.includes(parentId);
  }, []);

  const flush = useCallback((): Promise<void> => {
    const state = current.current;
    const { attempt } = state;
    if (state.conflict) return Promise.reject(new Error(CONFLICT));
    if (!attempt?.editable || !state.pending.length) return Promise.resolve();
    if (running.current?.attempt === attempt) return running.current.promise;
    publish({ ...state, saving: true, message: null });

    const promise = Promise.resolve().then(async () => {
      try {
        while (current.current.attempt === attempt && current.current.pending.length) {
          const { pending: [requested], revision } = current.current;
          const { data, error } = await supabase.functions.invoke('question-response', {
            body: { action: 'save_exam_choices', source: 'exam', parentId: attempt.examId,
              selectedParentIds: requested, expectedRevision: revision },
          });
          // A reload can supersede an older request even for the same exam and owner.
          if (current.current.attempt !== attempt) throw new Error('Question choices were reloaded.');
          if (error) throw new Error(SAVE_ERROR);
          const snapshot = readSnapshot(data?.selectedParentIds, data?.revision, attempt.sections);
          if (!snapshot || snapshot.revision <= revision) throw new Error(SAVE_ERROR);
          if (!sameSelection(snapshot.selectedParentIds, requested)) {
            if (!data.conflict) throw new Error(SAVE_ERROR);
            storeDraft(attempt, [], snapshot.revision);
            publish({ ...EMPTY, ...snapshot, attempt, conflict: true, message: CONFLICT });
            throw new Error(CONFLICT);
          }
          // Later changes may have joined the queue during this request.
          const pending = current.current.pending.slice(1);
          storeDraft(attempt, pending, snapshot.revision);
          publish({ ...current.current, ...snapshot, pending, saving: !!pending.length });
        }
      } catch (error) {
        if (current.current.attempt === attempt && current.current.pending.length) {
          publish({ ...current.current, saving: false, message: SAVE_ERROR });
          throw new Error(SAVE_ERROR);
        }
        throw error;
      } finally {
        if (running.current?.attempt === attempt) running.current = null;
      }
    });
    running.current = { attempt, promise };
    return promise;
  }, [publish]);

  // Joining a save at submission must never implicitly retry a failed switch
  // or allow the previous acknowledged choice to be submitted in its place.
  const waitForSave = useCallback(async () => {
    const { attempt } = current.current;
    if (running.current?.attempt === attempt) await running.current.promise;
    if (current.current.attempt !== attempt || current.current.pending.length || current.current.conflict) {
      throw new Error(current.current.message ?? SAVE_ERROR);
    }
  }, []);

  const initialise = useCallback((examId: string, ownerId: string, editable: boolean, snapshot: {
    choiceSections?: unknown; selectedParentIds?: unknown; choiceRevision?: unknown;
  }) => {
    const sections = readSections(snapshot.choiceSections);
    if (!sections.length) { reset(); return; }
    const saved = readSnapshot(snapshot.selectedParentIds, snapshot.choiceRevision, sections);
    if (!saved) throw new Error('Your saved question choices could not be loaded. Try opening the exam again.');
    const attempt = { examId, ownerId, editable, sections };
    const pending = editable ? readDraft(attempt, saved) : [];
    if (editable) storeDraft(attempt, pending, saved.revision);
    publish({ ...EMPTY, ...saved, attempt, pending });
    if (pending.length) void flush().catch(() => {});
  }, [flush, publish, reset]);

  const change = useCallback((parentId: string, toggle: boolean, replaceParent?: string): boolean => {
    const state = current.current;
    const { attempt, pending, revision } = state;
    if (!attempt?.editable || state.message) return false;
    const section = attempt.sections.find(section => section.parentIds.includes(parentId));
    if (!section) return false;
    const selected = new Set(pending[pending.length - 1] ?? state.selectedParentIds);
    if (selected.has(parentId)) {
      if (!toggle) return false;
      selected.delete(parentId);
    } else {
      const existing = section.parentIds.filter(id => selected.has(id));
      const outgoing = replaceParent ?? (section.answerCount === 1 ? existing[0] : undefined);
      if (outgoing !== undefined) {
        if (!existing.includes(outgoing)) return false;
        selected.delete(outgoing);
      } else if (existing.length >= section.answerCount) return false;
      selected.add(parentId);
    }
    const next = attempt.sections.flatMap(section => section.parentIds.filter(id => selected.has(id)));
    const queue = [...pending, next];
    storeDraft(attempt, queue, revision);
    publish({ ...state, pending: queue, saving: true });
    void flush().catch(() => {});
    return true;
  }, [flush, publish]);

  const select = useCallback((parentId: string, replaceParent?: string) =>
    change(parentId, false, replaceParent), [change]);
  const toggle = useCallback((parentId: string) => change(parentId, true), [change]);
  const visible = state.saving ? state.pending[state.pending.length - 1] : state.selectedParentIds;
  const selected = useMemo(() => new Set(visible), [visible]);
  return {
    sections: state.attempt?.sections ?? [], selected, saving: state.saving, hasPending: !!state.pending.length,
    conflict: state.conflict, message: state.message, initialise, reset, select, toggle, flush, waitForSave, savedRevision, includesParent,
  };
}
