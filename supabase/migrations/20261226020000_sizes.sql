-- Sizes. The shopper may say the size they usually wear (optional, from the designer's own size
-- list). It is never guessed from the photo, and no body measurement is taken from any image.
-- The designer gives the size the physical sample was made in, so the dashboard can say when
-- demand sits away from it. Row-level security is unchanged.
alter table shoppers add column if not exists usual_size text check (char_length(usual_size) <= 20);
comment on column shoppers.usual_size is 'The size the shopper says they usually wear (asked, optional). Never inferred from a photo.';

alter table designs add column if not exists sample_size text check (char_length(sample_size) <= 20);
comment on column designs.sample_size is 'The size the physical sample was made in; one of designs.sizes.';
