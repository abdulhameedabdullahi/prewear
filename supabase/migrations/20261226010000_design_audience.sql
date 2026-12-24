-- Who a design is for. Shoppers can filter the campaign to their own audience, so they don't
-- spend try-ons on designs not meant for them; the audience also goes into the title sent to the
-- try-on service, to help it place the garment. Existing designs become 'unisex' (shown to all).
alter table designs
  add column if not exists audience text not null default 'unisex'
  check (audience in ('women', 'men', 'unisex'));
comment on column designs.audience is 'women | men | unisex. Unisex designs show under every filter.';
