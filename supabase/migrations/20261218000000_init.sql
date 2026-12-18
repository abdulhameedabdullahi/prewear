-- PreWear initial schema (PRD "Data model").
-- Every table has row-level security. Designers read only their own campaigns.
-- Customer-side tables are written only by the server (service role); the
-- anonymous shopper never talks to Supabase directly.

create extension if not exists "pgcrypto";

-- ---------------------------------------------------------------- enums
create type campaign_status as enum ('draft', 'live', 'closed');
create type tryon_status    as enum ('pending', 'done', 'failed');
create type reaction_choice as enum ('buy', 'maybe', 'no');
create type preorder_status as enum ('pending', 'paid', 'refunded', 'failed');
create type design_status   as enum ('active', 'producing', 'cancelled');

-- ---------------------------------------------------------------- designers
create table designers (
  id              uuid primary key references auth.users(id) on delete cascade,
  email           text not null unique,
  brand_name      text,
  whatsapp_number text,
  created_at      timestamptz not null default now()
);

-- Create a designer row when someone signs in with a magic link for the first time.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.designers (id, email) values (new.id, new.email)
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- campaigns
create table campaigns (
  id                   uuid primary key default gen_random_uuid(),
  designer_id          uuid not null references designers(id) on delete cascade,
  slug                 text not null unique check (slug ~ '^[a-z0-9-]{3,64}$'),
  title                text not null,
  brand_name           text not null,
  status               campaign_status not null default 'draft',
  closes_at            timestamptz not null,
  closed_at            timestamptz,
  deposit_pct          int not null default 20 check (deposit_pct between 5 and 100),
  photo_retention_days int not null default 7 check (photo_retention_days between 1 and 30),
  tryon_cap            int not null default 50 check (tryon_cap >= 0),
  is_demo              boolean not null default false,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create index on campaigns (designer_id);

-- ---------------------------------------------------------------- designs
create table designs (
  id                 uuid primary key default gen_random_uuid(),
  campaign_id        uuid not null references campaigns(id) on delete cascade,
  position           int not null default 0,
  title              text not null check (char_length(title) <= 120),
  description        text,
  price_ngn          int not null check (price_ngn > 0),
  garment_image_path text,
  colourways         text[] not null default '{}',
  sizes              text[] not null default '{}',
  allows_custom      boolean not null default false,
  threshold          int not null default 10 check (threshold > 0),
  status             design_status not null default 'active',
  created_at         timestamptz not null default now()
);
create index on designs (campaign_id);

-- ---------------------------------------------------------------- shoppers (anonymous)
create table shoppers (
  id                 uuid primary key default gen_random_uuid(),
  campaign_id        uuid not null references campaigns(id) on delete cascade,
  session_token_hash text not null unique,
  name               text,
  phone              text,
  email              text,
  created_at         timestamptz not null default now()
);
create index on shoppers (campaign_id);

create table consents (
  id                   uuid primary key default gen_random_uuid(),
  shopper_id           uuid not null references shoppers(id) on delete cascade,
  consent_text_version text not null,
  age_confirmed        boolean not null check (age_confirmed),
  ip_hash              text,
  created_at           timestamptz not null default now()
);

create table photos (
  id           uuid primary key default gen_random_uuid(),
  shopper_id   uuid not null references shoppers(id) on delete cascade,
  storage_path text not null,
  sha256       text not null,
  created_at   timestamptz not null default now(),
  deleted_at   timestamptz
);
create index on photos (sha256);

create table tryons (
  id          uuid primary key default gen_random_uuid(),
  photo_id    uuid not null references photos(id) on delete cascade,
  photo_hash  text not null,
  design_id   uuid not null references designs(id) on delete cascade,
  clothsy_id  text,
  status      tryon_status not null default 'pending',
  result_path text,
  error       text,
  latency_ms  int,
  created_at  timestamptz not null default now(),
  finished_at timestamptz
);
-- F11 cache key: one try-on per (photo hash, design) that is not failed.
create unique index tryons_cache_key on tryons (photo_hash, design_id) where status <> 'failed';

create table link_opens (
  id          bigint generated always as identity primary key,
  campaign_id uuid not null references campaigns(id) on delete cascade,
  created_at  timestamptz not null default now()
);
create index on link_opens (campaign_id);

create table reactions (
  id           uuid primary key default gen_random_uuid(),
  shopper_id   uuid not null references shoppers(id) on delete cascade,
  design_id    uuid not null references designs(id) on delete cascade,
  choice       reaction_choice not null,
  colour       text,
  size         text,
  measurements jsonb,
  updated_at   timestamptz not null default now(),
  unique (shopper_id, design_id)
);

create table preorders (
  id                 uuid primary key default gen_random_uuid(),
  shopper_id         uuid not null references shoppers(id) on delete cascade,
  design_id          uuid not null references designs(id) on delete cascade,
  amount_ngn         int not null check (amount_ngn > 0),
  colour             text,
  size               text,
  measurements       jsonb,
  paystack_reference text not null unique,
  status             preorder_status not null default 'pending',
  paid_at            timestamptz,
  refunded_at        timestamptz,
  created_at         timestamptz not null default now()
);
create index on preorders (design_id);

create table credit_ledger (
  id         bigint generated always as identity primary key,
  tryon_id   uuid references tryons(id) on delete set null,
  credits    int not null,
  reason     text not null,
  created_at timestamptz not null default now()
);

create table audit_log (
  id         bigint generated always as identity primary key,
  actor      text not null,
  action     text not null,
  entity     text not null,
  entity_id  text,
  meta       jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- RLS
alter table designers     enable row level security;
alter table campaigns     enable row level security;
alter table designs       enable row level security;
alter table shoppers      enable row level security;
alter table consents      enable row level security;
alter table photos        enable row level security;
alter table tryons        enable row level security;
alter table link_opens    enable row level security;
alter table reactions     enable row level security;
alter table preorders     enable row level security;
alter table credit_ledger enable row level security;
alter table audit_log     enable row level security;

create policy "designer reads self"   on designers for select using (id = auth.uid());
create policy "designer updates self" on designers for update using (id = auth.uid());

create policy "designer owns campaigns" on campaigns for all
  using (designer_id = auth.uid()) with check (designer_id = auth.uid());

create policy "designer owns designs" on designs for all
  using (exists (select 1 from campaigns c where c.id = campaign_id and c.designer_id = auth.uid()))
  with check (exists (select 1 from campaigns c where c.id = campaign_id and c.designer_id = auth.uid()));

-- Designers may read reactions and pre-orders for their own designs (aggregates + fulfilment).
-- They never get a policy on photos or tryons, so they can never see customer photos.
create policy "designer reads reactions" on reactions for select
  using (exists (select 1 from designs d join campaigns c on c.id = d.campaign_id
                 where d.id = design_id and c.designer_id = auth.uid()));
create policy "designer reads preorders" on preorders for select
  using (exists (select 1 from designs d join campaigns c on c.id = d.campaign_id
                 where d.id = design_id and c.designer_id = auth.uid()));
create policy "designer reads shoppers with preorders" on shoppers for select
  using (exists (select 1 from campaigns c where c.id = campaign_id and c.designer_id = auth.uid()));
create policy "designer reads link opens" on link_opens for select
  using (exists (select 1 from campaigns c where c.id = campaign_id and c.designer_id = auth.uid()));

-- consents, photos, tryons, credit_ledger, audit_log: no policies => service role only.

-- ---------------------------------------------------------------- storage
insert into storage.buckets (id, name, public)
values ('garments', 'garments', false),
       ('shopper-photos', 'shopper-photos', false),
       ('tryon-results', 'tryon-results', false)
on conflict (id) do nothing;

-- Designers upload garment images into garments/<designer_id>/...
create policy "designer writes own garments" on storage.objects for insert to authenticated
  with check (bucket_id = 'garments' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "designer reads own garments" on storage.objects for select to authenticated
  using (bucket_id = 'garments' and (storage.foldername(name))[1] = auth.uid()::text);
-- shopper-photos and tryon-results: service role only (signed URLs, 10 min).

-- ---------------------------------------------------------------- helpers
create view credit_usage as
  select coalesce(sum(credits), 0)::int as used from credit_ledger;
revoke all on credit_usage from anon, authenticated;
