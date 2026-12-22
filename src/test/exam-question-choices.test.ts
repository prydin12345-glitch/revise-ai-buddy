import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { useExamQuestionChoices } from '@/hooks/useExamQuestionChoices';

const invoke = vi.hoisted(() => vi.fn());
vi.mock('@/integrations/supabase/client', () => ({ supabase: { functions: { invoke } } }));

const sections = [
  { id: 'b', title: 'Section B', parentIds: ['2', '3', '4'], answerCount: 1 },
  { id: 'c', title: 'Section C', parentIds: ['5', '6'], answerCount: 1 },
];
const snapshot = (selectedParentIds: string[], choiceRevision: number, choiceSections = sections) =>
  ({ choiceSections, selectedParentIds, choiceRevision });
const ack = (selectedParentIds: string[], revision: number) => ({ data: { selectedParentIds, revision }, error: null });

function deferSave() {
  let resolve!: (value: ReturnType<typeof ack>) => void;
  invoke.mockImplementationOnce(() => new Promise(done => { resolve = done; }));
  return (selected: string[], revision: number) => resolve(ack(selected, revision));
}

function open(saved = snapshot([], 0)) {
  const view = renderHook(useExamQuestionChoices);
  act(() => view.result.current.initialise('exam', 'student', true, saved));
  return view;
}

beforeEach(() => {
  sessionStorage.clear();
  invoke.mockReset().mockImplementation(async (_, { body }) => ack(body.selectedParentIds, body.expectedRevision + 1));
});

it('serialises each explicit selection and waits for the final switch when submitting immediately', async () => {
  const first = deferSave();
  const last = deferSave();
  const { result } = open(snapshot(['6'], 1));
  let submit!: Promise<void>;
  const mark = vi.fn();
  act(() => {
    expect(result.current.select('3')).toBe(true);
    expect(result.current.select('4')).toBe(true);
    submit = result.current.waitForSave().then(() => mark(result.current.savedRevision()));
  });
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  expect([...result.current.selected]).toEqual(['4', '6']);
  expect(result.current.includesParent('4')).toBe(false);
  expect(result.current.includesParent('1')).toBe(true);
  await act(async () => first(['3', '6'], 2));
  expect(invoke.mock.calls.map(([, { body }]) => body)).toMatchObject([
    { selectedParentIds: ['3', '6'], expectedRevision: 1 },
    { selectedParentIds: ['4', '6'], expectedRevision: 2 },
  ]);
  expect(mark).not.toHaveBeenCalled();
  expect([...result.current.selected]).toEqual(['4', '6']);
  expect(result.current.includesParent('3')).toBe(true);
  await act(async () => { last(['4', '6'], 3); await submit; });
  expect(mark).toHaveBeenCalledWith(3);
  expect(result.current.includesParent('4')).toBe(true);
  expect(result.current.includesParent('3')).toBe(false);
  expect(result.current.hasPending).toBe(false);
});

it('requires a valid member of the same group to replace when choosing multiple', async () => {
  const groups = [{ ...sections[0], answerCount: 2 }, sections[1]];
  const { result } = open(snapshot(['2', '3', '6'], 4, groups));
  await act(async () => {
    expect(result.current.select('1')).toBe(false);
    expect(result.current.select('2')).toBe(false);
    expect(result.current.select('4')).toBe(false);
    expect(result.current.select('4', '6')).toBe(false);
    expect(result.current.select('4', '2')).toBe(true);
    expect(result.current.select('5')).toBe(true);
    expect(result.current.toggle('3')).toBe(true);
    await result.current.waitForSave();
  });
  expect(invoke.mock.calls.map(([, { body }]) => body.selectedParentIds)).toEqual([
    ['3', '4', '6'], ['3', '4', '5'], ['4', '5'],
  ]);
  expect(result.current.savedRevision()).toBe(7);
});

it('blocks submission after an unsuccessful switch until the student explicitly retries', async () => {
  invoke.mockRejectedValueOnce(new Error('offline'));
  const { result } = open(snapshot(['3', '6'], 2));
  await act(async () => {
    result.current.select('4');
    await expect(result.current.waitForSave()).rejects.toThrow(/retry/);
  });
  expect([...result.current.selected]).toEqual(['3', '6']);
  expect(result.current.message).toMatch(/retry/);
  await expect(result.current.waitForSave()).rejects.toThrow(/retry/);
  expect(invoke).toHaveBeenCalledTimes(1);
  await act(async () => { await result.current.flush(); });
  expect([...result.current.selected]).toEqual(['4', '6']);
  expect(result.current.savedRevision()).toBe(3);
});

it('recovers the latest queued switch across refresh even when the first write committed without a reply', async () => {
  const first = deferSave();
  const view = open();
  act(() => {
    view.result.current.select('3');
    view.result.current.select('4');
  });
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  view.unmount();
  const { result } = open(snapshot(['3'], 1));
  await act(async () => { await result.current.waitForSave(); });
  expect(invoke).toHaveBeenCalledTimes(2);
  expect(invoke.mock.calls[1][1].body).toMatchObject({ selectedParentIds: ['4'], expectedRevision: 1 });
  await act(async () => first(['3'], 1));
  expect([...result.current.selected]).toEqual(['4']);
  expect(result.current.savedRevision()).toBe(2);
});

it('ignores a late response from a superseded load without clearing a newer pending switch', async () => {
  const old = deferSave();
  const latest = deferSave();
  const { result } = open();
  act(() => { result.current.select('3'); });
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(1));
  act(() => {
    result.current.initialise('exam', 'student', true, snapshot(['3'], 1));
    result.current.select('4');
  });
  await waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
  await act(async () => old(['3'], 1));
  expect([...result.current.selected]).toEqual(['4']);
  expect(result.current.saving).toBe(true);
  await act(async () => { latest(['4'], 2); await result.current.waitForSave(); });
  expect(result.current.savedRevision()).toBe(2);
  expect(result.current.includesParent('4')).toBe(true);
});

it('requires a reload when a newer revision conflicts, without replaying queued choices against it', async () => {
  invoke.mockResolvedValueOnce({ data: { selectedParentIds: ['2', '5'], revision: 3, conflict: true } });
  const { result } = open(snapshot(['3', '6'], 2));
  await act(async () => {
    result.current.select('4');
    result.current.select('5');
    await expect(result.current.waitForSave()).rejects.toThrow(/another tab/);
  });
  expect(result.current.conflict).toBe(true);
  expect(result.current.select('3')).toBe(false);
  await expect(result.current.waitForSave()).rejects.toThrow(/another tab/);
  await expect(result.current.flush()).rejects.toThrow(/another tab/);
  expect(invoke).toHaveBeenCalledTimes(1);
  act(() => result.current.initialise('exam', 'student', true, snapshot(['2', '5'], 3)));
  expect(result.current.conflict).toBe(false);
  expect([...result.current.selected]).toEqual(['2', '5']);
});

it('keeps compulsory-only papers on the existing flow without issuing choice saves', async () => {
  const { result } = open(snapshot([], 0, []));
  expect(result.current.select('3')).toBe(false);
  expect(result.current.savedRevision()).toBeUndefined();
  expect(result.current.includesParent('3')).toBe(true);
  await result.current.waitForSave();
  expect(invoke).not.toHaveBeenCalled();
});
