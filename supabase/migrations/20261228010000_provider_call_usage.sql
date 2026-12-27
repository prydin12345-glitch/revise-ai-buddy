-- One row per gateway attempt, even on HTTP/transport failure. Independent of
-- test credits, action outcomes, technical quotas and legacy usage estimates.
create table public.provider_call_usage (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id uuid references auth.users(id) on delete set null,
  feature text not null,
  operation_id uuid,
  run_id uuid not null,
  call_index integer not null check (call_index > 0),
  purpose text,
  attempt integer check (attempt > 0),
  requested_model text,
  served_model text,
  outcome text not null check (outcome in (
    'success','http_error','transport_error','aborted','provider_error','malformed','interrupted'
  )),
  http_status smallint,
  duration_ms integer not null check (duration_ms >= 0),
  input_tokens bigint check (input_tokens >= 0),
  output_tokens bigint check (output_tokens >= 0),
  cached_input_tokens bigint check (cached_input_tokens >= 0),
  reported_cost numeric check (reported_cost >= 0),
  cost_unit text,
  check ((reported_cost is null) = (cost_unit is null)),
  unique (run_id, call_index)
);
create index provider_call_usage_operation_idx on public.provider_call_usage (user_id, operation_id, created_at);
comment on column public.provider_call_usage.reported_cost is
  'Only an amount returned by the gateway. NULL means unreported. Aggregate by cost_unit, never as student credits.';
alter table public.provider_call_usage enable row level security;
revoke all on public.provider_call_usage from public, anon, authenticated, service_role;
grant insert, select on public.provider_call_usage to service_role;
