-- A try-on waiting in our start queue, before it is sent to Clothsy. In its own migration:
-- Postgres can't use a new enum value in the transaction that adds it.
alter type tryon_status add value if not exists 'queued';
