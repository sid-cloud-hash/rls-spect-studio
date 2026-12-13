-- Notely policies. Each mistake below is deliberate and is explained in the
-- sample client report (docs/sample-report/notely-client-report.html).

-- profiles: readable by everyone (fine for public profiles), owner edits own row.
alter table public.profiles enable row level security;
create policy "Profiles are public" on public.profiles
  for select using (true);
create policy "Users edit own profile" on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- notes: reads are scoped, but writes are not.
alter table public.notes enable row level security;
create policy "Owners read notes" on public.notes
  for select to authenticated
  using (owner_id = auth.uid());
create policy "Signed-in users add notes" on public.notes
  for insert to authenticated
  with check (true);
create policy "Anyone signed in can edit notes" on public.notes
  for update to authenticated
  using (true);
create policy "Owners delete notes" on public.notes
  for delete
  using (owner_id = auth.uid());

-- invoices: row level security was never enabled.

-- team_members: admin check trusts user-editable metadata.
alter table public.team_members enable row level security;
create policy "Members see their teams" on public.team_members
  for select to authenticated
  using (user_id = auth.uid());
create policy "Admins manage members" on public.team_members
  for all to authenticated
  using ((auth.jwt() -> 'user_metadata' ->> 'role') = 'admin');

-- feedback: anyone may leave feedback (intended), with no limits on the row.
alter table public.feedback enable row level security;
create policy "Anyone can send feedback" on public.feedback
  for insert to anon, authenticated
  with check (true);

-- audit_events: RLS on, but no policies at all.
alter table public.audit_events enable row level security;

-- Mistake: a public view without security_invoker runs with its owner's rights,
-- so every note title is readable through the API despite the policies above.
create view public.recent_notes as
  select n.id, n.title, p.display_name, n.created_at
  from public.notes n
  join public.profiles p on p.id = n.owner_id
  order by n.created_at desc;
