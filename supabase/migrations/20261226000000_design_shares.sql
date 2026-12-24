-- "Save" and "Share" on a try-on result. Only the event is recorded, never the image: the image
-- is built on the shopper's phone and goes where they send it. One row per shopper, design and
-- kind, so the dashboard counts shoppers ("Shared by shoppers: N") and never shows who.
create table if not exists design_shares (
  shopper_id uuid not null references shoppers(id) on delete cascade,
  design_id  uuid not null references designs(id) on delete cascade,
  kind       text not null check (kind in ('shared', 'saved')),
  at         timestamptz not null default now(),
  primary key (shopper_id, design_id, kind)
);
create index if not exists design_shares_design on design_shares (design_id);
alter table design_shares enable row level security; -- no policies: service role only
