import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHeader } from '../components/ui/PageHeader';
import { Button } from '../components/ui/Button';
import { Icon, type IconName } from '../components/ui/Icon';
import { DemoTag } from '../components/ui/StatusPill';
import { Modal } from '../components/ui/Modal';
import { useDemo } from '../state/DemoStore';
import { DEMO_STORAGE_MESSAGE } from '../state/demoStorage';
import { useToast } from '../state/ToastProvider';
import { initials } from '../lib/format';
import { cx } from '../lib/cx';
import { useDocumentTitle } from '../lib/useDocumentTitle';
import type { Settings as SettingsShape } from '../lib/types';

const THEMES: { value: SettingsShape['theme']; label: string; hint: string; icon: IconName }[] = [
  { value: 'ink', label: 'Ink', hint: 'Deep charcoal workspace', icon: 'moon' },
  { value: 'paper', label: 'Paper', hint: 'Warm ivory workspace', icon: 'sun' },
  { value: 'system', label: 'System', hint: 'Follow device preference', icon: 'panel-left' },
];

const MOTION: { value: SettingsShape['motion']; label: string; hint: string; icon: IconName }[] = [
  { value: 'full', label: 'Full', hint: 'Subtle reveals and transitions', icon: 'spark' },
  { value: 'reduced', label: 'Reduced', hint: 'No reveals or animated progress', icon: 'minus' },
];

const DENSITY: { value: SettingsShape['density']; label: string; hint: string; icon: IconName }[] =
  [
    { value: 'comfortable', label: 'Comfortable', hint: 'Roomy rows and panels', icon: 'layers' },
    { value: 'compact', label: 'Compact', hint: 'Tighter data tables', icon: 'grid' },
  ];

