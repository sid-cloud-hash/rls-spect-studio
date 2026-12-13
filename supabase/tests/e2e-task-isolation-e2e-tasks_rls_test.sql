-- RLSpect Studio — generated pgTAP RLS test pack
-- UNEXECUTED. Generated statically; no database was contacted.
-- Local Supabase development database only. Never run against production.
-- Project: E2E tasks
-- Suite: E2E task isolation
-- Inventory imported at: 2026-11-17T00:00:00.000Z
-- Source files: 20261117090000_tasks_e2e.sql, 20261117200000_events_partitioned_e2e.sql
-- Scenario IDs: e2e-case-a, e2e-case-b, e2e-case-c, e2e-case-d, e2e-case-e, e2e-case-f, e2e-case-g, e2e-case-h, e2e-case-i, e2e-case-j, e2e-case-k
-- Versions: Supabase CLI 3.1.0, pgTAP 1.3.3 (verified 2026-11-17).

begin;

-- Literals below double their single quotes and never use backslash escapes.
set local standard_conforming_strings = on;

create extension if not exists pgtap with schema extensions;

select plan(11);

-- RLSpect preflight for events: fail closed before fixtures.
do $rls_preflight$declare
  v_oid oid;
  v_kind "char";
  v_rls boolean;
  v_force boolean;
  v_owner oid;
  v_role_super boolean;
  v_role_bypass boolean;
  v_trigger text;
  v_trigger_relation text;
  v_rule text;
  v_seq_schema text;
  v_seq_name text;
  v_column text;
begin
  select c.oid, c.relkind, c.relrowsecurity, c.relforcerowsecurity, c.relowner
    into v_oid, v_kind, v_rls, v_force, v_owner
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'events';
  if v_oid is null then
    raise exception 'RLSpect preflight failed: relation %.% does not exist in this database.', 'public', 'events';
  end if;
  if v_kind::text not in ('r', 'p') then
    raise exception 'RLSpect preflight failed: %.% is not an ordinary or partitioned table (relkind %).', 'public', 'events', v_kind;
  end if;
  if not v_rls then
    raise exception 'RLSpect preflight failed: row level security is disabled on %.%.', 'public', 'events';
  end if;

  -- RLS can be bypassed by a superuser, a BYPASSRLS role, or the table owner.
  -- Membership is checked with MEMBER semantics (direct or indirect) so an
  -- inherited ownership path is rejected rather than assumed safe.
  select r.rolsuper, r.rolbypassrls into v_role_super, v_role_bypass
    from pg_catalog.pg_roles r where r.rolname = 'authenticated';
  if not found then
    raise exception 'RLSpect preflight failed: role authenticated does not exist in this database.';
  end if;
  if v_role_super or v_role_bypass then
    raise exception 'RLSpect preflight failed: role authenticated has SUPERUSER or BYPASSRLS and can bypass row level security on %.%.', 'public', 'events';
  end if;
  if pg_catalog.pg_has_role('authenticated', v_owner, 'MEMBER') and not v_force then
    raise exception 'RLSpect preflight failed: role authenticated effectively owns %.% and row level security is not forced (relforcerowsecurity = false).', 'public', 'events';
  end if;

  -- A BEFORE trigger that returns NULL or a DO INSTEAD rule can change what an
  -- is_empty() assertion observes, so unmodelled rewrite behaviour fails closed.
  -- Partitioned tables are checked together with every descendant relation,
  -- because a trigger on a leaf partition affects rows of the tested parent.
  with recursive descendants as (
    select v_oid as relid
    union all
    select i.inhrelid
      from pg_catalog.pg_inherits i
      join descendants d on i.inhparent = d.relid
  )
  select t.tgname, n.nspname || '.' || c.relname
    into v_trigger, v_trigger_relation
    from pg_catalog.pg_trigger t
    join descendants d on d.relid = t.tgrelid
    join pg_catalog.pg_class c on c.oid = t.tgrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where not t.tgisinternal and t.tgenabled <> 'D'
   order by t.tgname limit 1;
  if found then
    raise exception 'RLSpect preflight failed: %.% or a descendant relation has an enabled user-defined trigger % on %. Trigger behavior is not modelled by this pack and could mask row-level security results.', 'public', 'events', v_trigger, v_trigger_relation;
  end if;
  select r.rulename into v_rule
    from pg_catalog.pg_rewrite r
   where r.ev_class = v_oid and r.rulename <> '_RETURN'
   order by r.rulename limit 1;
  if found then
    raise exception 'RLSpect preflight failed: %.% has a user-defined rewrite rule %. Rewrite-rule behavior is not modelled by this pack and could mask row-level security results.', 'public', 'events', v_rule;
  end if;

  -- A missing privilege would surface as "permission denied for table", which must
  -- never satisfy an assertion that expects an RLS policy denial.
  if not pg_catalog.has_schema_privilege('authenticated', 'public', 'USAGE') then
    raise exception 'RLSpect preflight failed: role authenticated lacks USAGE on schema %.', 'public';
  end if;
  if not pg_catalog.has_column_privilege('authenticated', v_oid, 'happened_at', 'INSERT') then
    raise exception 'RLSpect preflight failed: role authenticated lacks INSERT privilege on column %.%.%.', 'public', 'events', 'happened_at';
  end if;
  if not pg_catalog.has_column_privilege('authenticated', v_oid, 'id', 'INSERT') then
    raise exception 'RLSpect preflight failed: role authenticated lacks INSERT privilege on column %.%.%.', 'public', 'events', 'id';
  end if;
  if not pg_catalog.has_column_privilege('authenticated', v_oid, 'owner_id', 'INSERT') then
    raise exception 'RLSpect preflight failed: role authenticated lacks INSERT privilege on column %.%.%.', 'public', 'events', 'owner_id';
  end if;

  for v_seq_schema, v_seq_name, v_column in
    select sn.nspname, sc.relname, a.attname
      from pg_catalog.pg_depend d
      join pg_catalog.pg_class sc on sc.oid = d.objid and sc.relkind = 'S'
      join pg_catalog.pg_namespace sn on sn.oid = sc.relnamespace
      join pg_catalog.pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
     where d.refobjid = v_oid and d.deptype in ('a', 'i')
  loop
    if v_column <> all (array['happened_at', 'id', 'owner_id']::text[]) then
      if not pg_catalog.has_sequence_privilege('authenticated', format('%I.%I', v_seq_schema, v_seq_name), 'USAGE') then
        raise exception 'RLSpect preflight failed: role authenticated lacks USAGE on sequence %.% required by default for column %.', v_seq_schema, v_seq_name, v_column;
      end if;
    end if;
  end loop;
