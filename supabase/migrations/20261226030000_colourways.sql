-- "Change the colour on the spot". Each colourway gets a colour (hex) for the on-phone colour
-- preview and, optionally, a real photo of the cloth in that colour. designs.colourways stays the
-- list of names (deposits and reactions store a name); colour_details adds, per name:
--   [{ "name": "Emerald", "hex": "#1f6b4f", "photo_path": "<designer>/<campaign>/colours/<uuid>.jpg" | null }]
-- patterned: a multi-colour print, so the preview says it is only a rough guide.
alter table designs
  add column if not exists colour_details jsonb not null default '[]'::jsonb,
  add column if not exists patterned boolean not null default false;
comment on column designs.colour_details is 'Per colourway name: hex for the colour preview, optional real photo path.';
comment on column designs.patterned is 'Multi-colour print: the colour preview is only a rough guide.';

-- The colourways a shopper previewed on themselves (the one they chose is reactions.colour).
alter table reactions add column if not exists colours_viewed text[] not null default '{}';
comment on column reactions.colours_viewed is 'Colourway names this shopper previewed on their own try-on.';
