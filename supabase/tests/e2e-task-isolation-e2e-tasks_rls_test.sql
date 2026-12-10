-- RLSpect Studio — generated pgTAP RLS test pack
-- UNEXECUTED. Generated statically; no database was contacted.
-- Local Supabase development database only. Never run against production.
-- Project: E2E tasks
-- Suite: E2E task isolation
-- Inventory imported at: 2026-11-17T00:00:00.000Z
-- Source files: 20261117090000_tasks_e2e.sql
-- Scenario IDs: e2e-case-a, e2e-case-b, e2e-case-c, e2e-case-d, e2e-case-e, e2e-case-f, e2e-case-g, e2e-case-h, e2e-case-i, e2e-case-j
-- Versions: Supabase CLI 3.1.0, pgTAP 1.3.3 (verified 2026-11-17).

begin;

create extension if not exists pgtap with schema extensions;

select plan(10);

-- Fixtures run as the connection role before any role switch. The whole file rolls back.
insert into auth.users (id, email)
values
  ('51c90000-0000-4000-8000-0000000000b1', 'pgtap-user-b@example.invalid'),
  ('8f2a0000-0000-4000-8000-0000000000a1', 'pgtap-user-a@example.invalid')
on conflict (id) do nothing;

insert into "public"."tasks" ("id", "owner_id", "title") values ('4637c8a6-6e4d-474a-86f4-d76376c4d717', '8f2a0000-0000-4000-8000-0000000000a1', 'fixture');

-- Setup, not an assertion: abort the file unless every targeted fixture row exists.
do $rls$
begin
  if not exists (select 1 from "public"."tasks" where "id" = '4637c8a6-6e4d-474a-86f4-d76376c4d717') then
    raise exception '%', 'RLSpect fixture row 4637c8a6-6e4d-474a-86f4-d76376c4d717 is missing from tasks';
  end if;
end
$rls$;

-- User A · Ana Ruiz (user-a)
reset role;
reset request.jwt.claim.sub;
set local role authenticated;
set local request.jwt.claim.sub = '8f2a0000-0000-4000-8000-0000000000a1';

select results_eq(
  $pgtap$select 'rls-ok'::text from "public"."tasks" where "id" = '4637c8a6-6e4d-474a-86f4-d76376c4d717'$pgtap$,
  array['rls-ok'],
  'Scenario e2e-case-a: a permitted SELECT returns the fixture row.'
);

-- User B · Ben Ito (user-b)
reset role;
reset request.jwt.claim.sub;
set local role authenticated;
set local request.jwt.claim.sub = '51c90000-0000-4000-8000-0000000000b1';

select is_empty(
  $pgtap$select 1 from "public"."tasks" where "id" = '4637c8a6-6e4d-474a-86f4-d76376c4d717'$pgtap$,
  'Scenario e2e-case-b: a cross-user denied SELECT reveals no row owned by another user.'
);

-- User A · Ana Ruiz (user-a)
reset role;
reset request.jwt.claim.sub;
set local role authenticated;
set local request.jwt.claim.sub = '8f2a0000-0000-4000-8000-0000000000a1';

select results_eq(
  $pgtap$insert into "public"."tasks" ("id", "owner_id", "title") values ('6dd4388b-2d1e-4e41-82c1-ee282271edaa', '8f2a0000-0000-4000-8000-0000000000a1', 'fixture') returning 1$pgtap$,
  'values (1)',
  'Scenario e2e-case-c: a permitted INSERT writes the owner row (owner_id = current user).'
);

-- User B · Ben Ito (user-b)
reset role;
reset request.jwt.claim.sub;
set local role authenticated;
set local request.jwt.claim.sub = '51c90000-0000-4000-8000-0000000000b1';

select throws_ok(
  $pgtap$insert into "public"."tasks" ("id", "owner_id", "title") values ('72d4406a-21c4-4f44-822c-4f5d327c4fdb', '8f2a0000-0000-4000-8000-0000000000a1', 'fixture')$pgtap$,
  '42501',
  'new row violates row-level security policy for table "tasks"',
  'Scenario e2e-case-d: a cross-user denied INSERT raises the row-level security violation (42501), not a missing GRANT.'
);

