import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { LandingDemo } from '../components/marketing/LandingDemo';
import { PolicyLattice } from '../components/marketing/PolicyLattice';
import { Brand } from '../components/ui/Brand';
import { Button } from '../components/ui/Button';
import { Icon } from '../components/ui/Icon';
import { Modal } from '../components/ui/Modal';
import { Reveal } from '../components/ui/Reveal';
import { DemoTag } from '../components/ui/StatusPill';
import { ThemeToggle } from '../components/ui/ThemeToggle';
import { useDocumentTitle } from '../lib/useDocumentTitle';

const navLinks = [
  { href: '#workflow', label: 'Workflow' },
  { href: '#demo', label: 'Interactive demo' },
  { href: '#features', label: 'Product' },
  { href: '#trust', label: 'Principles' },
  { href: '#pricing', label: 'Pricing' },
];

const plans = [
  {
    name: 'Field notes',
    price: '$0',
    cadence: 'always',
    description: 'A complete demo workbench for one developer exploring access intent.',
    features: [
      'One local demo workspace',
      'Interactive access matrix',
      'Simulated run history',
      'Print-ready demo report',
    ],
    cta: 'Enter the demo',
    featured: false,
  },
  {
    name: 'Studio',
    price: '$24',
    cadence: 'per editor / month',
    description: 'For the solo builder who wants a repeatable RLS review loop.',
    features: [
      'Everything in Field notes',
      'Multiple demo projects and suites',
      'Review queue and evidence notes',
      'Report export for every run',
    ],
    cta: 'Choose Studio',
    featured: true,
  },
  {
    name: 'Practice',
    price: '$59',
    cadence: 'per editor / month',
    description: 'A future team plan for agencies and product studios sharing evidence.',
    features: [
      'Everything in Studio',
      'Shared review notebooks',
      'Private schema packs',
      'Exportable run archive',
    ],
    cta: 'Choose Practice',
    featured: false,
  },
];

const features = [
  {
    index: '01',
    title: 'A matrix worth reading',
    description:
      'Tables and operations become the rows. Real identities become the columns. Expected access and simulated observation sit on one calm surface.',
    tag: 'Access matrix',
  },
  {
    index: '02',
    title: 'Evidence with a grain',
    description:
      'Every check records how strong its trace is. A partial trace cannot masquerade as a confident verdict, and an absent trace cannot pass.',
    tag: 'Evidence',
  },
  {
    index: '03',
    title: 'Unknown stays unknown',
    description:
      'If the workbench has no observation, the cell remains not tested or in review. There is no automatic “safe” state to hide behind.',
    tag: 'Honest states',
  },
  {
    index: '04',
    title: 'Service role, held apart',
    description:
      'Privileged access bypasses RLS. It is shown for context, marked privileged, and excluded from every user-facing agreement count.',
    tag: 'RLS correctness',
  },
  {
    index: '05',
    title: 'Runtime without risk',
    description:
      'Everything runs in this browser. Demo runs use fictional fixtures; imported migration files and test output are parsed locally as text. No credentials, no network scan, no upload and no database query.',
    tag: 'Local by design',
  },
  {
    index: '06',
    title: 'Reports that travel',
    description:
      'Turn a run into an editorial evidence sheet you can print, save as PDF or share with the reviewer who was not in the room.',
    tag: 'Review handoff',
  },
];