export function Settings() {
  useDocumentTitle('Settings');
  const { state, updateSettings, setPersistence, storageStatus, retryStorageClear, resetDemo } =
    useDemo();
  const { pushToast } = useToast();
  const navigate = useNavigate();
  const [displayName, setDisplayName] = useState(state.settings.displayName);
  const [nameError, setNameError] = useState('');
  const [resetOpen, setResetOpen] = useState(false);

  const saveName = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (displayName.trim().length < 2) {
      setNameError('Use at least 2 characters for the demo display name.');
      return;
    }
    setNameError('');
    updateSettings({ displayName: displayName.trim() });
    pushToast(
      'Demo display name updated for this session. See Demo storage for save status.',
      'success',
    );
  };

  const confirmReset = () => {
    resetDemo();
    setResetOpen(false);
    setDisplayName('Mira Chen');
    pushToast(
      'Demo reset to the seeded fictional fixtures for this session. No database was touched.',
      'success',
    );
    navigate('/app');
  };

  return (
    <div className="page">
      <PageHeader
        eyebrow="Preferences"
        title={
          <>
            Make the workbench <em className="serif-italic">yours.</em>
          </>
        }
        description="Appearance, motion and density can be remembered in this browser only. These are demo preferences, not account settings."
        meta={
          <>
            <DemoTag />
            <span>Local preferences</span>
            <span>No account</span>
          </>
        }
        actions={
          <Link to="/app/docs" className="btn btn--secondary btn--md">
            <Icon name="book" size={17} />
            <span>Read the guide</span>
          </Link>
        }
      />

      <div className="settings-layout">
        <div className="settings-main">
          <section className="panel settings-panel" aria-labelledby="settings-appearance">
            <div className="panel__head">
              <p className="eyebrow">Appearance</p>
              <h2 className="panel__title" id="settings-appearance">
                Theme, motion and density
              </h2>
              <p className="panel__description">
                Changes apply immediately. Check Demo storage to confirm they were saved.
              </p>
            </div>

            <div className="setting-group">
              <div className="setting-group__head">
                <h3>Theme</h3>
                <p>
                  Ink is the default analytical environment. Paper is a warm ivory alternative.
                  System follows <span className="mono">prefers-color-scheme</span>.
                </p>
              </div>
              <div className="segmented" role="group" aria-label="Theme">
                {THEMES.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={cx(
                      'setting-option',
                      state.settings.theme === option.value && 'is-selected',
                    )}
                    aria-pressed={state.settings.theme === option.value}
                    onClick={() => { updateSettings({ theme: option.value }); }}
                  >
                    <span
                      className={cx(
                        'setting-option__swatch',
                        `setting-option__swatch--${option.value}`,
                      )}
                      aria-hidden="true"
                    />
                    <span className="setting-option__label">
                      <Icon name={option.icon} size={15} />
                      {option.label}
                    </span>
                    <span className="setting-option__hint">{option.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="setting-group">
              <div className="setting-group__head">
                <h3>Motion</h3>
                <p>
                  Reduced removes scroll reveals, scan shimmer and progress animation while keeping
                  every control usable.
                </p>
              </div>
              <div className="segmented segmented--two" role="group" aria-label="Motion">
                {MOTION.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={cx(
                      'setting-option',
                      state.settings.motion === option.value && 'is-selected',
                    )}
                    aria-pressed={state.settings.motion === option.value}
                    onClick={() => { updateSettings({ motion: option.value }); }}
                  >
                    <span className="setting-option__label">
                      <Icon name={option.icon} size={15} />
                      {option.label}
                    </span>
                    <span className="setting-option__hint">{option.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="setting-group">
              <div className="setting-group__head">
                <h3>Density</h3>
                <p>Compact tightens table rows for wide screens. Type sizes remain readable.</p>
              </div>
              <div className="segmented segmented--two" role="group" aria-label="Data density">
                {DENSITY.map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    className={cx(
                      'setting-option',
                      state.settings.density === option.value && 'is-selected',
                    )}
                    aria-pressed={state.settings.density === option.value}
                    onClick={() => { updateSettings({ density: option.value }); }}
                  >
                    <span className="setting-option__label">
                      <Icon name={option.icon} size={15} />
                      {option.label}
                    </span>
                    <span className="setting-option__hint">{option.hint}</span>
                  </button>
                ))}
              </div>
            </div>
          </section>

          <section className="panel settings-panel" aria-labelledby="settings-profile">
            <div className="panel__head">
              <p className="eyebrow">Demo profile</p>
              <h2 className="panel__title" id="settings-profile">
                Display name
              </h2>
              <p className="panel__description">
                Used in the workspace header and as the default report author. This does not create
                an account or authenticate you.
              </p>
            </div>
            <form className="settings-inline-form" onSubmit={saveName} noValidate>
              <span className="avatar avatar--lg" aria-hidden="true">
                {initials(displayName)}
              </span>
              <div className="field">
                <label htmlFor="display-name">Display name</label>
                <input
                  id="display-name"
                  value={displayName}
                  maxLength={40}
                  onChange={(event) => {
                    setDisplayName(event.target.value);
                    if (nameError) setNameError('');
                  }}
                  aria-invalid={Boolean(nameError)}
                  aria-describedby={nameError ? 'display-name-error' : undefined}
                />
                {nameError ? (
                  <p className="field-error" id="display-name-error">
                    {nameError}
                  </p>
                ) : (
                  <p className="field-hint">Fictional demo identity. Never treated as real auth.</p>
                )}
              </div>
              <Button type="submit" variant="secondary">
                Save name
              </Button>
            </form>
          </section>

          <section className="panel settings-panel" aria-labelledby="settings-data">
            <div className="panel__head">
              <p className="eyebrow">Local data</p>
              <h2 className="panel__title" id="settings-data">
                Demo storage
              </h2>
              <p className="panel__description">
                When remembered, projects, checks, runs and preferences are stored under{' '}
                <span className="mono">rls-spect-studio:v1</span> in this browser.
              </p>
            </div>
            <ul className="settings-stats">
              <li>
                <strong>{state.projects.length}</strong>
                <span>demo projects</span>
              </li>
              <li>
                <strong>{state.suites.length}</strong>
                <span>demo suites</span>
              </li>
              <li>
                <strong>{state.scenarios.length}</strong>
                <span>checks</span>
              </li>
              <li>
                <strong>{state.runs.length}</strong>
                <span>demo runs</span>
              </li>
            </ul>
            <label className="switch-field">
              <input
                type="checkbox"
                checked={state.settings.persistence}
                onChange={(event) => { setPersistence(event.target.checked); }}
                aria-describedby="demo-storage-status"
              />
              <span className="switch" aria-hidden="true" />
              <span className="switch-field__copy">
                Remember demo changes in this browser
                <small>
                  Turning this off clears the saved copy and keeps this tab’s changes in memory.
                  Other open tabs with remembering on can still save their own changes.
                </small>
              </span>
            </label>
            <p className="muted small" id="demo-storage-status" role="status">
              {DEMO_STORAGE_MESSAGE[storageStatus]}
            </p>
            {storageStatus === 'clear-failed' && (
              <Button variant="secondary" onClick={retryStorageClear}>
                Retry clearing saved demo data
              </Button>
            )}
            <div className="settings-danger">
              <div>
                <h3>Reset demo</h3>
                <p>
                  Discard created projects, suites, checks and runs, then restore the fictional
                  fixtures. Preferences are also reset.
                </p>
              </div>
              <Button variant="danger" icon="alert" onClick={() => { setResetOpen(true); }}>
                Reset demo data
              </Button>
            </div>
          </section>
        </div>

        <aside className="settings-side">
          <section className="panel panel--side" aria-labelledby="settings-boundaries">
            <div className="panel__head">
              <p className="eyebrow">Scope</p>
              <h2 className="panel__title panel__title--sm" id="settings-boundaries">
                What settings cannot do
              </h2>
            </div>
            <ul className="settings-boundaries">
              <li>
                <Icon name="x" size={15} />
                No Supabase connection or credential is stored.
              </li>
              <li>
                <Icon name="x" size={15} />
                No authentication, account or payment settings.
              </li>
              <li>
                <Icon name="x" size={15} />
                No telemetry or analytics is sent anywhere.
              </li>
              <li>
                <Icon name="check" size={15} />
                Preferences and fictional demo records only.
              </li>
            </ul>
          </section>

          <section className="panel panel--side" aria-labelledby="settings-keys">
            <div className="panel__head">
              <h2 className="panel__title panel__title--sm" id="settings-keys">
                Keyboard notes
              </h2>
            </div>
            <dl className="shortcut-list">
              <div>
                <dt>Skip to content</dt>
                <dd className="mono">Tab</dd>
              </div>
              <div>
                <dt>Close dialog</dt>
                <dd className="mono">Esc</dd>
              </div>
              <div>
                <dt>Move through matrix</dt>
                <dd className="mono">Tab / Shift+Tab</dd>
              </div>
              <div>
                <dt>Open matrix cell</dt>
                <dd className="mono">Enter / Space</dd>
              </div>
            </dl>
            <p className="muted small">
              Focus is always visible. Reduced motion also respects your operating system setting.
            </p>
          </section>

          <div className="callout callout--quiet">
            <Icon name="shield" size={18} />
            <p>
              This is a local workbench. Nothing here certifies security or tests a real
              Supabase database.
            </p>
          </div>
        </aside>
      </div>

      <Modal
        open={resetOpen}
        onClose={() => { setResetOpen(false); }}
        title="Reset all demo data?"
        description="This restores the seeded fictional projects and preferences. Created demo records in this browser will be discarded."
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => { setResetOpen(false); }}>
              Keep my demo
            </Button>
            <Button variant="danger" icon="alert" onClick={confirmReset}>
              Reset demo data
            </Button>
          </>
        }
      >
        <ul className="settings-reset-list">
          <li>Created demo projects, suites and scenarios are removed.</li>
          <li>Demo run history is replaced with the seeded examples.</li>
          <li>
            Theme, motion, density and display name return to defaults. Your remembering choice
            stays the same.
          </li>
          <li>No real database, account or file outside this browser is affected.</li>
        </ul>
      </Modal>
    </div>
  );
}
