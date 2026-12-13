import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import { IDENTITY_KINDS } from '../../data/fixtures';
import { classifyScenario } from '../../lib/classify';
import { cx } from '../../lib/cx';
import { initials } from '../../lib/format';
import { useDemo } from '../../state/DemoStore';
import { Brand } from '../ui/Brand';
import { PageErrorBoundary } from '../ui/ErrorBoundary';
import { DemoTag } from '../ui/StatusPill';
import { Icon, type IconName } from '../ui/Icon';
import { ThemeToggle } from '../ui/ThemeToggle';

interface NavItem {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
  badge?: number;
}

const navGroups: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Workbench',
    items: [
      { to: '/app', label: 'Overview', icon: 'activity', end: true },
      { to: '/app/projects', label: 'Projects', icon: 'database' },
      { to: '/app/import', label: 'Import migrations', icon: 'file' },
      { to: '/app/inventory', label: 'Policy inventory', icon: 'shield' },
      { to: '/app/suites', label: 'Test suites', icon: 'layers' },
      { to: '/app/matrix', label: 'Access matrix', icon: 'grid' },
      { to: '/app/runs', label: 'Runs', icon: 'terminal' },
      { to: '/app/test-pack', label: 'Test pack', icon: 'download' },
      { to: '/app/evidence', label: 'Execution evidence', icon: 'shield' },
      { to: '/app/reports', label: 'Reports', icon: 'file' },
    ],
  },
  {
    label: 'Guide',
    items: [
      { to: '/app/docs', label: 'Docs & help', icon: 'book' },
      { to: '/app/settings', label: 'Settings', icon: 'settings' },
    ],
  },
];

function useBreadcrumb(): string {
  const { pathname } = useLocation();
  if (pathname === '/app') return 'Overview';
  if (pathname.startsWith('/app/projects')) return 'Projects';
  if (pathname.startsWith('/app/import')) return 'Import migrations';
  if (pathname.startsWith('/app/inventory')) return 'Policy inventory';
  if (pathname.startsWith('/app/suites')) return 'Test suites';
  if (pathname.startsWith('/app/matrix')) return 'Access matrix';
  if (pathname.startsWith('/app/runs/')) return 'Run evidence';
  if (pathname.startsWith('/app/runs')) return 'Runs';
  if (pathname.startsWith('/app/test-pack')) return 'Test pack';
  if (pathname.startsWith('/app/evidence/')) return 'Evidence record';
  if (pathname.startsWith('/app/evidence')) return 'Execution evidence';
  if (pathname.startsWith('/app/reports')) return 'Reports';
  if (pathname.startsWith('/app/scenarios')) return 'Scenario builder';
  if (pathname.startsWith('/app/docs')) return 'Docs & help';
  if (pathname.startsWith('/app/settings')) return 'Settings';
  return 'Workbench';
}

