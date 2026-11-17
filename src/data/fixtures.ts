import { toScenarioResult } from '../lib/classify';
import { DEMO_RUN_PROVENANCE, DEMO_FIXTURE_PROVENANCE, PRIVILEGED_OBSERVATION_PROVENANCE } from '../lib/engine';
import type {
  DemoState,
  Identity,
  IdentityKind,
  Project,
  Run,
  Scenario,
  Suite,
  TableDefinition,
} from '../lib/types';

export const IDENTITIES: Identity[] = [
  {
    id: 'anon',
    label: 'Anon visitor',
    shortLabel: 'Anon',
    monogram: 'AN',
    kind: 'anon',
    note: 'No JWT. Only explicitly public policy paths should respond.',
  },
  {
    id: 'user-a',
    label: 'User A · Ana Ruiz',
    shortLabel: 'User A',
    monogram: 'AR',
    kind: 'authenticated',
    note: 'Signed in as customer 8f2a… and owns the demo records.',
  },
  {
    id: 'user-b',
    label: 'User B · Ben Ito',
    shortLabel: 'User B',
    monogram: 'BI',
    kind: 'authenticated',
    note: 'Signed in as customer 51c9… and must not see Ana’s rows.',
  },
  {
    id: 'editor',
    label: 'Ops editor',
    shortLabel: 'Editor',
    monogram: 'OE',
    kind: 'authenticated',
    note: 'Staff role with a deliberately narrow support grant.',
  },
  {
    id: 'service-role',
    label: 'Service role',
    shortLabel: 'Service',
    monogram: 'SR',
    kind: 'privileged',
    note: 'Bypasses RLS entirely. Shown for context, never scored as a user pass.',
  },
];

export const IDENTITY_KINDS: Record<string, IdentityKind> = Object.fromEntries(
  IDENTITIES.map((identity) => [identity.id, identity.kind]),
);

export const IDENTITY_BY_ID: Record<string, Identity> = Object.fromEntries(
  IDENTITIES.map((identity) => [identity.id, identity]),
);

const commerceTables: TableDefinition[] = [
  {
    name: 'profiles',
    policyCount: 4,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'display_name', type: 'text' },
      { name: 'email', type: 'citext' },
      { name: 'created_at', type: 'timestamptz' },
    ],
    note: 'Customer-owned identity details.',
  },
  {
    name: 'orders',
    policyCount: 3,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'customer_id', type: 'uuid' },
      { name: 'status', type: 'order_status' },
      { name: 'total_cents', type: 'integer' },
      { name: 'created_at', type: 'timestamptz' },
    ],
    note: 'The primary isolation boundary for customers.',
  },
  {
    name: 'order_items',
    policyCount: 3,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'order_id', type: 'uuid' },
      { name: 'product_id', type: 'uuid' },
      { name: 'quantity', type: 'integer' },
    ],
    note: 'Reachable only through the related order.',
  },
  {
    name: 'addresses',
    policyCount: 2,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'customer_id', type: 'uuid' },
      { name: 'line1', type: 'text' },
      { name: 'postcode', type: 'text' },
      { name: 'country', type: 'text' },
    ],
  },
  {
    name: 'invoices',
    policyCount: 4,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'order_id', type: 'uuid' },
      { name: 'pdf_path', type: 'text' },
      { name: 'issued_at', type: 'date' },
    ],
    note: 'Scoped staff read grant is intentional.',
  },
  {
    name: 'support_notes',
    policyCount: 3,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'customer_id', type: 'uuid' },
      { name: 'author_id', type: 'uuid' },
      { name: 'body', type: 'text' },
      { name: 'created_at', type: 'timestamptz' },
    ],
  },
  {
    name: 'audit_events',
    policyCount: 2,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'actor_id', type: 'uuid' },
      { name: 'action', type: 'text' },
      { name: 'created_at', type: 'timestamptz' },
    ],
    note: 'Append-only demo trail. No customer mutations.',
  },
];

