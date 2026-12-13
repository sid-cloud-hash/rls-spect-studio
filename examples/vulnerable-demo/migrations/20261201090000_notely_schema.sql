-- Notely: a FICTIONAL notes app, written to be deliberately vulnerable.
-- It exists only to demonstrate RLSpect Studio's static review and client report.
-- Do not copy these policies into a real project.

create table public.profiles (
  id uuid primary key references auth.users (id),
  display_name text not null,
  avatar_url text
);

create table public.notes (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users (id),
  title text not null,
  body text not null default '',
  created_at timestamptz not null default now()
);

create table public.invoices (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references auth.users (id),
  amount_cents integer not null,
  paid boolean not null default false
);

create table public.team_members (
  team_id uuid not null,
  user_id uuid not null references auth.users (id),
  role text not null default 'member',
  primary key (team_id, user_id)
);

create table public.feedback (
  id bigint generated always as identity primary key,
  contact_email text,
  message text not null
);

create table public.audit_events (
  id bigint generated always as identity primary key,
  actor_id uuid,
  action text not null,
  created_at timestamptz not null default now()
);
