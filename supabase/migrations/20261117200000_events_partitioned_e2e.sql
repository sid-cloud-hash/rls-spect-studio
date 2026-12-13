-- Disposable E2E fixture: a partitioned table with one hash partition.
-- The generated pgTAP pack must preflight the parent and its descendant leaf.
create table public.events (
  id uuid primary key,
  owner_id uuid not null references auth.users (id) on delete cascade,
  happened_at timestamptz not null
) partition by hash (id);

create table public.events_p0 partition of public.events
  for values with (modulus 1, remainder 0);

alter table public.events enable row level security;

create policy events_select_own on public.events for select to authenticated
  using (owner_id = auth.uid());

create policy events_insert_own on public.events for insert to authenticated
  with check (owner_id = auth.uid());

grant select, insert on table public.events to authenticated;