const editorialTables: TableDefinition[] = [
  {
    name: 'posts',
    policyCount: 2,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'slug', type: 'text' },
      { name: 'status', type: 'post_status' },
      { name: 'published_at', type: 'timestamptz' },
    ],
    note: 'Published rows are intentionally public.',
  },
  {
    name: 'drafts',
    policyCount: 3,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'author_id', type: 'uuid' },
      { name: 'title', type: 'text' },
      { name: 'body', type: 'text' },
    ],
  },
  {
    name: 'authors',
    policyCount: 2,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'name', type: 'text' },
      { name: 'email', type: 'citext' },
      { name: 'bio', type: 'text' },
    ],
  },
  {
    name: 'media',
    policyCount: 3,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'owner_id', type: 'uuid' },
      { name: 'path', type: 'text' },
      { name: 'alt_text', type: 'text' },
    ],
  },
  {
    name: 'subscribers',
    policyCount: 2,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'email', type: 'citext' },
      { name: 'consent_at', type: 'timestamptz' },
      { name: 'source', type: 'text' },
    ],
    note: 'PII. No browser client should read this table.',
  },
];

const customerTemplateTables: TableDefinition[] = [
  {
    name: 'customers',
    policyCount: 2,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'name', type: 'text' },
      { name: 'email', type: 'citext' },
    ],
  },
  {
    name: 'memberships',
    policyCount: 2,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'customer_id', type: 'uuid' },
      { name: 'role', type: 'text' },
    ],
  },
  {
    name: 'documents',
    policyCount: 3,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'owner_id', type: 'uuid' },
      { name: 'title', type: 'text' },
      { name: 'body', type: 'text' },
    ],
  },
  {
    name: 'events',
    policyCount: 1,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'actor_id', type: 'uuid' },
      { name: 'action', type: 'text' },
    ],
  },
];

const contentTemplateTables: TableDefinition[] = [
  {
    name: 'assets',
    policyCount: 2,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'owner_id', type: 'uuid' },
      { name: 'path', type: 'text' },
    ],
  },
  {
    name: 'collections',
    policyCount: 2,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'name', type: 'text' },
      { name: 'visibility', type: 'text' },
    ],
  },
  {
    name: 'entries',
    policyCount: 3,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'collection_id', type: 'uuid' },
      { name: 'author_id', type: 'uuid' },
      { name: 'state', type: 'text' },
    ],
  },
  {
    name: 'members',
    policyCount: 2,
    rlsEnabled: true,
    columns: [
      { name: 'id', type: 'uuid' },
      { name: 'email', type: 'citext' },
      { name: 'role', type: 'text' },
    ],
  },
];

export const PROJECT_TEMPLATES: Record<
  'customer' | 'content',
  { label: string; description: string; tables: TableDefinition[] }
> = {
  customer: {
    label: 'Customer records · 4 demo tables',
    description: 'A compact customer workspace with membership and document boundaries.',
    tables: customerTemplateTables,
  },
  content: {
    label: 'Content library · 4 demo tables',
    description: 'A small editorial workspace with drafts, assets and member access.',
    tables: contentTemplateTables,
  },
};

export const INITIAL_PROJECTS: Project[] = [
  {
    id: 'proj-commerce',
    name: 'Lattice Labs · Commerce',
    schema: 'shop',
    template: 'commerce',
    description:
      'Checkout, customer records and support workflows for a fictional storefront. Every table is a demo fixture.',
    createdAt: '2026-10-28T09:14:00.000Z',
    tables: commerceTables,
  },
  {
    id: 'proj-atlas',
    name: 'Atlas Content Studio',
    schema: 'editorial',
    template: 'editorial',
    description:
      'A small publishing back office used to explore draft visibility and subscriber privacy.',
    createdAt: '2026-11-02T14:38:00.000Z',
    tables: editorialTables,
  },
];

export const INITIAL_SUITES: Suite[] = [
  {
    id: 'suite-orbit',
    projectId: 'proj-commerce',
    name: 'Customer isolation',
    description:
      'Prove that one signed-in customer cannot read or mutate another customer’s records.',
    createdAt: '2026-10-29T10:02:00.000Z',
  },
  {
    id: 'suite-desk',
    projectId: 'proj-commerce',
    name: 'Support desk boundaries',
    description:
      'Keep the staff grant narrow enough to be useful without opening the whole store.',
    createdAt: '2026-11-03T08:45:00.000Z',
  },
  {
    id: 'suite-drafts',
    projectId: 'proj-atlas',
    name: 'Draft visibility',
    description:
      'Published work is public. Unpublished work belongs to its author until review.',
    createdAt: '2026-11-04T13:20:00.000Z',
  },
  {
    id: 'suite-subscribers',
    projectId: 'proj-atlas',
    name: 'Subscriber PII',
    description:
      'No browser identity should read contact data directly; staff and jobs are separate paths.',
    createdAt: '2026-11-06T09:10:00.000Z',
  },
];

