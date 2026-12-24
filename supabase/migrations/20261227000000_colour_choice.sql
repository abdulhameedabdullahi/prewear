-- Colour palette and "Suggest a colour".
-- designs.allow_suggestions: shoppers may suggest a colour the design isn't offered in (on by default).
alter table designs add column if not exists allow_suggestions boolean not null default true;
comment on column designs.allow_suggestions is 'Shoppers may suggest colours this design is not offered in.';

-- "This is the colour I'd buy": reactions.colour is the offered colourway's name (null for a
-- suggested colour); colour_hex is the colour itself; colour_suggested says it wasn't offered.
alter table reactions
  add column if not exists colour_hex text check (colour_hex ~ '^#[0-9a-f]{6}$'),
  add column if not exists colour_suggested boolean not null default false;
comment on column reactions.colour_hex is 'The colour the shopper marked as the one they would buy.';
comment on column reactions.colour_suggested is 'That colour is one the shopper suggested, not one offered.';

-- The same choice, copied onto the deposit.
alter table preorders
  add column if not exists colour_hex text check (colour_hex ~ '^#[0-9a-f]{6}$'),
  add column if not exists colour_suggested boolean not null default false;
comment on column preorders.colour_hex is 'The colour the shopper chose for this reservation.';
comment on column preorders.colour_suggested is 'A colour the shopper suggested (not offered yet).';
