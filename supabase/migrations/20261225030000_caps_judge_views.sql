-- Phase 5: caps, abuse limits, judge mode, exposure.

-- Which IP started a try-on (salted hash, never the address), for the per-IP hourly cap; and
-- whether it was started in judge mode.
alter table tryons add column if not exists ip_hash text;
alter table tryons add column if not exists judge boolean not null default false;
create index if not exists tryons_ip_recent on tryons (ip_hash, created_at) where ip_hash is not null;

-- Perceptual hash (dHash, 16 hex digits) of the photo, for the same-shopper near-duplicate cache.
alter table photos add column if not exists dhash text;

-- Judge mode: set when the shopper's session entered the right code. Lifts the per-shopper caps
-- for this session (shopper row) only.
alter table shoppers add column if not exists judge_at timestamptz;

-- Exposure: which shoppers saw each design (rated it before the try-on, or opened it after).
create table if not exists design_views (
  shopper_id uuid not null references shoppers(id) on delete cascade,
  design_id  uuid not null references designs(id) on delete cascade,
  seen_at    timestamptz not null default now(),
  primary key (shopper_id, design_id)
);
create index if not exists design_views_design on design_views (design_id);
alter table design_views enable row level security;