interface ScenarioInput {
  id: string;
  projectId: string;
  suiteId: string;
  table: string;
  operation: Scenario['operation'];
  identityId: string;
  expected: Scenario['expected'];
  actual: Scenario['actual'];
  evidence: Scenario['evidence'];
  rationale: string;
  evidenceNotes: string;
  flagged?: boolean;
  createdAt?: string;
}

const scenario = (input: ScenarioInput): Scenario => ({
  origin: 'fixture',
  flagged: input.flagged ?? false,
  createdAt: input.createdAt ?? '2026-11-12T09:00:00.000Z',
  observation:
    input.actual === 'privileged'
      ? PRIVILEGED_OBSERVATION_PROVENANCE
      : DEMO_FIXTURE_PROVENANCE,
  ...input,
});

export const INITIAL_SCENARIOS: Scenario[] = [
  scenario({
    id: 'ci-orders-anon-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'orders',
    operation: 'SELECT',
    identityId: 'anon',
    expected: 'deny',
    actual: 'deny',
    evidence: 'strong',
    rationale:
      'No public read grant exists for shop.orders. Only authenticated owner policies should respond.',
    evidenceNotes:
      'DEMO trace: query returned 0 rows; Postgres followed the default-deny path.',
    createdAt: '2026-11-10T10:04:00.000Z',
  }),
  scenario({
    id: 'ci-orders-a-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'orders',
    operation: 'SELECT',
    identityId: 'user-a',
    expected: 'allow',
    actual: 'allow',
    evidence: 'strong',
    rationale:
      'The owner policy compares customer_id to auth.uid(). The sampled row belongs to Ana.',
    evidenceNotes:
      'DEMO trace: 1 row returned; the owner predicate branch was recorded in the fixture log.',
    createdAt: '2026-11-10T10:06:00.000Z',
  }),
  scenario({
    id: 'ci-orders-b-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'orders',
    operation: 'SELECT',
    identityId: 'user-b',
    expected: 'deny',
    actual: 'allow',
    evidence: 'partial',
    rationale:
      'Ben is a different customer. The demo response showed a row, but the fixture did not capture which predicate branch produced it. This is a mismatch signal for a human to review — not a vulnerability claim.',
    evidenceNotes:
      'DEMO trace: 1 row returned for user B. Policy introspection unavailable, so the cause remains unexplained.',
    flagged: true,
    createdAt: '2026-11-10T10:08:00.000Z',
  }),
  scenario({
    id: 'ci-profiles-a-update',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'profiles',
    operation: 'UPDATE',
    identityId: 'user-a',
    expected: 'allow',
    actual: 'allow',
    evidence: 'strong',
    rationale:
      'Ana updates only her own profile. The policy pairs a using and a with check clause on the owner id.',
    evidenceNotes:
      'DEMO trace: 1 row updated; both policy clauses included the owner comparison.',
    createdAt: '2026-11-10T10:11:00.000Z',
  }),
  scenario({
    id: 'ci-profiles-b-update',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'profiles',
    operation: 'UPDATE',
    identityId: 'user-b',
    expected: 'deny',
    actual: 'unknown',
    evidence: 'none',
    rationale:
      'Ben must not update Ana’s profile. The demo fixture contains no row-level trace for this attempt, so the result remains unknown rather than safe.',
    evidenceNotes:
      'No trace captured. Do not infer success or failure from an absent log.',
    flagged: true,
    createdAt: '2026-11-10T10:13:00.000Z',
  }),
  scenario({
    id: 'ci-addresses-a-insert',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'addresses',
    operation: 'INSERT',
    identityId: 'user-a',
    expected: 'allow',
    actual: 'allow',
    evidence: 'partial',
    rationale:
      'Ana should be able to add a shipping address for herself. The insert was observed, but only the returned id was captured.',
    evidenceNotes:
      'DEMO trace: insert returned an id. The with check expression was not separately logged.',
    createdAt: '2026-11-10T10:15:00.000Z',
  }),
  scenario({
    id: 'ci-addresses-anon-insert',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'addresses',
    operation: 'INSERT',
    identityId: 'anon',
    expected: 'deny',
    actual: 'deny',
    evidence: 'strong',
    rationale:
      'Anonymous visitors never own an address row. The insert policy requires an authenticated customer id.',
    evidenceNotes:
      'DEMO trace: insert rejected with a policy violation; no row was persisted.',
    createdAt: '2026-11-10T10:17:00.000Z',
  }),
  scenario({
    id: 'ci-invoices-b-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'invoices',
    operation: 'SELECT',
    identityId: 'user-b',
    expected: 'deny',
    actual: 'deny',
    evidence: 'strong',
    rationale:
      'Billing documents belong to the owning customer. Ben must not receive Ana’s invoice.',
    evidenceNotes:
      'DEMO trace: 0 rows returned. The ownership predicate was not bypassed.',
    createdAt: '2026-11-10T10:19:00.000Z',
  }),
  scenario({
    id: 'ci-support-a-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'support_notes',
    operation: 'SELECT',
    identityId: 'user-a',
    expected: 'deny',
    actual: 'deny',
    evidence: 'strong',
    rationale:
      'Support notes are an internal channel. Customers should not read them even when the note mentions them.',
    evidenceNotes:
      'DEMO trace: 0 rows returned. No customer read policy exists by design.',
    createdAt: '2026-11-10T10:21:00.000Z',
  }),
  scenario({
    id: 'ci-audit-a-delete',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'audit_events',
    operation: 'DELETE',
    identityId: 'user-a',
    expected: 'deny',
    actual: 'deny',
    evidence: 'strong',
    rationale:
      'The demo audit trail is append-only. Customers must not be able to delete events.',
    evidenceNotes:
      'DEMO trace: delete rejected; the table has no customer delete policy.',
    createdAt: '2026-11-10T10:23:00.000Z',
  }),
  scenario({
    id: 'ci-order-items-b-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'order_items',
    operation: 'SELECT',
    identityId: 'user-b',
    expected: 'deny',
    actual: 'allow',
    evidence: 'partial',
    rationale:
      'Order items should be reachable only through Ben’s own order. The demo returned a row whose ownership was not recorded, so this stays in review.',
    evidenceNotes:
      'DEMO trace: 1 row returned; the parent-order join was not included in the trace snippet.',
    flagged: true,
    createdAt: '2026-11-10T10:25:00.000Z',
  }),
  scenario({
    id: 'ci-service-orders',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'orders',
    operation: 'SELECT',
    identityId: 'service-role',
    expected: 'allow',
    actual: 'privileged',
    evidence: 'none',
    rationale:
      'The service role bypasses RLS. Running this identity as a “user” would create a misleading pass, so it is marked privileged and excluded from scoring.',
    evidenceNotes:
      'Not applicable by design. Service-role access is not evidence of a customer policy.',
  }),
  scenario({
    id: 'ci-profiles-editor-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'profiles',
    operation: 'SELECT',
    identityId: 'editor',
    expected: 'allow',
    actual: 'not-run',
    evidence: 'none',
    rationale:
      'The demo editor should be able to open a customer profile for a support conversation.',
    evidenceNotes:
      'No observation yet. Run this suite to simulate a fixture trace.',
  }),
  scenario({
    id: 'ci-invoices-editor-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'invoices',
    operation: 'SELECT',
    identityId: 'editor',
    expected: 'allow',
    actual: 'deny',
    evidence: 'strong',
    rationale:
      'The stated support workflow includes reading an invoice, but the simulated observation denied it. This is an availability mismatch for review, not a security finding.',
    evidenceNotes:
      'DEMO trace: 0 rows returned for the editor identity under the current read policy.',
    flagged: true,
  }),
  scenario({
    id: 'ci-support-editor-update',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'support_notes',
    operation: 'UPDATE',
    identityId: 'editor',
    expected: 'allow',
    actual: 'allow',
    evidence: 'partial',
    rationale:
      'Editors may append internal notes. The demo update was observed, but the full with check trace was not available.',
    evidenceNotes:
      'DEMO trace: 1 row updated; only the before state was captured.',
  }),
  scenario({
    id: 'ci-audit-editor-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'audit_events',
    operation: 'SELECT',
    identityId: 'editor',
    expected: 'allow',
    actual: 'unknown',
    evidence: 'none',
    rationale:
      'Audit read access for staff is defined as intent, but no observation was captured. Unknown must remain review.',
    evidenceNotes:
      'No trace captured for this path in the demo fixture.',
    flagged: true,
  }),
  scenario({
    id: 'ci-order-items-a-insert',
    projectId: 'proj-commerce',
    suiteId: 'suite-orbit',
    table: 'order_items',
    operation: 'INSERT',
    identityId: 'user-a',
    expected: 'allow',
    actual: 'allow',
    evidence: 'strong',
    rationale:
      'Customers may add items only to their own cart-backed order. The demo observed the owner path.',
    evidenceNotes:
      'DEMO trace: insert succeeded and the returned parent order had Ana as customer.',
  }),
  scenario({
    id: 'sd-support-user-a-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-desk',
    table: 'support_notes',
    operation: 'SELECT',
    identityId: 'user-a',
    expected: 'deny',
    actual: 'deny',
    evidence: 'strong',
    rationale:
      'Support notes stay internal. Customer A should not read notes written about her account.',
    evidenceNotes:
      'DEMO trace: 0 rows returned for customer A.',
  }),
  scenario({
    id: 'sd-support-editor-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-desk',
    table: 'support_notes',
    operation: 'SELECT',
    identityId: 'editor',
    expected: 'allow',
    actual: 'allow',
    evidence: 'strong',
    rationale:
      'The editor grant is intentionally scoped to support_note reads for customer care.',
    evidenceNotes:
      'DEMO trace: 3 fixture notes returned for the editor identity.',
  }),
  scenario({
    id: 'sd-support-editor-update',
    projectId: 'proj-commerce',
    suiteId: 'suite-desk',
    table: 'support_notes',
    operation: 'UPDATE',
    identityId: 'editor',
    expected: 'allow',
    actual: 'allow',
    evidence: 'partial',
    rationale:
      'Editors may update the notes they own. The demo observed a successful update but did not capture authorship enforcement.',
    evidenceNotes:
      'DEMO trace: 1 row updated; author predicate not included in the fixture snippet.',
  }),
  scenario({
    id: 'sd-support-anon-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-desk',
    table: 'support_notes',
    operation: 'SELECT',
    identityId: 'anon',
    expected: 'deny',
    actual: 'deny',
    evidence: 'strong',
    rationale:
      'No anonymous path should reach internal support notes.',
    evidenceNotes:
      'DEMO trace: 0 rows returned; authentication required by both policy and grant.',
  }),
  scenario({
    id: 'sd-support-service-insert',
    projectId: 'proj-commerce',
    suiteId: 'suite-desk',
    table: 'support_notes',
    operation: 'INSERT',
    identityId: 'service-role',
    expected: 'allow',
    actual: 'privileged',
    evidence: 'none',
    rationale:
      'Service-role inserts bypass RLS entirely. This row is context, not a user-facing test.',
    evidenceNotes:
      'Not applicable by design. Do not count this as policy coverage.',
  }),
  scenario({
    id: 'sd-profiles-editor-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-desk',
    table: 'profiles',
    operation: 'SELECT',
    identityId: 'editor',
    expected: 'allow',
    actual: 'allow',
    evidence: 'strong',
    rationale:
      'Support staff need profile context to answer a customer question.',
    evidenceNotes:
      'DEMO trace: 1 profile returned; staff read grant applied.',
  }),
  scenario({
    id: 'sd-invoices-editor-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-desk',
    table: 'invoices',
    operation: 'SELECT',
    identityId: 'editor',
    expected: 'allow',
    actual: 'deny',
    evidence: 'strong',
    rationale:
      'The support workflow includes invoice lookup. The simulated observation denied it, creating a documented availability mismatch.',
    evidenceNotes:
      'DEMO trace: 0 rows returned. This is a workflow mismatch, not a vulnerability claim.',
    flagged: true,
  }),
  scenario({
    id: 'sd-audit-editor-select',
    projectId: 'proj-commerce',
    suiteId: 'suite-desk',
    table: 'audit_events',
    operation: 'SELECT',
    identityId: 'editor',
    expected: 'allow',
    actual: 'unknown',
    evidence: 'none',
    rationale:
      'Audit visibility for staff was never observed in the fixture. Unknown observations stay in review.',
    evidenceNotes:
      'No trace captured.',
    flagged: true,
  }),
  scenario({
    id: 'dv-drafts-anon-select',
    projectId: 'proj-atlas',
    suiteId: 'suite-drafts',
    table: 'drafts',
    operation: 'SELECT',
    identityId: 'anon',
    expected: 'deny',
    actual: 'deny',
    evidence: 'strong',
    rationale:
      'Unpublished drafts are not public. Anonymous readers must receive no rows.',
    evidenceNotes:
      'DEMO trace: 0 rows returned.',
  }),
  scenario({
    id: 'dv-drafts-a-select',
    projectId: 'proj-atlas',
    suiteId: 'suite-drafts',
    table: 'drafts',
    operation: 'SELECT',
    identityId: 'user-a',
    expected: 'allow',
    actual: 'allow',
    evidence: 'strong',
    rationale:
      'Ana is the draft author. Author-owned reads are part of the demo editorial policy.',
    evidenceNotes:
      'DEMO trace: 2 draft rows returned, both owned by the demo author.',
  }),
  scenario({
    id: 'dv-drafts-b-select',
    projectId: 'proj-atlas',
    suiteId: 'suite-drafts',
    table: 'drafts',
    operation: 'SELECT',
    identityId: 'user-b',
    expected: 'deny',
    actual: 'deny',
    evidence: 'strong',
    rationale:
      'Ben is not the author of the sampled drafts and must not receive them.',
    evidenceNotes:
      'DEMO trace: 0 rows returned; the author predicate was applied.',
  }),
  scenario({
    id: 'dv-posts-anon-select',
    projectId: 'proj-atlas',
    suiteId: 'suite-drafts',
    table: 'posts',
    operation: 'SELECT',
    identityId: 'anon',
    expected: 'allow',
    actual: 'allow',
    evidence: 'strong',
    rationale:
      'Published posts are intentionally public. This is a designed allow, not an exception.',
    evidenceNotes:
      'DEMO trace: 4 published rows returned; drafts excluded by status.',
  }),
  scenario({
    id: 'dv-posts-a-update',
    projectId: 'proj-atlas',
    suiteId: 'suite-drafts',
    table: 'posts',
    operation: 'UPDATE',
    identityId: 'user-a',
    expected: 'allow',
    actual: 'allow',
    evidence: 'partial',
    rationale:
      'Authors may update their own post metadata. The demo observed an update but did not capture the full ownership check.',
    evidenceNotes:
      'DEMO trace: 1 row updated; only the response was logged.',
  }),
  scenario({
    id: 'dv-media-b-select',
    projectId: 'proj-atlas',
    suiteId: 'suite-drafts',
    table: 'media',
    operation: 'SELECT',
    identityId: 'user-b',
    expected: 'deny',
    actual: 'unknown',
    evidence: 'none',
    rationale:
      'Private media belongs to its owner. The fixture has no observation for Ben, so the result is unknown.',
    evidenceNotes:
      'No trace captured. Unknown is not a pass.',
    flagged: true,
  }),
  scenario({
    id: 'dv-service-drafts-delete',
    projectId: 'proj-atlas',
    suiteId: 'suite-drafts',
    table: 'drafts',
    operation: 'DELETE',
    identityId: 'service-role',
    expected: 'allow',
    actual: 'privileged',
    evidence: 'none',
    rationale:
      'The service role bypasses RLS, including draft policies. Excluded from scoring.',
    evidenceNotes:
      'Not applicable by design.',
  }),
  scenario({
    id: 'sp-subscribers-anon',
    projectId: 'proj-atlas',
    suiteId: 'suite-subscribers',
    table: 'subscribers',
    operation: 'SELECT',
    identityId: 'anon',
    expected: 'deny',
    actual: 'deny',
    evidence: 'strong',
    rationale:
      'Subscriber contact data is never publicly readable.',
    evidenceNotes:
      'DEMO trace: 0 rows returned.',
  }),
  scenario({
    id: 'sp-subscribers-editor',
    projectId: 'proj-atlas',
    suiteId: 'suite-subscribers',
    table: 'subscribers',
    operation: 'SELECT',
    identityId: 'editor',
    expected: 'deny',
    actual: 'allow',
    evidence: 'partial',
    rationale:
      'The intended grant for this demo editor excludes subscriber PII. A row was returned, but the fixture lacks the policy branch trace. Review the evidence before drawing a conclusion.',
    evidenceNotes:
      'DEMO trace: 1 masked-looking row returned; masking is not confirmed by the fixture.',
    flagged: true,
  }),
  scenario({
    id: 'sp-subscribers-a',
    projectId: 'proj-atlas',
    suiteId: 'suite-subscribers',
    table: 'subscribers',
    operation: 'SELECT',
    identityId: 'user-a',
    expected: 'deny',
    actual: 'deny',
    evidence: 'strong',
    rationale:
      'A signed-in author has no subscriber read grant.',
    evidenceNotes:
      'DEMO trace: 0 rows returned.',
  }),
  scenario({
    id: 'sp-subscribers-editor-update',
    projectId: 'proj-atlas',
    suiteId: 'suite-subscribers',
    table: 'subscribers',
    operation: 'UPDATE',
    identityId: 'editor',
    expected: 'allow',
    actual: 'not-run',
    evidence: 'none',
    rationale:
      'The demo consent workflow lets an editor correct a consent timestamp. This has not been observed yet.',
    evidenceNotes:
      'Not tested. Run the suite to simulate a fixture observation.',
  }),
  scenario({
    id: 'sp-service-subscribers',
    projectId: 'proj-atlas',
    suiteId: 'suite-subscribers',
    table: 'subscribers',
    operation: 'SELECT',
    identityId: 'service-role',
    expected: 'allow',
    actual: 'privileged',
    evidence: 'none',
    rationale:
      'A scheduled job using the service role bypasses RLS. That path needs separate infrastructure controls, not an RLS test.',
    evidenceNotes:
      'Privileged identity. Not scored.',
  }),
];

