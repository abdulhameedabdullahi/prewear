-- Clothsy integration, done properly: a server-side start queue (12 starts per minute per
-- account), our own idempotency key per shopper click, error handling per code, and latency per
-- stage. Row-level security is unchanged (tryons stay service-role only).

-- The 'queued' status is added by 20261225005000_tryon_queued_status.sql: a new enum value
-- can't be used in the transaction that adds it.

alter table tryons
  add column if not exists idempotency_key text,
  add column if not exists attempts int not null default 0,
  add column if not exists queued_at timestamptz,
  add column if not exists claimed_at timestamptz,
  add column if not exists not_before timestamptz,
  add column if not exists error_code text,
  add column if not exists timings jsonb not null default '{}'::jsonb;
comment on column tryons.idempotency_key is 'Sent to Clothsy as Idempotency-Key; one per shopper click and design, reused on every retry.';
comment on column tryons.timings is 'Epoch ms per stage: submitted, uploaded, checked, requested, accepted, first_poll, ready, downloaded, post_checked, shown.';
create index if not exists tryons_queue on tryons (queued_at) where status = 'queued';

-- Upload each image to Clothsy once: their image ids last 24 hours.
alter table photos
  add column if not exists clothsy_image_id text,
  add column if not exists clothsy_image_at timestamptz,
  add column if not exists timings jsonb not null default '{}'::jsonb;
alter table designs
  add column if not exists clothsy_image_id text,
  add column if not exists clothsy_image_at timestamptz,
  add column if not exists tryon_blocked_reason text;
comment on column designs.tryon_blocked_reason is 'Set when Clothsy rejects the garment image (GARMENT_REJECTED): the design is shown without try-on until the image is replaced.';

-- Every start sent to Clothsy, to keep under its per-minute limit.
create table if not exists tryon_starts (
  id bigint generated always as identity primary key,
  tryon_id uuid references tryons(id) on delete set null,
  at timestamptz not null default now()
);
create index if not exists tryon_starts_at on tryon_starts (at);
alter table tryon_starts enable row level security; -- no policies: service role only

-- Claim queued try-ons to start now, never more than max_per_minute in any rolling minute.
-- The advisory lock makes concurrent callers take turns, so two polls can't both use the last slot.
-- A claim that was never completed (the request died) is reclaimable after stale_seconds.
create or replace function claim_tryon_starts(max_per_minute int, batch int, stale_seconds int default 120)
returns setof uuid
language plpgsql security definer set search_path = public as $$
declare
  used int;
  slots int;
begin
  perform pg_advisory_xact_lock(hashtext('prewear.tryon_queue'));
  delete from tryon_starts where at < now() - interval '1 hour';
  select count(*) into used from tryon_starts where at > now() - interval '60 seconds';
  slots := least(batch, max_per_minute - used);
  if slots <= 0 then return; end if;
  return query
    with picked as (
      select t.id from tryons t
      where t.status = 'queued'
        and (t.claimed_at is null or t.claimed_at < now() - make_interval(secs => stale_seconds))
        and (t.not_before is null or t.not_before <= now())
      order by t.queued_at
      limit slots
      for update skip locked
    ), claimed as (
      update tryons t set claimed_at = now(), attempts = t.attempts + 1
      from picked where t.id = picked.id
      returning t.id
    ), logged as (
      insert into tryon_starts (tryon_id) select id from claimed returning tryon_id
    )
    select tryon_id from logged;
end $$;
revoke all on function claim_tryon_starts(int, int, int) from public, anon, authenticated;

-- Merge stage timestamps without overwriting ones another request just wrote.
-- Only sets a stage that isn't recorded yet, so "first poll" stays the first.
create or replace function tryon_mark(tryon uuid, patch jsonb)
returns void language sql security definer set search_path = public as $$
  update tryons set timings = patch || timings where id = tryon;
$$;
revoke all on function tryon_mark(uuid, jsonb) from public, anon, authenticated;
