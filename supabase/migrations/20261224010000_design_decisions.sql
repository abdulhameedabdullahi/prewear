-- MAKE / CHANGE / DROP actions on the demand report. Row-level security is unchanged.

-- DROP: refunds are requested per deposit and confirmed by Paystack's refund.processed webhook.
alter table preorders
  add column if not exists refund_requested_at timestamptz,
  add column if not exists refund_error text;

-- CHANGE: a copy of the design in a new draft campaign, with the verdict reason pinned.
alter table campaigns add column if not exists revised_from uuid references campaigns(id) on delete set null;
alter table designs
  add column if not exists revised_from uuid references designs(id) on delete set null,
  add column if not exists revision_note text;