function buildRun(id: string, suiteId: string, projectId: string, startedAt: string): Run {
  const results = INITIAL_SCENARIOS.filter((item) => item.suiteId === suiteId).map((item) =>
    toScenarioResult(item, IDENTITY_KINDS[item.identityId] ?? 'authenticated'),
  );
  return {
    id,
    suiteId,
    projectId,
    status: 'complete',
    startedAt,
    results,
    note: 'DEMO — simulated policy observations generated from local fixtures.',
    executionMode: 'demo-simulation',
    provenance: DEMO_RUN_PROVENANCE,
  };
}

export const INITIAL_RUNS: Run[] = [
  buildRun('RUN-0041', 'suite-orbit', 'proj-commerce', '2026-11-16T09:42:00.000Z'),
  buildRun('RUN-0040', 'suite-desk', 'proj-commerce', '2026-11-15T16:21:00.000Z'),
  buildRun('RUN-0039', 'suite-drafts', 'proj-atlas', '2026-11-14T11:06:00.000Z'),
  buildRun('RUN-0038', 'suite-subscribers', 'proj-atlas', '2026-11-13T17:12:00.000Z'),
];

export const DEFAULT_SETTINGS: DemoState['settings'] = {
  theme: 'ink',
  motion: 'full',
  density: 'comfortable',
  displayName: 'Mira Chen',
  persistence: true,
};

export function createInitialState(): DemoState {
  return {
    schemaVersion: 3,
    projects: INITIAL_PROJECTS.map((project) => ({ ...project, tables: [...project.tables] })),
    suites: INITIAL_SUITES.map((suite) => ({ ...suite })),
    scenarios: INITIAL_SCENARIOS.map((item) => ({ ...item })),
    runs: INITIAL_RUNS.map((run) => ({ ...run, results: run.results.map((r) => ({ ...r })) })),
    evidence: [],
    settings: { ...DEFAULT_SETTINGS },
    activeProjectId: 'proj-commerce',
    nextRunNumber: 42,
  };
}