end$rls_preflight$;

-- RLSpect preflight for tasks: fail closed before fixtures.
do $rls_preflight$declare
  v_oid oid;
  v_kind "char";
  v_rls boolean;
  v_force boolean;
  v_owner oid;
  v_role_super boolean;
  v_role_bypass boolean;
  v_trigger text;
  v_trigger_relation text;
  v_rule text;
  v_seq_schema text;
  v_seq_name text;
  v_column text;
begin
  select c.oid, c.relkind, c.relrowsecurity, c.relforcerowsecurity, c.relowner
    into v_oid, v_kind, v_rls, v_force, v_owner
    from pg_catalog.pg_class c
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname = 'tasks';
  if v_oid is null then
    raise exception 'RLSpect preflight failed: relation %.% does not exist in this database.', 'public', 'tasks';
  end if;
  if v_kind::text not in ('r', 'p') then
    raise exception 'RLSpect preflight failed: %.% is not an ordinary or partitioned table (relkind %).', 'public', 'tasks', v_kind;
  end if;
  if not v_rls then
    raise exception 'RLSpect preflight failed: row level security is disabled on %.%.', 'public', 'tasks';
  end if;

  -- RLS can be bypassed by a superuser, a BYPASSRLS role, or the table owner.
  -- Membership is checked with MEMBER semantics (direct or indirect) so an
  -- inherited ownership path is rejected rather than assumed safe.
  select r.rolsuper, r.rolbypassrls into v_role_super, v_role_bypass
    from pg_catalog.pg_roles r where r.rolname = 'authenticated';
  if not found then
    raise exception 'RLSpect preflight failed: role authenticated does not exist in this database.';
  end if;
  if v_role_super or v_role_bypass then
    raise exception 'RLSpect preflight failed: role authenticated has SUPERUSER or BYPASSRLS and can bypass row level security on %.%.', 'public', 'tasks';
  end if;
  if pg_catalog.pg_has_role('authenticated', v_owner, 'MEMBER') and not v_force then
    raise exception 'RLSpect preflight failed: role authenticated effectively owns %.% and row level security is not forced (relforcerowsecurity = false).', 'public', 'tasks';
  end if;

  -- A BEFORE trigger that returns NULL or a DO INSTEAD rule can change what an
  -- is_empty() assertion observes, so unmodelled rewrite behaviour fails closed.
  -- Partitioned tables are checked together with every descendant relation,
  -- because a trigger on a leaf partition affects rows of the tested parent.
  with recursive descendants as (
    select v_oid as relid
    union all
    select i.inhrelid
      from pg_catalog.pg_inherits i
      join descendants d on i.inhparent = d.relid
  )
  select t.tgname, n.nspname || '.' || c.relname
    into v_trigger, v_trigger_relation
    from pg_catalog.pg_trigger t
    join descendants d on d.relid = t.tgrelid
    join pg_catalog.pg_class c on c.oid = t.tgrelid
    join pg_catalog.pg_namespace n on n.oid = c.relnamespace
   where not t.tgisinternal and t.tgenabled <> 'D'
   order by t.tgname limit 1;
  if found then
    raise exception 'RLSpect preflight failed: %.% or a descendant relation has an enabled user-defined trigger % on %. Trigger behavior is not modelled by this pack and could mask row-level security results.', 'public', 'tasks', v_trigger, v_trigger_relation;
  end if;
  select r.rulename into v_rule
    from pg_catalog.pg_rewrite r
   where r.ev_class = v_oid and r.rulename <> '_RETURN'
   order by r.rulename limit 1;
  if found then
    raise exception 'RLSpect preflight failed: %.% has a user-defined rewrite rule %. Rewrite-rule behavior is not modelled by this pack and could mask row-level security results.', 'public', 'tasks', v_rule;
  end if;

  -- A missing privilege would surface as "permission denied for table", which must
  -- never satisfy an assertion that expects an RLS policy denial.
  if not pg_catalog.has_schema_privilege('authenticated', 'public', 'USAGE') then
    raise exception 'RLSpect preflight failed: role authenticated lacks USAGE on schema %.', 'public';
  end if;
  if not pg_catalog.has_column_privilege('authenticated', v_oid, 'id', 'INSERT') then
    raise exception 'RLSpect preflight failed: role authenticated lacks INSERT privilege on column %.%.%.', 'public', 'tasks', 'id';
  end if;
  if not pg_catalog.has_column_privilege('authenticated', v_oid, 'owner_id', 'INSERT') then
    raise exception 'RLSpect preflight failed: role authenticated lacks INSERT privilege on column %.%.%.', 'public', 'tasks', 'owner_id';
  end if;
  if not pg_catalog.has_column_privilege('authenticated', v_oid, 'title', 'INSERT') then
    raise exception 'RLSpect preflight failed: role authenticated lacks INSERT privilege on column %.%.%.', 'public', 'tasks', 'title';
  end if;

  for v_seq_schema, v_seq_name, v_column in
    select sn.nspname, sc.relname, a.attname
      from pg_catalog.pg_depend d
      join pg_catalog.pg_class sc on sc.oid = d.objid and sc.relkind = 'S'
      join pg_catalog.pg_namespace sn on sn.oid = sc.relnamespace
      join pg_catalog.pg_attribute a on a.attrelid = d.refobjid and a.attnum = d.refobjsubid
     where d.refobjid = v_oid and d.deptype in ('a', 'i')
  loop
    if v_column <> all (array['id', 'owner_id', 'title']::text[]) then
      if not pg_catalog.has_sequence_privilege('authenticated', format('%I.%I', v_seq_schema, v_seq_name), 'USAGE') then
        raise exception 'RLSpect preflight failed: role authenticated lacks USAGE on sequence %.% required by default for column %.', v_seq_schema, v_seq_name, v_column;
      end if;
    end if;
  end loop;
end$rls_preflight$;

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

select results_eq(
  $pgtap$insert into "public"."events" ("id", "owner_id", "happened_at") values ('5f2c1cba-ca5a-4587-8cb5-a5a03d05a61e', '8f2a0000-0000-4000-8000-0000000000a1', now()) returning 1$pgtap$,
  'values (1)',
  'Scenario e2e-case-k: a permitted INSERT writes the owner row (owner_id = current user).'
);

reset role;
reset request.jwt.claim.sub;

select * from finish();
rollback;
