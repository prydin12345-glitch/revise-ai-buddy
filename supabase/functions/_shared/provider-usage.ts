/** Provider accounting is per outbound call. Never infer usage from a
 * student's price, a requested model, text length or a failed HTTP response. */
type Outcome = 'success' | 'http_error' | 'transport_error' | 'aborted' | 'provider_error' | 'malformed' | 'interrupted';
type CallData = {
  served_model?: string;
  input_tokens?: number;
  output_tokens?: number;
  cached_input_tokens?: number;
  reported_cost?: number;
  cost_unit?: string;
};

const count = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
const model = (value: unknown) => typeof value === 'string' && /^[\w./:+-]{1,160}$/.test(value) ? value : undefined;

function captureProviderFields(fields: CallData, data: any) {
  fields.served_model = model(data?.model ?? data?.modelVersion) ?? fields.served_model;
  const u = data?.usage ?? data?.usageMetadata;
  if (!u) return;
  fields.input_tokens = count(u.prompt_tokens ?? u.input_tokens ?? u.promptTokenCount) ?? fields.input_tokens;
  fields.output_tokens = count(u.completion_tokens ?? u.output_tokens ?? u.candidatesTokenCount) ?? fields.output_tokens;
  fields.cached_input_tokens = count(u.prompt_tokens_details?.cached_tokens ?? u.input_tokens_details?.cached_tokens
    ?? u.cached_tokens ?? u.cache_read_input_tokens ?? u.cachedContentTokenCount) ?? fields.cached_input_tokens;
  const usd = u.cost_usd ?? data.cost_usd;
  const amount = usd ?? u.cost ?? data.cost;
  if (typeof amount === 'number' && Number.isFinite(amount) && amount >= 0) {
    fields.reported_cost = amount;
    const currency = u.currency ?? data.currency;
    fields.cost_unit = usd != null ? 'USD'
      : typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? currency : 'provider_units';
  }
}

// Observe the SSE stream as the application reads it. No parallel consumer
// buffering a second full response or keeping a cancelled provider call alive.
function observeStream(response: Response, fields: CallData, finish: (outcome: Outcome) => Promise<void>) {
  const reader = response.body!.getReader();
  const decoder = new TextDecoder();
  let buffer = '', complete = false, failure: Outcome | undefined;
  function event(line: string) {
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (payload === '[DONE]') { complete = true; return; }
    try {
      const frame = JSON.parse(payload);
      captureProviderFields(fields, frame);
      if (frame?.error) failure = 'provider_error';
      if (frame?.choices?.[0]?.finish_reason) complete = true;
    } catch { failure = 'malformed'; }
  }
  return new Response(new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await reader.read();
        const lines = (buffer + decoder.decode(value, { stream: !done })).split('\n');
        buffer = done ? '' : lines.pop()!;
        if (buffer.length > 256_000) { buffer = ''; failure = 'malformed'; }
        for (const line of lines) event(line);
        if (done || lines.some(line => /^data:\s*\[DONE\]\s*$/.test(line))) {
          await finish(failure ?? (complete ? 'success' : 'interrupted'));
        }
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (error) {
        await finish('interrupted');
        controller.error(error);
      }
    },
    async cancel(reason) {
      await finish('interrupted');
      await reader.cancel(reason);
    },
  }), response);
}

async function recordJson(response: Response, fields: CallData, finish: (outcome: Outcome) => Promise<void>) {
  let outcome: Outcome = response.ok ? 'success' : 'http_error';
  try {
    const data = await response.json();
    captureProviderFields(fields, data);
    if (response.ok && data?.error) outcome = 'provider_error';
    else if (response.ok && !Array.isArray(data?.choices)) outcome = 'malformed';
  } catch {
    if (response.ok) outcome = 'malformed';
  }
  await finish(outcome);
}

/** One instance per authenticated operation/worker. Group retries with a
 * server-defined label and attempt number where the caller knows them. */
export function providerFetch(
  db: any, userId: string | null, feature: string, operationId?: unknown, transport: typeof fetch = fetch,
  receipt?: (data: CallData & { duration_ms: number; requested_model?: string }) => Promise<void>,
) {
  const runId = globalThis.crypto?.randomUUID?.();
  let index = 0;
  const forPurpose = (purpose?: string, attempt?: number): typeof fetch => async (url, init) => {
    const callIndex = ++index;
    const start = Date.now();
    const fields: CallData = {};
    let requested: string | undefined, status: number | undefined, saved = false;
    try { if (typeof init?.body === 'string') requested = model(JSON.parse(init.body)?.model); }
    catch { /* Telemetry cannot change the request. */ }
    async function finish(outcome: Outcome) {
      if (saved) return;
      saved = true;
      const duration_ms = Math.max(0, Date.now() - start);
      try {
        const { error } = await db.from('provider_call_usage').insert({
          user_id: userId, feature, run_id: runId, call_index: callIndex,
          operation_id: typeof operationId === 'string' && /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(operationId)
            ? operationId : null,
          requested_model: requested, purpose, attempt, outcome, http_status: status,
          duration_ms, ...fields,
        });
        if (error) console.error('Provider usage unavailable', feature, error.code);
      } catch { console.error('Provider usage unavailable', feature); }
      try { await receipt?.({ ...fields, duration_ms, requested_model: requested }); }
      catch { console.error('Usage summary unavailable', feature); }
    }
    let response: Response;
    try {
      response = await transport(url, init);
    } catch (error) {
      await finish(init?.signal?.aborted ? 'aborted' : 'transport_error');
      throw error;
    }
    status = response.status;
    try {
      if (response.ok && response.body && /^text\/event-stream\b/i.test(response.headers.get('Content-Type') ?? '')) {
        return observeStream(response, fields, finish);
      }
      // Keep the caller's original response and its provider deadline intact.
      const record = recordJson(response.clone(), fields, finish);
      const runtime = (globalThis as any).EdgeRuntime;
      if (runtime?.waitUntil) runtime.waitUntil(record);
      else await record;
    } catch { await finish(response.ok ? 'malformed' : 'http_error'); }
    return response;
  };
  return Object.assign(forPurpose(), { forPurpose });
}
