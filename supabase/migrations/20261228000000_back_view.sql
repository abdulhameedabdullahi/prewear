-- A real back view: an optional photo of the back of the garment, and the shopper's back photo.
-- Each back view is a real try-on (its own row, its own credit), told apart by `side`.

alter table designs
  add column if not exists back_image_path text,
  -- Clothsy's id for the uploaded back image (kept 24 h there), like clothsy_image_id.
  add column if not exists clothsy_back_image_id text,
  add column if not exists clothsy_back_image_at timestamptz;

alter table photos
  add column if not exists side text not null default 'front' check (side in ('front', 'back'));

alter table tryons
  add column if not exists side text not null default 'front' check (side in ('front', 'back'));

create index if not exists photos_shopper_side_idx on photos (shopper_id, side, created_at desc);