export default function Landing() {
  useDocumentTitle('RLS regression workbench');
  const [menuOpen, setMenuOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState<string | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('keydown', handleEscape);
    return () => window.removeEventListener('keydown', handleEscape);
  }, [menuOpen]);

  return (
    <div className="marketing">
      <a className="skip-link" href="#marketing-main">
        Skip to content
      </a>

      <header className="site-header">
        <div className="site-header__inner">
          <Brand />
          <nav className="site-nav" aria-label="Primary">
            {navLinks.map((link) => (
              <a key={link.href} href={link.href}>
                {link.label}
              </a>
            ))}
            <Link to="/app/docs">Docs</Link>
          </nav>
          <div className="site-header__actions">
            <ThemeToggle />
            <Link className="btn btn--primary btn--sm site-header__cta" to="/app">
              Open studio
              <Icon name="arrow-up-right" size={15} />
            </Link>
            <button
              className="site-menu-button"
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-expanded={menuOpen}
              aria-controls="marketing-mobile-nav"
              aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            >
              <Icon name={menuOpen ? 'close' : 'menu'} size={20} />
            </button>
          </div>
        </div>

        {menuOpen ? (
          <nav id="marketing-mobile-nav" className="mobile-nav" aria-label="Mobile primary">
            {navLinks.map((link) => (
              <a key={link.href} href={link.href} onClick={() => setMenuOpen(false)}>
                {link.label}
                <Icon name="arrow-right" size={15} />
              </a>
            ))}
            <Link to="/app/docs" onClick={() => setMenuOpen(false)}>
              Docs & help
              <Icon name="arrow-right" size={15} />
            </Link>
            <Link className="btn btn--primary btn--md" to="/app" onClick={() => setMenuOpen(false)}>
              Enter the demo workbench
            </Link>
          </nav>
        ) : null}
      </header>

      <main id="marketing-main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero__glow" aria-hidden="true" />
          <div className="hero__lattice-lines" aria-hidden="true" />
          <div className="hero__inner">
            <div className="hero__copy">
              <p className="eyebrow eyebrow--accent">The RLS regression workbench</p>
              <h1 id="hero-title" className="hero__title">
                Every row has a door.
                <span>
                  Know who <em>holds the key.</em>
                </span>
              </h1>
              <p className="hero__sub">
                RLSpect Studio helps Supabase developers define expected row access, run
                policy regressions against safe demo fixtures, and walk into review with
                evidence instead of hunches.
              </p>
              <div className="hero__actions">
                <Link className="btn btn--primary btn--lg" to="/app">
                  Enter the workbench
                  <Icon name="arrow-right" size={17} />
                </Link>
                <a className="btn btn--secondary btn--lg" href="#demo">
                  <Icon name="grid" size={16} />
                  Try the matrix
                </a>
              </div>
              <div className="hero__meta">
                <span>
                  <Icon name="lock" size={14} />
                  Demo-only · no database connected
                </span>
                <span className="hero__meta-rule" aria-hidden="true" />
                <span>
                  <Icon name="terminal" size={14} />
                  Built for Supabase Postgres
                </span>
              </div>
            </div>
            <div className="hero__visual">
              <PolicyLattice />
            </div>
          </div>
          <div className="hero__base">
            <span className="mono">01 — ACCESS SURFACE</span>
            <span className="hero__base-line" aria-hidden="true" />
            <span className="mono">DESIGNED TO STAY HONEST</span>
          </div>
        </section>

        <section className="proof-strip" aria-label="Demo workspace at a glance">
          <div className="proof-strip__inner">
            <span className="eyebrow">Inside the demo</span>
            <ul>
              <li>
                <b>37</b>
                <span>policy checks</span>
              </li>
              <li>
                <b>5</b>
                <span>identities</span>
              </li>
              <li>
                <b>7</b>
                <span>tables mapped</span>
              </li>
              <li>
                <b>0</b>
                <span>live connections</span>
              </li>
            </ul>
            <span className="proof-strip__note">
              <DemoTag /> Fictional fixtures, generated locally.
            </span>
          </div>
        </section>

        <section id="workflow" className="section workflow">
          <div className="container">
            <Reveal>
              <div className="section-intro section-intro--split">
                <div>
                  <p className="eyebrow eyebrow--accent">The workbench loop</p>
                  <h2 className="section-title serif">
                    Make access intent visible.
                    <br />
                    <em>Then keep it honest.</em>
                  </h2>
                </div>
                <p className="section-intro__copy">
                  Most policy bugs live between the sentence a team says and the predicate a
                  database enforces. This workbench gives that gap a shape: a cast, a set of
                  expectations, and evidence you can interrogate.
                </p>
              </div>
            </Reveal>

            <ol className="workflow-steps">
              <Reveal delay={0}>
                <li className="workflow-step">
                  <span className="workflow-step__index serif">01</span>
                  <div className="workflow-step__body">
                    <h3>Model the cast</h3>
                    <p>
                      Who is asking? Start with anon, two customers, a scoped editor — and keep
                      the service role visibly apart.
                    </p>
                  </div>
                  <div className="workflow-visual cast-card" aria-hidden="true">
                    <span className="cast-row">
                      <i className="cast-dot cast-dot--anon" /> Anon visitor
                      <em>no JWT</em>
                    </span>
                    <span className="cast-row">
                      <i className="cast-dot" /> Ana · User A
                      <em>owner</em>
                    </span>
                    <span className="cast-row">
                      <i className="cast-dot" /> Ben · User B
                      <em>not owner</em>
                    </span>
                    <span className="cast-row">
                      <i className="cast-dot" /> Ops editor
                      <em>staff</em>
                    </span>
                    <span className="cast-row cast-row--privileged">
                      <Icon name="lock" size={11} /> Service role
                      <em>RLS bypass</em>
                    </span>
                  </div>
                </li>
              </Reveal>

              <Reveal delay={90}>
                <li className="workflow-step">
                  <span className="workflow-step__index serif">02</span>
                  <div className="workflow-step__body">
                    <h3>Write the expectation</h3>
                    <p>
                      Define a table, an operation, an identity and the permission you intend.
                      Add the reasoning while it is still fresh.
                    </p>
                  </div>
                  <div className="workflow-visual scenario-card" aria-hidden="true">
                    <div className="scenario-card__head">
                      <span className="mono">shop.orders · SELECT</span>
                      <span className="chip chip--plain">scenario 014</span>
                    </div>
                    <div className="scenario-card__rows">
                      <span>
                        Identity <b>User B</b>
                      </span>
                      <span>
                        Expected <b className="deny-text">Deny</b>
                      </span>
                    </div>
                    <p>“Ben is a different customer. He must not see Ana’s order.”</p>
                    <div className="scenario-card__foot">
                      <span className="mono">no observation yet</span>
                      <DemoTag />
                    </div>
                  </div>
                </li>
              </Reveal>

              <Reveal delay={180}>
                <li className="workflow-step">
                  <span className="workflow-step__index serif">03</span>
                  <div className="workflow-step__body">
                    <h3>Read the evidence</h3>
                    <p>
                      Simulate a run, compare intention to observation, and separate what
                      agrees from what still needs a human. Export the whole argument.
                    </p>
                  </div>
                  <div className="workflow-visual evidence-card" aria-hidden="true">
                    <div className="evidence-card__top">
                      <span className="mono">latest demo run</span>
                      <span className="mono">87% agreement</span>
                    </div>
                    <div className="evidence-bar">
                      <span style={{ width: '72%' }} />
                      <span style={{ width: '14%' }} />
                      <span style={{ width: '8%' }} />
                    </div>
                    <div className="evidence-card__row">
                      <span>orders · User A</span>
                      <span className="status-pill status-pill--pass">
                        <span className="status-pill__dot" /> Agrees
                      </span>
                    </div>
                    <div className="evidence-card__row">
                      <span>orders · User B</span>
                      <span className="status-pill status-pill--review">
                        <span className="status-pill__dot" /> Review
                      </span>
                    </div>
                    <div className="evidence-card__row">
                      <span>invoices · Editor</span>
                      <span className="status-pill status-pill--fail">
                        <span className="status-pill__dot" /> Mismatch
                      </span>
                    </div>
                  </div>
                </li>
              </Reveal>
            </ol>

            <Reveal>
              <div className="workflow__foot">
                <span className="small text-faint">
                  Three moves. No credential file, and the studio never touches a database.
                </span>
                <Link className="link-arrow" to="/app">
                  Walk through the demo workspace
                  <Icon name="arrow-right" size={15} />
                </Link>
              </div>
            </Reveal>
          </div>
        </section>

        <section id="demo" className="section demo-section">
          <div className="container demo-layout">
            <Reveal className="demo-layout__copy">
              <div className="demo-layout__sticky">
                <p className="eyebrow eyebrow--accent">Interactive demo</p>
                <h2 className="section-title serif">
                  The matrix is
                  <br />
                  <em>the meeting.</em>
                </h2>
                <p className="section-copy">
                  Click any cell to separate what the team intended from what the demo
                  observed. Then simulate a run and watch the workbench classify evidence —
                  including the checks that are too weak to call.
                </p>
                <ul className="plain-list">
                  <li>
                    <Icon name="check" size={15} />
                    Expected permission and simulated observation stay distinct.
                  </li>
                  <li>
                    <Icon name="check" size={15} />
                    Unknown evidence remains review; a missing trace never becomes “safe.”
                  </li>
                  <li>
                    <Icon name="check" size={15} />
                    Service-role access is shown, labelled privileged and left out of scores.
                  </li>
                </ul>
                <div className="demo-layout__actions">
                  <Link className="btn btn--secondary btn--md" to="/app/matrix">
                    Open the full matrix
                    <Icon name="arrow-up-right" size={15} />
                  </Link>
                  <Link className="link-arrow" to="/app/docs">
                    How the demo works
                  </Link>
                </div>
              </div>
            </Reveal>

            <Reveal delay={100} className="demo-layout__preview">
              <LandingDemo />
            </Reveal>
          </div>
        </section>

        <section id="features" className="section features-section">
          <div className="container">
            <Reveal>
              <div className="section-intro section-intro--split">
                <div>
                  <p className="eyebrow eyebrow--accent">What it is built to answer</p>
                  <h2 className="section-title serif">
                    For the questions
                    <br />
                    <em>that arrive after launch.</em>
                  </h2>
                </div>
                <p className="section-intro__copy">
                  Not another red-dot scanner. Not a certification. A deliberate workbench
                  for the access decisions your team already made — and the evidence that
                  should back them.
                </p>
              </div>
            </Reveal>

            <div className="feature-ledger">
              {features.map((feature, index) => (
                <Reveal key={feature.index} delay={index * 40}>
                  <article className="feature-row">
                    <span className="feature-row__index mono">{feature.index}</span>
                    <div className="feature-row__content">
                      <h3>{feature.title}</h3>
                      <p>{feature.description}</p>
                    </div>
                    <span className="feature-row__tag mono">{feature.tag}</span>
                  </article>
                </Reveal>
              ))}
            </div>

            <Reveal>
              <div className="feature-quote">
                <p className="serif">
                  “A policy you cannot explain is not a policy. It is an assumption with a
                  syntax.”
                </p>
                <span className="mono">RLSpect Studio · working principle</span>
              </div>
            </Reveal>
          </div>
        </section>

        <section id="trust" className="trust-band">
          <div className="container trust-band__inner">
            <Reveal className="trust-band__copy">
              <p className="eyebrow">Principles over promises</p>
              <h2 className="serif">
                A demo that
                <br />
                <em>refuses to pretend.</em>
              </h2>
              <p>
                The studio is deliberately local. Demo identities and run outcomes are labelled
                fictional data; imported SQL and test output are parsed as text in your browser,
                never executed or uploaded. There are no credentials to paste, no database to
                scan, and no security certification hiding in the footer.
              </p>
              <div className="trust-band__actions">
                <Link className="btn btn--trust btn--md" to="/app/docs#rules">
                  Read the verification rules
                  <Icon name="arrow-right" size={16} />
                </Link>
                <Link className="trust-band__link" to="/app/settings">
                  Inspect the local demo
                  <Icon name="arrow-up-right" size={14} />
                </Link>
              </div>
            </Reveal>

            <Reveal delay={80} className="trust-ledger">
              <div className="trust-ledger__head">
                <span className="mono">Trust ledger · local build</span>
                <DemoTag />
              </div>
              {[
                'No Supabase credentials or connection strings',
                'No network scan, schema upload or code execution',
                'No AI provider or payment provider is contacted',
                'Service role is privileged and excluded from scoring',
                'Missing evidence can never resolve to a pass',
                'Every simulated result carries a visible DEMO marker',
              ].map((item, index) => (
                <div className="trust-ledger__row" key={item}>
                  <span className="mono">{String(index + 1).padStart(2, '0')}</span>
                  <Icon name="check" size={14} />
                  <p>{item}</p>
                </div>
              ))}
              <div className="trust-ledger__foot">
                <Icon name="lock" size={15} />
                <span>Your browser holds the demo state. Nothing is sent anywhere.</span>
              </div>
            </Reveal>
          </div>
        </section>

        <section id="pricing" className="section pricing-section">
          <div className="container">
            <Reveal>
              <div className="section-intro pricing-intro">
                <div>
                  <p className="eyebrow eyebrow--accent">Illustrative pricing</p>
                  <h2 className="section-title serif">
                    Small surface.
                    <br />
                    <em>Serious evidence.</em>
                  </h2>
                </div>
                <p className="section-intro__copy">
                  Nothing is sold. These mock plans only sketch a possible shape for the
                  product; the workbench is free and complete today.
                </p>
              </div>
            </Reveal>

            <div className="pricing-ledger">
              {plans.map((plan, index) => (
                <Reveal key={plan.name} delay={index * 70}>
                  <article className={`price-tier${plan.featured ? ' price-tier--featured' : ''}`}>
                    {plan.featured ? <span className="price-tier__flag">Fits the demo</span> : null}
                    <h3 className="serif">{plan.name}</h3>
                    <div className="price-tier__price">
                      <span>{plan.price}</span>
                      <small>{plan.cadence}</small>
                    </div>
                    <p className="price-tier__description">{plan.description}</p>
                    <ul>
                      {plan.features.map((feature) => (
                        <li key={feature}>
                          <Icon name="check" size={14} />
                          {feature}
                        </li>
                      ))}
                    </ul>
                    {plan.featured ? (
                      <Link className="btn btn--primary btn--md" to="/app">
                        {plan.cta}
                        <Icon name="arrow-right" size={15} />
                      </Link>
                    ) : (
                      <Button
                        variant="secondary"
                        onClick={() => setPlanOpen(plan.name)}
                        iconEnd="arrow-up-right"
                      >
                        {plan.cta}
                      </Button>
                    )}
                  </article>
                </Reveal>
              ))}
            </div>

            <div className="pricing-foot">
              <span>
                <Icon name="info" size={14} /> No checkout exists. Prices are
                fictional and never collected.
              </span>
              <span className="mono">v0.1 · local demo</span>
            </div>
          </div>
        </section>

        <section className="closing">
          <div className="closing__texture" aria-hidden="true" />
          <div className="container closing__inner">
            <Reveal>
              <p className="eyebrow eyebrow--accent">Open the workbench</p>
              <h2 className="closing__title serif">
                Make the next
                <br />
                access review <em>short.</em>
              </h2>
              <p className="closing__copy">
                37 checks, five identities and two fictional projects are already waiting.
                No signup, no database, nothing to install.
              </p>
              <div className="closing__actions">
                <Link className="btn btn--primary btn--lg" to="/app">
                  Enter the demo
                  <Icon name="arrow-right" size={17} />
                </Link>
                <Link className="btn btn--secondary btn--lg" to="/app/docs">
                  Read the guide
                </Link>
              </div>
              <span className="closing__meta">
                <DemoTag /> Fictional data only · Local-first
              </span>
            </Reveal>
          </div>
        </section>
      </main>

      <footer className="site-footer">
        <div className="container site-footer__grid">
          <div className="site-footer__brand">
            <Brand />
            <p>
              A local-first RLS regression workbench for teams who would rather see the
              evidence before the incident.
            </p>
            <span className="site-footer__status">
              <i aria-hidden="true" /> Local-only demo · no live services
            </span>
          </div>
          <div className="site-footer__columns">
            <div>
              <span className="site-footer__label mono">Product</span>
              <a href="#workflow">Workflow</a>
              <a href="#demo">Interactive demo</a>
              <a href="#features">Features</a>
              <a href="#pricing">Pricing</a>
            </div>
            <div>
              <span className="site-footer__label mono">Workbench</span>
              <Link to="/app">Overview</Link>
              <Link to="/app/matrix">Access matrix</Link>
              <Link to="/app/reports">Reports</Link>
              <Link to="/app/docs">Docs & help</Link>
            </div>
            <div>
              <span className="site-footer__label mono">Principles</span>
              <a href="#trust">Trust ledger</a>
              <Link to="/app/docs#rules">Verification rules</Link>
              <Link to="/app/settings">Settings</Link>
            </div>
          </div>
        </div>
        <div className="container site-footer__base">
          <span>© 2026 RLSpect Studio. A local demonstration.</span>
          <span>Not affiliated with Supabase. No certification implied.</span>
          <ThemeToggle withLabel />
        </div>
      </footer>

      <Modal
        open={planOpen !== null}
        onClose={() => setPlanOpen(null)}
        title={planOpen ? `${planOpen} is a fictional plan` : 'Demo pricing'}
        description="RLSpect Studio is a local frontend workbench. There is no checkout, no payment provider and no account to create."
        footer={
          <Button variant="primary" onClick={() => setPlanOpen(null)}>
            Keep exploring
          </Button>
        }
      >
        <div className="callout">
          <Icon name="info" size={17} />
          <div>
            <strong>Nothing is for sale today.</strong> The Studio and Practice tiers are
            placeholders to test information architecture. You can use every feature in
            the free demo workspace.
          </div>
        </div>
        <p className="small text-muted" style={{ marginTop: 14 }}>
          If billing is added later, it will be a separate, explicit integration. This demo
          never asks for card details.
        </p>
      </Modal>
    </div>
  );
}
