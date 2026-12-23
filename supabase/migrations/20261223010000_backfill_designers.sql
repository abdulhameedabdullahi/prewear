-- The on_auth_user_created trigger only fires for sign-ups after it exists. Accounts created
-- before the init migration ran (e.g. signing in while the tables were missing) have no
-- designers row, and creating a campaign then fails on campaigns_designer_id_fkey.
-- Idempotent: safe to run on any database.
insert into public.designers (id, email)
select id, email from auth.users
on conflict (id) do nothing;
