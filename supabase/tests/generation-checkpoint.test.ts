// @vitest-environment node
import { expect, it } from 'vitest';
import { extract } from './aqa-alevel-runtime';
import { continuationToken, readProgress } from '../functions/_shared/generation-checkpoint';

const MINUTE = 60 * 1000;
const reply = (questions: any[]) => new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ questions }) } }] }));
const partsOf = (request: any) => /PARTS IN THIS RESPONSE: (.+)/.exec(request.messages.map((m: any) => m.content).join('\n'))?.[1].split(', ') ?? [];

/** The first batch succeeds; from the second call on the provider is busy and the run's time is gone. */
const stallAfterFirstBatch = (clock: { offset: number }) => (_request: any, questions: any[], call: number) => {
  if (call === 1) return reply(questions);
  clock.offset += 6 * MINUTE;
  return new Response('busy', { status: 503 });
};

it('keeps a finished batch when a later batch stalls, then requests only the missing parts', async () => {
  const checkpoint = { row: null as any }, clock = { offset: 0 };
  const stalled = await extract({ checkpoint, clock, generationResponse: stallAfterFirstBatch(clock) });

  expect((stalled.error as Error)?.name).toBe('GenerationPausedError');
  expect(stalled.exam.extraction_status).not.toBe('failed');
  expect(stalled.drafts).toHaveLength(0);
  const savedNumbers = checkpoint.row.rows.map((row: any) => String(row.question_number));
  expect(savedNumbers).toEqual(partsOf(stalled.generationCalls[0]));
  expect(savedNumbers.length).toBeGreaterThan(0);

  const resumed = await extract({ checkpoint });
  expect(String(resumed.error ?? '')).toBe('');
  expect(resumed.exam.extraction_status).toBe('completed');
  const requested = resumed.generationCalls.flatMap(partsOf);
  expect(requested.length).toBeGreaterThan(0);
  expect(requested.filter(number => savedNumbers.includes(number))).toEqual([]);
  expect(resumed.drafts).toHaveLength(savedNumbers.length + requested.length);
  expect(resumed.exam.total_questions_extracted).toBe(resumed.drafts.length);
  expect(checkpoint.row).toBeNull();
});

it('hands a paused run to a fresh worker with the spent budget carried forward', async () => {
  const checkpoint = { row: null as any }, clock = { offset: 0 }, handover = { requests: [] as any[] };
  const run = await extract({ checkpoint, clock, handover, generationResponse: stallAfterFirstBatch(clock) });

  expect(String(run.error ?? '')).toBe('');
  expect(handover.requests).toHaveLength(1);
  expect(handover.requests[0].calls).toBe(run.aiCalls.length);
  expect(handover.requests[0].ms).toBeGreaterThanOrEqual(6 * MINUTE);
  expect(run.exam.extraction_status).not.toBe('failed');
  expect(checkpoint.row.continuations).toBe(1);
  expect(checkpoint.row.rows.length).toBeGreaterThan(0);
});

it('stops with a clear failure once the continuations are used up', async () => {
  const checkpoint = { row: { plan_key: '', rows: [], stimulus: [], continuations: 3 } as any }, clock = { offset: 0 }, handover = { requests: [] as any[] };
  const run = await extract({ checkpoint, clock, handover, generationResponse: stallAfterFirstBatch(clock) });

  expect(handover.requests).toHaveLength(0);
  expect(run.exam.extraction_status).toBe('failed');
  expect(run.exam.extraction_error).toContain('ran out of time');
  expect(checkpoint.row).toBeNull();
});

it('never continues past the whole-request time ceiling', async () => {
  const checkpoint = { row: null as any }, clock = { offset: 0 };
  const handover = { prior: { calls: 4, ms: 9 * MINUTE - 10 * 1000 }, requests: [] as any[] };
  const run = await extract({ checkpoint, clock, handover, generationResponse: stallAfterFirstBatch(clock) });

  expect(handover.requests).toHaveLength(0);
  expect(run.exam.extraction_status).toBe('failed');
});

it('signs a continuation for one exam, owner and carried budget only', async () => {
  const progress = { calls: 3, ms: 120000 };
  const token = await continuationToken('secret', 'exam', 'owner', progress);
  expect(token).toBe(await continuationToken('secret', 'exam', 'owner', progress));
  for (const other of [
    await continuationToken('secret', 'other-exam', 'owner', progress),
    await continuationToken('secret', 'exam', 'someone-else', progress),
    await continuationToken('secret', 'exam', 'owner', { calls: 0, ms: 0 }),
    await continuationToken('guess', 'exam', 'owner', progress),
  ]) expect(other).not.toBe(token);
  expect(readProgress({ calls: -1, ms: 0 })).toBeNull();
  expect(readProgress(undefined)).toBeNull();
  expect(readProgress(progress)).toEqual(progress);
});
