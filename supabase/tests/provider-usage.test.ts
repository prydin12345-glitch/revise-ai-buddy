// @vitest-environment node
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { expect, it, vi } from 'vitest';
import { providerFetch } from '../functions/_shared/provider-usage';

const id = '10000000-0000-0000-0000-000000000001';
const body = JSON.stringify({ model: 'requested/flash', messages: [{ content: 'private' }] });
function fixture(...replies: (Response | Error)[]) {
  const rows: any[] = [];
  const db = { from(table: string) {
    if (table !== 'provider_call_usage') throw Error('Wrong ledger');
    return { insert(row: any) { rows.push(row); return { error: null }; } };
  }};
  const send = providerFetch(db, id, 'unit-test', id, async () => {
    const reply = replies.shift();
    if (!reply || reply instanceof Error) throw reply;
    return reply;
  });
  return { send, rows };
}

it('records one metadata-only receipt for each failure, retry and fallback, without charging students', async () => {
  const failed = new Error('private transport details');
  const result = {
    model: 'other/served-v2', choices: [{ message: { content: 'private output' } }],
    usage: { prompt_tokens: 150, completion_tokens: 12, prompt_tokens_details: { cached_tokens: 80 }, cost_usd: 0.016 },
  };
  const { send, rows } = fixture(failed, Response.json({ error: 'private', usage: { cost: 0 } }, { status: 429 }), Response.json(result));
  await expect(send.forPurpose('batch', 1)('offline', { body })).rejects.toBe(failed);
  expect((await send.forPurpose('batch', 2)('offline', { body })).status).toBe(429);
  expect(await (await send.forPurpose('batch', 3)('offline', { body })).json()).toEqual(result);
  expect(rows).toHaveLength(3);
  expect(new Set(rows.map(r => r.run_id))).toEqual(new Set([expect.any(String)]));
  expect(rows[0]).toMatchObject({ call_index: 1, attempt: 1, outcome: 'transport_error', requested_model: 'requested/flash' });
  expect(rows[0].input_tokens).toBeUndefined();
  expect(rows[0].reported_cost).toBeUndefined();
  expect(rows[1]).toMatchObject({ call_index: 2, attempt: 2, outcome: 'http_error', http_status: 429, reported_cost: 0, cost_unit: 'provider_units' });
  expect(rows[2]).toMatchObject({ call_index: 3, operation_id: id, attempt: 3, purpose: 'batch', outcome: 'success',
    served_model: result.model, input_tokens: 150, output_tokens: 12, cached_input_tokens: 80, reported_cost: 0.016, cost_unit: 'USD' });
  expect(JSON.stringify(rows)).not.toContain('private');
});

it('tracks streamed usage across chunks exactly once and forwards bytes unchanged', async () => {
  const stream = [
    'data: {"model":"gateway-v3","choices":[{"delta":{"content":"private ☀"}}]}\n\n',
    'data: {"choices":[{"finish_reason":"stop"}]}\n\n',
    'data: {"choices":[],"usage":{"input_tokens":120,"output_tokens":5,"input_tokens_details":{"cached_tokens":9},"cost":0.1,"currency":"USD"}}\n\n',
    'data: [DONE]\r\n\r\n',
  ].join('');
  const bytes = new TextEncoder().encode(stream);
  const { send, rows } = fixture(new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < bytes.length; i += 7) controller.enqueue(bytes.slice(i, i + 7));
      controller.close();
    },
  }), { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } }));
  expect(await (await send('offline', { body })).text()).toBe(stream);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ served_model: 'gateway-v3', input_tokens: 120, output_tokens: 5,
    cached_input_tokens: 9, reported_cost: 0.1, cost_unit: 'USD', outcome: 'success' });
  expect(JSON.stringify(rows)).not.toContain('private');
});

it('distinguishes incomplete streams, gateway errors and missing or malformed usage from zero', async () => {
  const headers = { 'content-type': 'text/event-stream' };
  const { send, rows } = fixture(new Response('data: {"choices":[]}\n\n', { headers }),
    new Response('data: {"error":"private"}\n\ndata: [DONE]\n\n', { headers }),
    Response.json({ choices: [{}], usage: { input_tokens: -3, completion_tokens: false } }),
    new Response('bad json'));
  for (let i = 0; i < 4; i++) await (await send('offline', { body })).text();
  expect(rows.map(r => r.outcome)).toEqual(['interrupted', 'provider_error', 'success', 'malformed']);
  for (const row of rows) {
    expect(row.served_model).toBeUndefined();
    expect(row.output_tokens).toBeUndefined();
    expect(row.input_tokens).toBeUndefined();
    expect(row.reported_cost).toBeUndefined();
  }
});

it('propagates cancellation and leaves a usable provider response if telemetry fails', async () => {
  const cancel = vi.fn();
  const { send, rows } = fixture(new Response(new ReadableStream({ cancel }), { headers: { 'content-type': 'text/event-stream' } }));
  await (await send('offline')).body!.cancel();
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(rows.map(r => r.outcome)).toEqual(['interrupted']);
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const fetcher = providerFetch({}, id, 'operation', id, async () => Response.json({ choices: [1] }));
    expect(await (await fetcher('offline')).json()).toEqual({ choices: [1] });
  } finally { log.mockRestore(); }
});

it('allows only server inserts and prevents duplicate receipts for a single gateway call', async () => {
  const db = new PGlite();
  try {
    await db.exec('create schema auth; create role authenticated; create role anon; create role service_role bypassrls; create table auth.users(id uuid primary key)');
    await db.exec(readFileSync('supabase/migrations/20261228010000_provider_call_usage.sql', 'utf8'));
    await db.exec('set role service_role');
    const insert = "insert into public.provider_call_usage (feature,run_id,call_index,outcome,duration_ms) values ('batch',$1,1,'http_error',5)";
    await db.query(insert, [id]);
    await expect(db.query(insert, [id])).rejects.toThrow(/duplicate/i);
    await db.exec('set role authenticated');
    await expect(db.query(insert, [id])).rejects.toThrow(/permission denied/i);
    await expect(db.query('select * from public.provider_call_usage')).rejects.toThrow(/permission denied/i);
  } finally { await db.close(); }
}, 30000);