export function AppLayout() {
  const { state, activeProject, setActiveProject } = useDemo();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const breadcrumb = useBreadcrumb();

  const attentionCount = activeProject
    ? state.scenarios.filter((scenario) => {
        if (scenario.projectId !== activeProject.id) return false;
        const outcome = classifyScenario({
          identityKind: IDENTITY_KINDS[scenario.identityId] ?? 'authenticated',
          expected: scenario.expected,
          actual: scenario.actual,
          evidence: scenario.evidence,
        });
        return outcome === 'review' || outcome === 'fail';
      }).length
    : 0;

  useEffect(() => {
    setDrawerOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    if (!drawerOpen) return;
    document.body.classList.add('drawer-open');
    const sidebar = sidebarRef.current;
    const menuButton = menuButtonRef.current;
    const frame = window.requestAnimationFrame(() => closeButtonRef.current?.focus());

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDrawerOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !sidebarRef.current) return;
      const nodes = Array.from(
        sidebarRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), select, [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((node) => node.offsetParent !== null);
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      window.cancelAnimationFrame(frame);
      document.body.classList.remove('drawer-open');
      document.removeEventListener('keydown', handleKeyDown);
      // Return focus to the menu button unless the user already moved it elsewhere.
      const active = document.activeElement;
      if (!active || active === document.body || sidebar?.contains(active)) {
        menuButton?.focus();
      }
    };
  }, [drawerOpen]);

  return (
    <div className="app-shell">
      <a className="skip-link" href="#app-main">
        Skip to workspace content
      </a>

      {drawerOpen ? (
        <button
          type="button"
          className="sidebar-scrim"
          onClick={() => { setDrawerOpen(false); }}
          aria-label="Close navigation"
          tabIndex={-1}
        />
      ) : null}

      <aside
        ref={sidebarRef}
        id="app-sidebar"
        className={cx('sidebar', drawerOpen && 'is-open')}
      >
        <div className="sidebar__head">
          <Brand to="/app" />
          <button
            ref={closeButtonRef}
            type="button"
            className="sidebar__close"
            onClick={() => { setDrawerOpen(false); }}
            aria-label="Close navigation"
          >
            <Icon name="close" size={18} />
          </button>
        </div>

        <div className="sidebar__workspace">
          <span className="mono">Demo workspace</span>
          <strong>Lattice field notes</strong>
          <span className="sidebar__workspace-meta">
            <DemoTag /> Local only
          </span>
        </div>

        <nav className="side-nav" aria-label="Workbench">
          {navGroups.map((group) => (
            <div className="side-nav__group" key={group.label}>
              <span className="side-nav__label mono">{group.label}</span>
              {group.items.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end ?? false}
                  className={({ isActive }) => cx('side-nav__item', isActive && 'is-active')}
                  onClick={() => { setDrawerOpen(false); }}
                >
                  <Icon name={item.icon} size={16} />
                  <span>{item.label}</span>
                  {item.to === '/app/matrix' && attentionCount > 0 ? (
                    <span
                      className="side-nav__count"
                      title={`${attentionCount} checks need attention`}
                      aria-label={`${attentionCount} checks need attention`}
                    >
                      {attentionCount}
                    </span>
                  ) : null}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        <div className="sidebar__foot">
          <div className="sidebar__demo">
            <Icon name="shield" size={15} />
            <p>Fictional fixtures only. No production database is connected.</p>
          </div>
          <Link to="/app/settings" className="sidebar__user">
            <span className="avatar" aria-hidden="true">{initials(state.settings.displayName)}</span>
            <span className="sidebar__user-copy">
              <strong>{state.settings.displayName}</strong>
              <small>Demo profile</small>
            </span>
            <Icon name="arrow-up-right" size={14} />
          </Link>
        </div>
      </aside>

      <div className="app-body">
        <header className="app-topbar">
          <div className="app-topbar__left">
            <button
              ref={menuButtonRef}
              type="button"
              className="topbar-menu"
              onClick={() => { setDrawerOpen(true); }}
              aria-expanded={drawerOpen}
              aria-controls="app-sidebar"
              aria-label="Open navigation"
            >
              <Icon name="menu" size={19} />
            </button>
            <span className="app-topbar__crumb">
              <span>Studio</span>
              <Icon name="chevron-down" size={11} className="crumb-divider" />
              <strong>{breadcrumb}</strong>
            </span>
          </div>

          <div className="app-topbar__right">
            <label className="project-switcher">
              <span className="sr-only">Active demo project</span>
              <Icon name="database" size={14} />
              <select
                value={state.activeProjectId}
                onChange={(event) => { setActiveProject(event.target.value); }}
              >
                {state.projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.name}
                  </option>
                ))}
              </select>
              <Icon name="chevron-down" size={12} />
            </label>
            <span className="topbar-demo">
              <DemoTag />
              <span>Local fixtures</span>
            </span>
            <ThemeToggle />
            <Link
              to="/app/settings"
              className="avatar avatar--sm"
            >
              {/* No aria-label: the accessible name must contain the visible initials (WCAG 2.5.3). */}
              <span aria-hidden="true">{initials(state.settings.displayName)}</span>
              <span className="sr-only">Open settings for {state.settings.displayName}</span>
            </Link>
          </div>
        </header>

        <main id="app-main" className="app-main" tabIndex={-1}>
          <PageErrorBoundary key={location.pathname}>
            <Outlet />
          </PageErrorBoundary>
        </main>

        <footer className="app-footer">
          <span>RLSpect Studio · local workbench</span>
          <span>
            Demo checks and identities are fictional. Files you import are read in this
            browser, and no database is ever queried.
          </span>
          <Link to="/app/docs#rules">Verification rules</Link>
        </footer>
      </div>
    </div>
  );
}
