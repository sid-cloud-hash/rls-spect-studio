import { Link } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { Icon } from '../components/ui/Icon';
import { DemoTag, PrivilegedNote, StaticTag } from '../components/ui/StatusPill';
import { DOCS_VERIFIED_ON, PGTAP_VERSION, SUPABASE_CLI_VERSION } from '../lib/pgtap';
import { useDocumentTitle } from '../lib/useDocumentTitle';

export function Docs() {
  useDocumentTitle('Docs & help');

  return (
    <div className="page docs-page">
      <PageHeader
        eyebrow="Guide"
        title={
          <>
            Read the workbench <em className="serif-italic">honestly.</em>
          </>
        }
        description="What RLSpect Studio does, how demo outcomes are classified, and the limits you should keep in view. The workbench is a local prototype with fictional demo data plus a static SQL import extension."
        meta={
          <>
            <DemoTag />
            <StaticTag />
            <span>No live connections</span>
            <span>No SQL execution</span>
          </>
        }
        actions={
          <>
            <Link to="/app/projects" className="btn btn--secondary btn--md">
              <Icon name="layers" size={17} />
              <span>Open demo projects</span>
            </Link>
            <Link to="/app/matrix" className="btn btn--primary btn--md">
              <Icon name="grid" size={17} />
              <span>Open access matrix</span>
            </Link>
          </>
        }
      />

      <div className="docs-layout">
        <nav className="docs-nav" aria-label="Documentation sections">
          <p className="eyebrow">On this page</p>
          <a href="#start">Start with intent</a>
          <a href="#workflow">The workflow</a>
          <a href="#sql-import">SQL import (static)</a>
          <a href="#pgtap">pgTAP export (static)</a>
          <a href="#evidence">Execution evidence</a>
          <a href="#rules">How outcomes are decided</a>
          <a href="#states">Matrix states</a>
          <a href="#service-role">Service role</a>
          <a href="#privacy">Data & privacy</a>
          <a href="#accessibility">Accessibility</a>
          <a href="#limits">Known limits</a>
          <a href="#faq">FAQ</a>
        </nav>

        <article className="docs-body">
          <section id="start" className="doc-section" aria-labelledby="docs-start-title">
            <p className="eyebrow">01 · Orientation</p>
            <h2 id="docs-start-title">Start with intent, not assumptions</h2>
            <p>
              RLSpect Studio is an <strong>RLS test workbench</strong>. You write down what each
              identity should be able to do, then compare that intent with a simulated observation
              from a demo run. It is not a generic vulnerability scanner and cannot certify that a
              system is secure.
            </p>
            <p>
              Demo projects, tables, identities and run outcomes are fictional and stored in your
              browser. Separately, the static SQL import reads migration files you choose and builds
              a local inventory of declared tables, RLS state and policies. Imported metadata is not
              a runtime test.
            </p>
            <div className="doc-cards">
              <Link to="/app/projects" className="doc-card">
                <span className="doc-card__icon">
                  <Icon name="layers" size={18} />
                </span>
                <span>
                  <strong>Explore projects</strong>
                  <small>Fictional schemas with tables and intents.</small>
                </span>
                <Icon name="arrow-right" size={15} />
              </Link>
              <Link to="/app/suites" className="doc-card">
                <span className="doc-card__icon">
                  <Icon name="file" size={18} />
                </span>
                <span>
                  <strong>Inspect suites</strong>
                  <small>Grouped checks and simulated evidence.</small>
                </span>
                <Icon name="arrow-right" size={15} />
              </Link>
              <Link to="/app/reports" className="doc-card">
                <span className="doc-card__icon">
                  <Icon name="download" size={18} />
                </span>
                <span>
                  <strong>Build a demo report</strong>
                  <small>Print to PDF or download standalone HTML.</small>
                </span>
                <Icon name="arrow-right" size={15} />
              </Link>
              <Link to="/app/import" className="doc-card">
                <span className="doc-card__icon">
                  <Icon name="file" size={18} />
                </span>
                <span>
                  <strong>Import migrations</strong>
                  <small>Parse .sql files into a static policy inventory.</small>
                </span>
                <Icon name="arrow-right" size={15} />
              </Link>
              <Link to="/app/test-pack" className="doc-card">
                <span className="doc-card__icon">
                  <Icon name="download" size={18} />
                </span>
                <span>
                  <strong>Export a pgTAP pack</strong>
                  <small>Reviewable SQL for a local Supabase database, unexecuted.</small>
                </span>
                <Icon name="arrow-right" size={15} />
              </Link>
            </div>
          </section>

          <section id="workflow" className="doc-section" aria-labelledby="docs-workflow-title">
            <p className="eyebrow">02 · Workflow</p>
            <h2 id="docs-workflow-title">Five deliberate steps</h2>
            <ol className="doc-steps">
              <li>
                <span className="mono">01</span>
                <div>
                  <strong>Select project and schema</strong>
                  <p>Choose one fictional schema boundary at a time. The topbar project selector sets your active demo context.</p>
                </div>
              </li>
              <li>
                <span className="mono">02</span>
                <div>
                  <strong>Define identities and expected permissions</strong>
                  <p>Anon, User A, User B and an ops editor are fixed fictional identities. Write expected allow or deny for a table and operation.</p>
                </div>
              </li>
              <li>
                <span className="mono">03</span>
                <div>
                  <strong>Run a safe demo</strong>
                  <p>A demo run simulates deterministic observations from the scenario seed. It takes a few seconds locally and never touches a database.</p>
                </div>
              </li>
              <li>
                <span className="mono">04</span>
                <div>
                  <strong>Inspect evidence</strong>
                  <p>Select matrix cells or expand run rows. Read expected intent, simulated observation, evidence tier and rationale side by side.</p>
                </div>
              </li>
              <li>
                <span className="mono">05</span>
                <div>
                  <strong>Export a report</strong>
                  <p>Preview a DEMO report, then print to PDF or download self-contained HTML. Reports are evidence aids, not certificates.</p>
                </div>
              </li>
            </ol>
          </section>

          <section id="sql-import" className="doc-section" aria-labelledby="docs-import-title">
            <p className="eyebrow">Static extension</p>
            <h2 id="docs-import-title">Import migrations without touching a database</h2>
            <p>
              The <Link to="/app/import">Import migrations</Link> flow reads one or more PostgreSQL
              or Supabase <span className="mono">.sql</span> files with the browser File API, then
              parses them locally with a small rule-based parser. Files are never uploaded,
              executed, sent to an AI service or written to a database. Unsupported syntax is
              surfaced as “needs review” instead of being guessed.
            </p>
            <p>
              The inventory captures <span className="mono">CREATE TABLE</span>, explicit{' '}
              <span className="mono">ENABLE</span>/<span className="mono">DISABLE ROW LEVEL SECURITY</span>,{' '}
              <span className="mono">FORCE</span>/<span className="mono">NO FORCE ROW LEVEL SECURITY</span>,{' '}
              <span className="mono">DROP TABLE</span> and <span className="mono">CREATE</span>/
              <span className="mono">ALTER</span>/<span className="mono">DROP POLICY</span> in file order. Policies keep their command,
              roles, permissive or restrictive mode, <span className="mono">USING</span> and{' '}
              <span className="mono">WITH CHECK</span> expressions, plus file and statement
              locations. Long expressions are truncated and marked.
            </p>
            <div className="callout callout--review">
              <Icon name="alert" size={18} />
              <div>
                <p>
                  RLS states are deliberately three-way: <strong>enabled in files</strong>,{' '}
                  <strong>explicitly disabled in files</strong>, or <strong>no RLS statement found</strong>.
                  “Not found” is not the same as disabled, and an incomplete migration set can make
                  a table look missing. A static policy inventory is not a runtime RLS test.
                </p>
              </div>
            </div>
            <ul className="doc-list">
              <li>Limits: 20 files, 512 KB per file, 2 MB total; binary, oversized and non-.sql files are rejected.</li>
              <li>Only parsed metadata is saved. Raw SQL is discarded; delete the inventory or reset the demo to remove local metadata.</li>
              <li><span className="mono">FORCE ROW LEVEL SECURITY</span> is tracked as a separate flag. It only affects the table owner, so it does not change the RLS state or test generation.</li>
              <li><span className="mono">DROP TABLE</span> removes the table and its policies from the inventory; a later <span className="mono">CREATE TABLE</span> with the same name is a fresh table.</li>
              <li><span className="mono">DO</span> blocks are never executed or modelled. When a <span className="mono">DO</span> body contains DDL, every inventoried table named in it is marked “needs review” with incomplete columns, so neither the inventory nor the pgTAP export over-trusts it. Tables reached only through fully dynamic names cannot be detected.</li>
              <li>Operation coverage hints come from policy commands. A missing policy is not proof of a vulnerability, and UPDATE additionally depends on SELECT visibility and <span className="mono">WITH CHECK</span>.</li>
              <li>“Suggested tests” open the scenario builder as unverified expected access. Any later run remains a separate, clearly labelled DEMO simulation.</li>
              <li>The parser is intentionally conservative and does not cover every PostgreSQL statement or expression construct. Review warnings before relying on an inventory.</li>
            </ul>
          </section>

          <section id="pgtap" className="doc-section" aria-labelledby="docs-pgtap-title">
            <p className="eyebrow">Local export · static</p>
            <h2 id="docs-pgtap-title">Generate pgTAP tests without pretending they ran</h2>
            <p>
              The <Link to="/app/test-pack">Test pack</Link> page turns a suite of checks into a
              downloadable pgTAP SQL file plus a README. It uses only the imported table, column,
              RLS and policy metadata. The workbench does not open a database connection, execute
              the SQL, or store pgTAP output.
            </p>
            <p>
              Verified on <span className="mono">{DOCS_VERIFIED_ON}</span>: Supabase CLI{' '}
              <span className="mono">{SUPABASE_CLI_VERSION}</span> and pgTAP{' '}
              <span className="mono">{PGTAP_VERSION}</span>.
              Generated files target <span className="mono">supabase/tests/</span> and are written
              for the local <span className="mono">supabase test db</span> workflow, where each file
              runs inside its own transaction and is rolled back.
            </p>
            <div className="callout callout--review">
              <Icon name="alert" size={18} />
              <div>
                <p>
                  <strong>Unexecuted by construction.</strong> A preview or download is not
                  evidence. Run the pack yourself against a disposable local database and keep the
                  actual console output. Never treat a generated test as a passing test.
                </p>
              </div>
            </div>
            <ul className="doc-list">
              <li>Only scenarios with a complete table definition, a single UUID primary key, explicit RLS enablement and a provable <span className="mono">owner = auth.uid()</span> policy are generated.</li>
              <li>Allow INSERT, UPDATE and DELETE checks read the row (<span className="mono">RETURNING</span> / <span className="mono">WHERE</span>), so they are generated only when a permissive owner <span className="mono">SELECT</span> policy on the same column (and no restrictive <span className="mono">SELECT</span> policy) proves it is visible; otherwise they are excluded as <span className="mono">select-visibility-unproven</span>. A permitted DELETE is rolled back inside the check with a sentinel exception.</li>
              <li>Every deny assertion is a cross-user deny (the fixture row belongs to the other authenticated identity) or an anonymous deny (role <span className="mono">anon</span>, no JWT subject), and the assertion description says so.</li>
              <li>A denied write must raise the exact RLS violation message (<span className="mono">new row violates row-level security policy for table …</span>), not only SQLSTATE <span className="mono">42501</span>, which a missing <span className="mono">GRANT</span> also raises.</li>
              <li>Every required fixture column must have a deterministic value. Unknown foreign keys, restrictive policies, ambiguous owner columns and array columns are refused with a reason; text fixtures are cut to a declared <span className="mono">varchar(n)</span> length.</li>
              <li>The SQL sets <span className="mono">role authenticated</span> and <span className="mono">request.jwt.claim.sub</span> locally, resets them between identities, then calls <span className="mono">finish()</span> and <span className="mono">rollback</span>.</li>
              <li><span className="mono">service_role</span> is excluded because it bypasses RLS. Anonymous scenarios are generated only as deny checks; a missing <span className="mono">anon</span> <span className="mono">GRANT</span> makes them error or fail, never pass. Permitted anonymous checks are excluded.</li>
              <li>No password, connection string, project URL or API key appears in generated files; auth fixture inserts use <span className="mono">on conflict (id) do nothing</span>.</li>
              <li>Demo runs remain a separate execution mode. They carry <span className="mono">demo-simulation</span> provenance and are never merged with pgTAP results.</li>
            </ul>
            <p className="muted small">
              Repository documentation: <span className="mono">docs/PGTAP_EXPORT.md</span>.
            </p>
          </section>

          <section id="evidence" className="doc-section" aria-labelledby="docs-evidence-title">
            <p className="eyebrow">Local parse · verified evidence</p>
            <h2 id="docs-evidence-title">Import what actually ran</h2>
            <p>
              The <Link to="/app/evidence">Execution evidence</Link> page records real TAP,
              pg_prove or RLSpect JSON output next to the pack it came from. The file is read
              locally, hashed with SHA-256 and parsed by fixed rules. It is never executed,
              uploaded or sent to a database.
            </p>
            <div className="callout callout--review">
              <Icon name="alert" size={18} />
              <div>
                <p>
                  <strong>Pessimistic by construction.</strong> A run is marked passed only when
                  the plan is complete, every assertion matched an authored scenario, and nothing
                  failed, skipped or went missing. Missing or malformed results are never treated
                  as passes, and a partial run is never a full pass.
                </p>
              </div>
            </div>
            <ul className="doc-list">
              <li>Assertions are matched strictly by a <span className="mono">Scenario &lt;id&gt;:</span> tag. Unknown, duplicate or untagged assertions force <span className="mono">incomplete</span> and ask for manual review; nothing is guessed by table or operation.</li>
              <li>Each record stores an execution id, artifact and pack hashes, the declared hashes, file name and size, plan and totals, and the self-reported CLI, PostgreSQL and pgTAP versions.</li>
              <li>A hash proves the file was not altered after import. It does not prove who ran it, on which machine, against which database, or that the environment was honest.</li>
              <li>Verified execution reports are built from one imported artifact at <Link to="/app/reports?type=verified">Reports · Verified</Link>. Demo reports stay fictional and are never converted into verified ones.</li>
              <li>Deterministic observations explain failures and suggest SQL, labelled as advisory. They are never written back over recorded results.</li>
            </ul>
            <p className="muted small">
              Repository documentation: <span className="mono">docs/VERIFIED_EVIDENCE.md</span>.
            </p>
          </section>

          <section id="rules" className="doc-section" aria-labelledby="docs-rules-title">
            <p className="eyebrow">03 · Classification rules</p>
            <h2 id="docs-rules-title">How outcomes are decided</h2>
            <p>
              Intent and observation are separate facts. The workbench compares them, then weighs
              evidence strength. Missing or weak evidence never becomes a pass.
            </p>
            <p>
              Agreement is <span className="mono">pass ÷ (pass + mismatch)</span> across decided
              checks. Review items are unconfirmed and excluded from the denominator, as are
              not-tested and privileged rows. A zero denominator shows “—” rather than 0%.
            </p>
            <div className="table-scroll" role="region" aria-label="Scrollable table" tabIndex={0}>
              <table className="data doc-table">
                <thead>
                  <tr>
                    <th scope="col">Outcome</th>
                    <th scope="col">Rule used in this demo</th>
                    <th scope="col">What it does not mean</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td>
                      <span className="status-pill status-pill--pass">
                        <span className="status-pill__dot" aria-hidden="true" />
                        Agrees with intent
                      </span>
                    </td>
                    <td>Observed result equals authored expectation, with strong or partial evidence.</td>
                    <td>Not a proof of security, and not certification of the policy.</td>
                  </tr>
                  <tr>
                    <td>
                      <span className="status-pill status-pill--fail">
                        <span className="status-pill__dot" aria-hidden="true" />
                        Mismatch
                      </span>
                    </td>
                    <td>
                      Observed result differs from intent <em>and</em> evidence is strong.
                    </td>
                    <td>Not automatically “vulnerable”. A person must investigate the cause.</td>
                  </tr>
                  <tr>
                    <td>
                      <span className="status-pill status-pill--review">
                        <span className="status-pill__dot" aria-hidden="true" />
                        Needs review
                      </span>
                    </td>
                    <td>
                      Observation is unknown, evidence is absent, or a mismatch has only partial
                      evidence.
                    </td>
                    <td>Not safe. It means the demo cannot support a conclusion.</td>
                  </tr>
                  <tr>
                    <td>
                      <span className="status-pill status-pill--not-tested">
                        <span className="status-pill__dot" aria-hidden="true" />
                        Not tested
                      </span>
                    </td>
                    <td>The check has no simulated observation yet.</td>
                    <td>Not an implicit pass. An untested cell is a gap.</td>
                  </tr>
                  <tr>
                    <td>
                      <span className="status-pill status-pill--privileged">
                        <span className="status-pill__dot" aria-hidden="true" />
                        Privileged · N/A
                      </span>
                    </td>
                    <td>The service role bypasses RLS by design; it is excluded from scoring.</td>
                    <td>Not evidence about any normal user’s policy access.</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div className="doc-rule-grid">
              <div className="doc-rule">
                <h3>Evidence tiers</h3>
                <dl>
                  <div>
                    <dt>Strong trace</dt>
                    <dd>Enough simulated detail to compare intent and observation confidently.</dd>
                  </div>
                  <div>
                    <dt>Partial trace</dt>
                    <dd>Useful but incomplete; mismatches become review rather than fail.</dd>
                  </div>
                  <div>
                    <dt>No trace</dt>
                    <dd>Always review. It can never produce an agreeing outcome.</dd>
                  </div>
                </dl>
              </div>
              <div className="doc-rule doc-rule--emphasis">
                <h3>UNKNOWN is not SAFE</h3>
                <p>
                  The classifier keeps unknown observations in review. Demo cells marked
                  “untested” remain gaps. There is no default-safe state anywhere in the
                  workbench.
                </p>
              </div>
            </div>
          </section>

          <section id="states" className="doc-section" aria-labelledby="docs-states-title">
            <p className="eyebrow">04 · Matrix</p>
            <h2 id="docs-states-title">Reading the access matrix</h2>
            <p>
              Each cell is a scenario for one table operation and one identity. Select a cell to
              open its evidence panel. A dash means no check has been authored for that
              combination — it is a gap, not a denial.
            </p>
            <ul className="doc-legend">
              <li>
                <span className="matrix-state matrix-state--allowed">
                  <Icon name="check" size={13} /> Allowed
                </span>
                Observed access agrees with an “allow” intent.
              </li>
              <li>
                <span className="matrix-state matrix-state--denied">
                  <Icon name="minus" size={13} /> Denied
                </span>
                Observed access agrees with a “deny” intent.
              </li>
              <li>
                <span className="matrix-state matrix-state--mismatch">
                  <Icon name="alert" size={13} /> Mismatch
                </span>
                Observed access disagrees with intent, with strong evidence. Investigate.
              </li>
              <li>
                <span className="matrix-state matrix-state--review">
                  <Icon name="eye" size={13} /> Review
                </span>
                Unknown or under-evidenced. No conclusion is allowed.
              </li>
              <li>
                <span className="matrix-state matrix-state--untested">
                  <span className="matrix-cell__dot" /> Untested
                </span>
                No simulated observation exists yet.
              </li>
              <li>
                <span className="matrix-state matrix-state--privileged">
                  <Icon name="lock" size={12} /> Privileged
                </span>
                Service role; RLS bypassed and excluded from scoring.
              </li>
            </ul>
          </section>

          <section id="service-role" className="doc-section" aria-labelledby="docs-service-title">
            <p className="eyebrow">05 · Privileged access</p>
            <h2 id="docs-service-title">Why service_role is never a normal identity</h2>
            <p>
              In Supabase, the <span className="mono">service_role</span> key is privileged: it
              bypasses row-level security. Testing it as though it were “User A” would produce
              misleading results. This workbench shows service-role rows as privileged context and
              excludes them from agreement.
            </p>
            <div className="callout callout--privileged">
              <Icon name="lock" size={18} />
              <div>
                <p>
                  <strong>Rule:</strong> a service-role observation is never a pass, a fail, or
                  evidence that a normal user can reach a row. Test the same operation with a
                  regular identity to learn about policy behavior.
                </p>
                <PrivilegedNote />
              </div>
            </div>
          </section>

          <section id="privacy" className="doc-section" aria-labelledby="docs-privacy-title">
            <p className="eyebrow">06 · Data & privacy</p>
            <h2 id="docs-privacy-title">Everything stays in this browser</h2>
            <ul className="doc-list">
              <li>Demo projects, scenarios, runs and preferences are stored in local storage under <span className="mono">rls-spect-studio:v1</span>. Imported policy inventories use the same local key, but only parsed metadata and source locations are stored.</li>
              <li>Imported <span className="mono">.sql</span> files are read locally by the browser. Raw file text is not persisted after parsing; only inventory metadata is saved.</li>
              <li>No Supabase credentials, AI API keys, payment provider or backend integration exists in this build.</li>
              <li>No network scan, SQL execution, authentication or user-uploaded code execution occurs.</li>
              <li>The only network requests are for the app’s static assets and web fonts when available.</li>
              <li>Disable “Remember demo changes” in Settings to stop persisting state, delete an imported inventory from its detail page, or reset the demo to restore fixtures.</li>
              <li>Reports download locally. They are not uploaded to a reporting service.</li>
              <li>Generated pgTAP SQL and README text stay in the page preview or download locally. They contain no database credentials and are never uploaded.</li>
            </ul>
          </section>

          <section id="accessibility" className="doc-section" aria-labelledby="docs-a11y-title">
            <p className="eyebrow">07 · Accessibility</p>
            <h2 id="docs-a11y-title">Keyboard and motion</h2>
            <p>
              The workspace supports keyboard navigation, visible focus styles, a skip link and
              semantic tables. Matrix cells expose <span className="mono">aria-pressed</span> and
              announce detail changes politely. Dialogs trap focus and restore it on close.
            </p>
            <p>
              Set motion to <strong>Reduced</strong> in Settings to disable scroll reveals,
              shimmer effects and progress transitions. The app also follows your device’s
              reduced-motion preference by default.
            </p>
          </section>

          <section id="limits" className="doc-section" aria-labelledby="docs-limits-title">
            <p className="eyebrow">08 · Scope</p>
            <h2 id="docs-limits-title">Known limits</h2>
            <div className="callout callout--review">
              <Icon name="alert" size={18} />
              <div>
                <p>
                  There is no Supabase connection, authentication or live RLS execution. Demo
                  results are deterministic simulations from fictional fixtures. Static migration
                  import parses text only; it does not execute SQL, validate PostgreSQL syntax fully
                  or prove runtime policy behaviour. The pgTAP export writes files for you to run
                  locally; it does not run them or contact a database. Imported TAP output is parsed as
                  text and only records what you ran elsewhere. Do not
                  use any of these features as security assurance for a real system.
                </p>
              </div>
            </div>
            <ul className="doc-list">
              <li>Demo project metadata is authored content, not introspected.</li>
              <li>Imported inventories reflect only the supplied files; missing migrations produce incomplete results.</li>
              <li>The SQL parser supports a conservative subset and flags unsupported statements for review.</li>
              <li>Run observations are seeded simulations; they do not execute queries.</li>
              <li>Generated pgTAP files are unexecuted text. The workbench cannot confirm that a local run succeeded.</li>
              <li>The pgTAP generator refuses unsupported schemas and does not cover grants, triggers or custom claims.</li>
              <li>Reports are local HTML and print output, not signed or certified artifacts.</li>
              <li>Identity labels are fictional; no JWT or auth session is created.</li>
            </ul>
          </section>

          <section id="faq" className="doc-section" aria-labelledby="docs-faq-title">
            <p className="eyebrow">09 · FAQ</p>
            <h2 id="docs-faq-title">Questions worth asking</h2>
            <div className="faq">
              <details>
                <summary>Is this a vulnerability scanner?</summary>
                <p>
                  No. It is an RLS test workbench for comparing intent with simulated observation.
                  It does not scan, exploit or certify anything. A mismatch is an invitation to
                  investigate, not a vulnerability label.
                </p>
              </details>
              <details>
                <summary>Does it connect to my Supabase project?</summary>
                <p>
                  No. There is no credential field, network scan or SQL execution. The
                  “connections” count is always zero in this build.
                </p>
              </details>
              <details>
                <summary>Can I trust “Agrees with intent” as safe?</summary>
                <p>
                  No. It means one simulated observation matched your authored expectation with
                  evidence. It is not proof of security, coverage or policy correctness.
                </p>
              </details>
              <details>
                <summary>Why can’t I add a service-role scenario?</summary>
                <p>
                  Service role bypasses RLS, so it cannot act as a normal test identity. Existing
                  service-role examples remain visible as privileged, untested or not-applicable
                  context and are excluded from agreement.
                </p>
              </details>
              <details>
                <summary>Does importing migrations test my policies?</summary>
                <p>
                  No. The importer performs static text analysis of the files you select. It never
                  connects to a database or executes SQL. An inventory can show what the files
                  declare, but not whether those policies behave correctly at runtime.
                </p>
              </details>
              <details>
                <summary>Can a missing policy in the inventory be called vulnerable?</summary>
                <p>
                  No. A missing statement may mean the migration set is incomplete, the policy lives
                  in another file, or the parser could not read the syntax. Coverage hints are
                  prompts for investigation, not vulnerability findings.
                </p>
              </details>
              <details>
                <summary>Do generated pgTAP tests prove my RLS works?</summary>
                <p>
                  No. They are unexecuted SQL files. The workbench does not connect to a database or
                  record pgTAP output. A generated check becomes evidence only after you run it
                  locally and keep the actual result. Even then it covers the authored scenarios,
                  not every policy path or grant.
                </p>
              </details>
              <details>
                <summary>Can I run the generated tests against production?</summary>
                <p>
                  The export is designed for a disposable local Supabase database and the local
                  <span className="mono"> supabase test db</span> workflow. The studio has no
                  remote or production execution path. Do not adapt the files to a hosted project
                  without an independent review of fixtures, roles and rollback.
                </p>
              </details>
              <details>
                <summary>Why are some scenarios refused?</summary>
                <p>
                  The generator needs a complete table definition, a single UUID key, explicit RLS
                  enablement, a provable owner column and deterministic values for every required
                  fixture column. Ambiguous policies, unknown foreign keys, service-role scenarios
                  and permitted anonymous access are refused with a reason rather than guessed.
                </p>
              </details>
              <details>
                <summary>Where did my demo data go?</summary>
                <p>
                  It lives in this browser’s local storage. Clearing site data, disabling
                  persistence and resetting the demo can remove it. Reset restores the seeded
                  fictional projects.
                </p>
              </details>
              <details>
                <summary>How do I export a report?</summary>
                <p>
                  Open Reports, select a completed demo run, then use “Print / Save PDF” for the
                  browser dialog or “Download HTML” for a standalone file. Both are local exports
                  marked DEMO.
                </p>
              </details>
            </div>
          </section>

          <div className="doc-end">
            <p>Ready to explore the fictional evidence?</p>
            <Link to="/app/matrix" className="btn btn--primary btn--md">
              <span>Open the access matrix</span>
              <Icon name="arrow-right" size={16} />
            </Link>
          </div>
        </article>
      </div>
    </div>
  );
}
