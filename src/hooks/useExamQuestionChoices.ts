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
  pending: string[] | null;
  saving: boolean;
  message: string | null;
}

const EMPTY: ChoiceState = { attempt: null, selectedParentIds: [], revision: 0, pending: null, saving: false, message: null };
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

function storeDraft(attempt: ChoiceAttempt, pending: string[] | null, revision: number) {
  try {
    if (pending) {
      sessionStorage.setItem(draftKey(attempt), JSON.stringify({
        version: 1, examId: attempt.examId, ownerId: attempt.ownerId, expectedRevision: revision, selectedParentIds: pending,
      }));
    } else sessionStorage.removeItem(draftKey(attempt));
  } catch { /* Server acknowledgement remains authoritative without local storage. */ }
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
    const { attempt, pending, revision } = state;
    if (!attempt?.editable || !pending) return Promise.resolve();
    if (running.current?.attempt === attempt) return running.current.promise;
    publish({ ...state, saving: true, message: null });

    const promise = Promise.resolve().then(async () => {
      try {
        const { data, error } = await supabase.functions.invoke('question-response', {
          body: { action: 'save_exam_choices', source: 'exam', parentId: attempt.examId,
            selectedParentIds: pending, expectedRevision: revision },
        });
        if (current.current.attempt !== attempt) return;
        if (error) throw new Error('Question choices could not be saved. Please retry.');
        const snapshot = readSnapshot(data?.selectedParentIds, data?.revision, attempt.sections);
        if (!snapshot) {
          throw new Error('Question choices could not be saved. Please retry.');
        }
        const matches = JSON.stringify(snapshot.selectedParentIds) === JSON.stringify(pending);
        if (data?.conflict && !matches) {
          storeDraft(attempt, null, snapshot.revision);
          const message = 'Choices changed in another tab. Check your selected questions.';
          publish({ ...state, ...snapshot, pending: null, saving: false, message });
          throw new Error(message);
        }
        if (!matches) throw new Error('Question choices could not be saved. Please retry.');
        storeDraft(attempt, null, snapshot.revision);
        publish({ ...state, ...snapshot, pending: null, saving: false, message: null });
      } catch (error) {
        if (current.current.attempt === attempt && current.current.pending) {
          publish({ ...state, saving: false, message: 'Question choices could not be saved. Please retry.' });
        }
        throw error;
      } finally {
        if (running.current?.attempt === attempt) running.current = null;
      }
    });
    running.current = { attempt, promise };
    return promise;
  }, [publish]);

  const initialise = useCallback((examId: string, ownerId: string, editable: boolean, snapshot: {
    choiceSections?: unknown; selectedParentIds?: unknown; choiceRevision?: unknown;
  }) => {
    const sections = readSections(snapshot.choiceSections);
    if (!sections.length) { reset(); return; }
    const saved = readSnapshot(snapshot.selectedParentIds, snapshot.choiceRevision, sections);
    if (!saved) throw new Error('Your saved question choices could not be loaded. Try opening the exam again.');
    const attempt = { examId, ownerId, editable, sections };
    let pending: string[] | null = null;
    try {
      const draft = asRecord(JSON.parse(sessionStorage.getItem(draftKey(attempt)) ?? 'null'));
      if (editable && draft?.version === 1 && draft.examId === examId && draft.ownerId === ownerId &&
          draft.expectedRevision === saved.revision) {
        pending = readSelection(draft.selectedParentIds, sections);
      }
    } catch { /* Use the saved selection if the local draft is unreadable. */ }
    if (JSON.stringify(pending) === JSON.stringify(saved.selectedParentIds)) pending = null;
    if (editable && !pending) storeDraft(attempt, null, saved.revision);
    publish({ ...saved, attempt, pending, saving: false, message: null });
    if (pending) void flush().catch(() => {});
  }, [flush, publish, reset]);

  const toggle = useCallback((parentId: string) => {
    const state = current.current;
    const { attempt, pending, revision } = state;
    if (!attempt?.editable || pending) return;
    const section = attempt.sections.find(section => section.parentIds.includes(parentId));
    if (!section) return;
    const selected = new Set(state.selectedParentIds);
    if (selected.has(parentId)) selected.delete(parentId);
    else {
      if (section.parentIds.filter(id => selected.has(id)).length >= section.answerCount) return;
      selected.add(parentId);
    }
    const next = attempt.sections.flatMap(section => section.parentIds.filter(id => selected.has(id)));
    storeDraft(attempt, next, revision);
    publish({ ...state, pending: next, message: null });
    void flush().catch(() => {});
  }, [flush, publish]);

  const selected = useMemo(() => new Set(state.selectedParentIds), [state.selectedParentIds]);
  return {
    sections: state.attempt?.sections ?? [], selected, saving: state.saving, hasPending: state.pending !== null,
    message: state.message, initialise, reset, toggle, flush, savedRevision, includesParent,
  };
}
