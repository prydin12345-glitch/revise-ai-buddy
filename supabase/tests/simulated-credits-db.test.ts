// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';

const first = '00000000-0000-0000-0000-000000000001';
const second = '00000000-0000-0000-0000-000000000002';
let db: PGlite;

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create schema auth;
    create role authenticated;
    create role anon;
    create role service_role;
    create table auth.users(id uuid primary key);
    insert into auth.users values ('${first}'), ('${second}');
    create function auth.uid() returns uuid language sql stable as $$
      select current_setting('request.jwt.claim.sub', true)::uuid
    $$;
  `);
  await db.exec(readFileSync('supabase/migrations/20261228020000_simulated_credits.sql', 'utf8'));
}, 30000);

beforeEach(async () => {
  await db.exec(`
    reset role;
    truncate public.examly_credit_actions cascade;
    update public.examly_credit_settings set allowance = default, exam_generation = default;
  `);
});

afterAll(async () => { await db.close(); });

async function record(status: string, attempt = 'a', key = 'same', action = 'exam_generation') {
  await db.exec('set role service_role');
  await db.query('select public.examly_credit_action($1,$2,$3,$4,$5)', [first, action, key, attempt, status]);
}

type Summary = {
  allowance: number;
  balance: number;
  prices: Record<string, number>;
  history: { action: string; amount: number; status: string; created_at: string }[];
};

async function summary(user = first) {
  await db.exec(`set role authenticated; set request.jwt.claim.sub = '${user}'`);
  return (await db.query<{ quote: Summary }>('select public.examly_credit_summary() quote')).rows[0].quote;
}

it('exposes the shared defaults only to signed-in students and isolates history', async () => {
  await record('reserved');
  expect(await summary(second)).toEqual({
    allowance: 250, balance: 250, history: [],
    prices: { exam_generation: 10, exam_marking: 5, practice_generation: 3, practice_marking: 1, profile_creation: 5, tutoring: 1 },
  });
  expect((await summary()).history).toEqual([
    { action: 'exam_generation', amount: 10, status: 'reserved', created_at: expect.any(String) },
  ]);
  await expect(db.query('select * from public.examly_credit_actions')).rejects.toThrow(/permission denied/);
  await expect(db.query('update public.examly_credit_settings set allowance = 10000')).rejects.toThrow(/permission denied/);
  await expect(db.query("select public.examly_credit_action($1,'exam_generation','k','a','refunded')", [first])).rejects.toThrow(/permission denied/);
  await db.exec('set role anon');
  await expect(db.query('select public.examly_credit_summary()')).rejects.toThrow(/permission denied/);
});

it('releases only the failed attempt and a success wins over late refunds and replays', async () => {
  await record('reserved');
  await record('reserved');
  await record('reserved', 'b');
  await record('refunded');
  await record('refunded');
  expect(await summary()).toMatchObject({ balance: 240, history: [{ status: 'reserved' }] });
  await record('charged', 'b');
  await record('refunded', 'b');
  await record('charged');
  await record('reserved', 'c');
  expect(await summary()).toMatchObject({ balance: 240, history: [{ status: 'charged' }] });
});

it('restores the original balance on failure, allows a fresh retry and survives an interrupted reservation', async () => {
  await record('reserved', 'a', 'exam', 'exam_marking');
  await record('refunded', 'a', 'exam', 'exam_marking');
  await record('reserved', 'a', 'exam', 'exam_marking');
  expect(await summary()).toMatchObject({ balance: 250, history: [{ status: 'refunded' }] });
  await record('reserved', 'b', 'exam', 'exam_marking');
  await record('charged', 'b', 'exam', 'exam_marking');
  await record('charged', 'a', 'exam', 'exam_marking');
  await record('charged', 'c', 'exam', 'tutoring');
  expect(await summary()).toMatchObject({ balance: 244, history: [{ amount: 1 }, { amount: 5 }] });
});

it('expires orphaned holds, retains the original reservation price, and resets in UTC without rebilling', async () => {
  await record('reserved');
  await db.exec("reset role; update public.examly_credit_attempts set expires_at = now() - interval '1 minute'");
  expect(await summary()).toMatchObject({ balance: 250, history: [{ status: 'refunded' }] });
  await db.exec("reset role; update public.examly_credit_settings set exam_generation = 42");
  await record('charged');
  expect(await summary()).toMatchObject({ balance: 240, prices: { exam_generation: 42 } });
  await db.exec(`reset role; set timezone = 'Asia/Tokyo';
    update public.examly_credit_actions set created_at =
      (date_trunc('month', now() at time zone 'UTC') at time zone 'UTC') - interval '1 second'`);
  await record('charged', 'late');
  expect(await summary()).toMatchObject({ balance: 250, history: [{ amount: 10 }] });
});

it('never gates negative balances and computes the full month independently of the recent history limit', async () => {
  await db.exec(`update public.examly_credit_settings set allowance = 1;
    set role service_role;
    select public.examly_credit_action('${first}', 'practice_marking', i::text, 'a', 'charged') from generate_series(1, 101) i`);
  const snapshot = await summary();
  expect(snapshot.balance).toBe(-100);
  expect(snapshot.history).toHaveLength(100);
  await expect(record('charged', 'a', 'key', 'allowance')).rejects.toThrow(/Invalid credit action/);
  await expect(record('bad')).rejects.toThrow(/Invalid credit action/);
});
