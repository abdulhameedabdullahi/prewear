-- "Sample vs. you": the shopper's answer from the designer's sample photo, before any try-on.
-- One reactions row per shopper per design: created at the "before" step, completed by the
-- existing after-try-on reaction (choice). So choice may now be empty until then.
-- Row-level security is unchanged: shoppers never touch this table directly.
alter table reactions alter column choice drop not null;
alter table reactions
  add column if not exists before_choice text check (before_choice in ('yes', 'maybe', 'no')),
  add column if not exists before_at timestamptz;
comment on column reactions.before_choice is 'Answer to "From this photo, would you buy it?" before the try-on; null = skipped.';
comment on column reactions.before_at is 'When the before step was answered or skipped. Set once; never shown to the shopper again.';
