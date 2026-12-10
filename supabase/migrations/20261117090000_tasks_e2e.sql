-- Disposable local harness for RLSpect Studio's pgTAP end-to-end check.
-- This migration exists only for a throwaway `supabase start` database. It is
-- never meant for a hosted project and contains no seed data.

create table public.tasks (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  done boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.tasks enable row level security;

create policy tasks_select_own on public.tasks
  for select to authenticated
  using (owner_id = auth.uid());

create policy tasks_insert_own on public.tasks
  for insert to authenticated
  with check (owner_id = auth.uid());

create policy tasks_update_own on public.tasks
  for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

create policy tasks_delete_own on public.tasks
  for delete to authenticated
  using (owner_id = auth.uid());

grant select, insert, update, delete on table public.tasks to authenticated;

-- Explicit anon grants so the anon deny checks can only pass through RLS (no anon
-- policy exists, so RLS denies by default), never through a missing privilege.
grant select, insert on table public.tasks to anon;
