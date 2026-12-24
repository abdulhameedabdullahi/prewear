-- Verdict rules v2: the designer's own production numbers replace the single "threshold".
-- target = max(min_order_pieces, break_even_pieces). Row-level security is unchanged.
alter table designs
  add column if not exists min_order_pieces int check (min_order_pieces > 0),
  add column if not exists break_even_pieces int check (break_even_pieces > 0),
  add column if not exists money_needed_ngn int check (money_needed_ngn >= 0);
comment on column designs.min_order_pieces is 'Smallest run the tailor or manufacturer will make, in pieces.';
comment on column designs.break_even_pieces is 'Pieces the designer must sell to cover costs.';
comment on column designs.money_needed_ngn is 'Optional: money needed before production can start (naira). Used only for the cash gap.';

do $$ begin
  if exists (select 1 from information_schema.columns where table_name = 'designs' and column_name = 'threshold') then
    update designs set min_order_pieces = coalesce(min_order_pieces, threshold), break_even_pieces = coalesce(break_even_pieces, threshold);
    alter table designs drop column threshold;
  end if;
end $$;
alter table designs alter column min_order_pieces set default 10, alter column min_order_pieces set not null;
alter table designs alter column break_even_pieces set default 10, alter column break_even_pieces set not null;

-- A shopper can reserve more than one piece; commitments are counted in pieces.
alter table preorders add column if not exists quantity int not null default 1 check (quantity between 1 and 20);

-- Deposit pace is measured from when the campaign went live.
alter table campaigns add column if not exists published_at timestamptz;
update campaigns set published_at = created_at where published_at is null and status <> 'draft';