-- User A · Ana Ruiz (user-a)
reset role;
reset request.jwt.claim.sub;
set local role authenticated;
set local request.jwt.claim.sub = '8f2a0000-0000-4000-8000-0000000000a1';

select lives_ok(
  $pgtap$do $rls$
declare
  affected integer;
begin
  update "public"."tasks" set "id" = "id" where "id" = '4637c8a6-6e4d-474a-86f4-d76376c4d717';
  get diagnostics affected = row_count;
  if affected <> 1 then
    raise exception 'permitted UPDATE affected % rows, expected 1', affected;
  end if;
  begin
    update "public"."tasks" set "owner_id" = '51c90000-0000-4000-8000-0000000000b1' where "id" = '4637c8a6-6e4d-474a-86f4-d76376c4d717';
  exception when insufficient_privilege then
    if sqlerrm = 'new row violates row-level security policy for table "tasks"' then
      return;
    end if;
    raise;
  end;
  raise exception 'ownership change to another user was not rejected';
end
$rls$
$pgtap$,
  'Scenario e2e-case-e: a permitted UPDATE affects the owner row, and WITH CHECK rejects moving it to another user.'
);

-- User B · Ben Ito (user-b)
reset role;
reset request.jwt.claim.sub;
set local role authenticated;
set local request.jwt.claim.sub = '51c90000-0000-4000-8000-0000000000b1';

select lives_ok(
  $pgtap$do $rls$
declare
  affected integer;
begin
  update "public"."tasks" set "id" = "id" where "id" = '4637c8a6-6e4d-474a-86f4-d76376c4d717';
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'denied UPDATE affected % rows, expected 0', affected;
  end if;
end
$rls$
$pgtap$,
  'Scenario e2e-case-f: a cross-user denied UPDATE affects no row owned by another user.'
);

select lives_ok(
  $pgtap$do $rls$
declare
  affected integer;
begin
  delete from "public"."tasks" where "id" = '4637c8a6-6e4d-474a-86f4-d76376c4d717';
  get diagnostics affected = row_count;
  if affected <> 0 then
    raise exception 'denied DELETE affected % rows, expected 0', affected;
  end if;
end
$rls$
$pgtap$,
  'Scenario e2e-case-g: a cross-user denied DELETE affects no row owned by another user.'
);

-- Anon visitor (anon)
reset role;
reset request.jwt.claim.sub;
set local role anon;

select is_empty(
  $pgtap$select 1 from "public"."tasks" where "id" = '4637c8a6-6e4d-474a-86f4-d76376c4d717'$pgtap$,
  'Scenario e2e-case-h: an anonymous (anon, no JWT subject) denied SELECT reveals no user-owned row.'
);

select throws_ok(
  $pgtap$insert into "public"."tasks" ("id", "owner_id", "title") values ('67d42f19-af66-4f82-8ae6-6f694ad66f50', '8f2a0000-0000-4000-8000-0000000000a1', 'fixture')$pgtap$,
  '42501',
  'new row violates row-level security policy for table "tasks"',
  'Scenario e2e-case-i: an anonymous (anon, no JWT subject) denied INSERT raises the row-level security violation (42501), not a missing GRANT.'
);

-- User A · Ana Ruiz (user-a)
reset role;
reset request.jwt.claim.sub;
set local role authenticated;
set local request.jwt.claim.sub = '8f2a0000-0000-4000-8000-0000000000a1';

select lives_ok(
  $pgtap$do $rls$
declare
  affected integer;
begin
  delete from "public"."tasks" where "id" = '4637c8a6-6e4d-474a-86f4-d76376c4d717';
  get diagnostics affected = row_count;
  if affected <> 1 then
    raise exception 'permitted DELETE affected % rows, expected 1', affected;
  end if;
  raise exception using errcode = 'P0001', message = 'rlspect: roll back permitted DELETE';
exception when sqlstate 'P0001' then
  if sqlerrm <> 'rlspect: roll back permitted DELETE' then
    raise;
  end if;
end
$rls$
$pgtap$,
  'Scenario e2e-case-j: a permitted DELETE removes exactly the owner row (rolled back inside the check).'
);

reset role;
reset request.jwt.claim.sub;

select * from finish();
rollback;
