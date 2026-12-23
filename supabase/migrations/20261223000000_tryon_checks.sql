-- Try-on verification (lib/tryon/checks.ts).
-- 'suspect': the provider said success, but our checks found the result isn't a real try-on
-- (blank, basically the garment, the shopper photo unchanged, or no person in it). Never shown
-- to the shopper as ready. Like 'done', it occupies the (photo_hash, design_id) cache slot.
alter type tryon_status add value if not exists 'suspect';

-- The checks report: input metrics when the try-on started, the result report when it finished,
-- and what the shopper's browser saw (person found or not). Plus the provider that ran it.
alter table tryons add column if not exists checks jsonb;
comment on column tryons.checks is 'Verification report: {version, provider, input, result, browser}. See lib/tryon/checks.ts.';
