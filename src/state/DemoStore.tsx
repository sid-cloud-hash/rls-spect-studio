import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  IDENTITY_KINDS,
  PROJECT_TEMPLATES,
  createInitialState,
} from '../data/fixtures';
import { prepareDemoRun } from '../lib/engine';
import {
  MAX_EVIDENCE_RECORDS,
  STORAGE_KEY,
  applyRunCompletion,
  buildScenario,
  loadPersistedState,
  normalizeState,
  pruneBackups,
} from '../lib/demoState';
import type {
  DemoState,
  ExecutionEvidence,
  ImportedInventory,
  Operation,
  Project,
  Run,
  Scenario,
  Settings,
  Suite,
} from '../lib/types';
import { useToast } from './ToastProvider';
import {
  clearDemoStorage,
  saveDemoStorage,
  type DemoStorageStatus,
} from './demoStorage';

interface CreateProjectInput {
  name: string;
  schema: string;
  description: string;
  template: 'customer' | 'content';
}

interface CreateSuiteInput {
  projectId: string;
  name: string;
  description: string;
}

interface CreateScenarioInput {
  projectId: string;
  suiteId: string;
  table: string;
  operation: Operation;
  identityId: string;
  expected: 'allow' | 'deny';
  rationale: string;
  evidenceNotes: string;
}

interface DemoContextValue {
  state: DemoState;
  activeProject: Project | undefined;
  setActiveProject: (projectId: string) => void;
  updateSettings: (patch: Partial<Omit<Settings, 'persistence'>>) => void;
  setPersistence: (enabled: boolean) => void;
  storageStatus: DemoStorageStatus;
  retryStorageClear: () => void;
  createProject: (input: CreateProjectInput) => { project: Project; suite: Suite };
  createImportedProject: (
    inventory: ImportedInventory,
    name: string,
  ) => { project: Project; suite: Suite };
  deleteImportedProject: (projectId: string) => void;
  createSuite: (input: CreateSuiteInput) => Suite;
  createScenario: (input: CreateScenarioInput) => Scenario;
  toggleFlag: (scenarioId: string) => void;
  startRun: (suiteId: string) => Run | null;
  addEvidence: (evidence: ExecutionEvidence) => void;
  removeEvidence: (evidenceId: string) => void;
  resetDemo: () => void;
}

const DemoContext = createContext<DemoContextValue | null>(null);

function createId(prefix: string, seed: string): string {
  const slug = seed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  return `${prefix}-${slug || 'demo'}-${Date.now().toString(36)}`;
}

export function DemoProvider({ children }: { children: ReactNode }) {
  const { pushToast } = useToast();
  const [boot] = useState(() => {
    const result = loadPersistedState();
    // Old copies of damaged data pile up otherwise; keep only the newest few.
    if (result.recovery?.backupKey) pruneBackups();
    return result;
  });
  const [state, setState] = useState<DemoState>(boot.state);
  const stateRef = useRef(state);
  stateRef.current = state;
  // Outcome of the last write, shown in Settings > Demo storage. It only counts for the state
  // it saved, so any newer change reads as "saving" until its own write finishes.
  const [lastWrite, setLastWrite] = useState<{
    state: DemoState;
    status: 'saved' | 'save-failed';
  } | null>(null);
  const [clearStatus, setClearStatus] = useState<'cleared' | 'clear-failed' | 'clearing'>(
    'clearing',
  );
  const runTimers = useRef<number[]>([]);
  const nextRunRef = useRef(state.nextRunNumber);
  // Unreadable saved data that could not be backed up must never be overwritten.
  const writesBlocked = useRef(boot.recovery?.backupKey === null);
  const recoveryNotified = useRef(false);
  const storageErrorShown = useRef(false);
  const fromOtherTab = useRef<DemoState | null>(null);
  // Keep session intent synchronous with the toggle, even before React rerenders.
  const remembering = useRef(boot.state.settings.persistence);
  const pendingSave = useRef<DemoState | null>(null);

  useEffect(() => {
    if (!boot.recovery || recoveryNotified.current) return;
    recoveryNotified.current = true;
    pushToast(
      boot.recovery.backupKey
        ? `Saved workbench data could not be read by this version, so demo fixtures were loaded. The original was kept in local storage under “${boot.recovery.backupKey}”.`
        : 'Saved workbench data could not be read or backed up. Demo fixtures were loaded and nothing will be saved, so the original stays untouched. Resetting the demo in Settings discards it and starts saving again.',
      'error',
    );
  }, [boot, pushToast]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      // A null value is a reset in another tab; its follow-up write carries the fresh state.
      if (!remembering.current || event.key !== STORAGE_KEY || event.newValue === null) return;
      // A newer foreign snapshot supersedes any queued write, even on immediate page hide.
      pendingSave.current = null;
      const raw = event.newValue;
      let next: DemoState | null = null;
      try {
        next = normalizeState(JSON.parse(raw), { recoverInterruptedRuns: false });
      } catch {
        /* unparseable — handled below */
      }
      if (next) {
        // The key now holds readable data, so this tab may save over it again.
        writesBlocked.current = false;
        // An incoming snapshot cannot change this tab's remembering choice.
        const synced = { ...next, settings: { ...next.settings, persistence: true } };
        fromOtherTab.current = synced;
        setState(synced);
        return;
      }
      if (writesBlocked.current) return;
      // Another tab (e.g. a newer version) wrote data this version cannot read: keep a copy
      // and stop saving, so this tab's next save or page-hide flush cannot overwrite it.
      writesBlocked.current = true;
      const { recovery } = loadPersistedState({
        getItem: () => raw,
        setItem: (key, value) => { window.localStorage.setItem(key, value); },
      });
      pushToast(
        recovery?.backupKey
          ? `Another tab saved workbench data this version cannot read. A copy was kept in local storage under “${recovery.backupKey}”, and this tab has stopped saving so it does not overwrite it.`
          : 'Another tab saved workbench data this version cannot read or back up. This tab has stopped saving so the data stays untouched. Resetting the demo in Settings discards it and starts saving again.',
        'error',
      );
    };
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener('storage', onStorage); };
  }, [pushToast]);

  useEffect(() => {
    nextRunRef.current = Math.max(nextRunRef.current, state.nextRunNumber);
  }, [state.nextRunNumber]);

  useEffect(
    () => () => {
      runTimers.current.forEach((timer) => { window.clearTimeout(timer); });
    },
    [],
  );

  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-color-scheme: light)');

    const apply = () => {
      const resolved =
        state.settings.theme === 'system' ? (media.matches ? 'paper' : 'ink') : state.settings.theme;
      root.dataset.theme = resolved;
      root.dataset.motion = state.settings.motion;
      root.dataset.density = state.settings.density;
    };

    apply();
    if (state.settings.theme !== 'system') return;
    media.addEventListener('change', apply);
    return () => { media.removeEventListener('change', apply); };
  }, [state.settings.theme, state.settings.motion, state.settings.density]);

  const flushSave = useCallback(() => {
    const pending = pendingSave.current;
    pendingSave.current = null;
    if (!pending || !remembering.current || writesBlocked.current) return;
    const status = saveDemoStorage(pending);
    setLastWrite({ state: pending, status });
    if (status === 'saved') {
      storageErrorShown.current = false;
      return;
    }
    // Keep the demo usable if storage is full or blocked, but say so once.
    if (!storageErrorShown.current) {
      storageErrorShown.current = true;
      pushToast(
        'Changes could not be saved in this browser (storage is full or blocked). They will be lost on reload.',
        'error',
      );
    }
  }, [pushToast]);

  const retryStorageClear = useCallback(() => {
    // An explicit request to clear also discards unreadable data this tab was protecting.
    const result = clearDemoStorage();
    if (result === 'cleared') writesBlocked.current = false;
    setClearStatus(result);
  }, []);

  useEffect(() => {
    if (state.settings.persistence) return;
    // Unreadable saved data that could not be backed up is never removed automatically.
    setClearStatus(writesBlocked.current ? 'clear-failed' : clearDemoStorage());
  }, [state.settings.persistence]);

  useEffect(() => {
    pendingSave.current = null;
    // State loaded from another tab is already stored; writing it back would ping-pong.
    if (writesBlocked.current || state === fromOtherTab.current) return;
    if (!remembering.current || !state.settings.persistence) return;

    pendingSave.current = state;
    const timer = window.setTimeout(flushSave, 180);
    return () => { window.clearTimeout(timer); };
  }, [state, flushSave]);

  // A reload or tab close inside the debounce window must not drop the last change.
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushSave();
    };
    window.addEventListener('pagehide', flushSave);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flushSave);
      document.removeEventListener('visibilitychange', onVisibility);
      flushSave();
    };
  }, [flushSave]);

  const storageStatus: DemoStorageStatus = state.settings.persistence
    ? lastWrite?.state === state
      ? lastWrite.status
      : writesBlocked.current
        ? 'save-failed'
        : state === fromOtherTab.current
          ? 'saved'
          : 'saving'
    : clearStatus;

  const setActiveProject = useCallback((projectId: string) => {
    setState((current) =>
      current.projects.some((project) => project.id === projectId)
        ? { ...current, activeProjectId: projectId }
        : current,
    );
  }, []);

  const updateSettings = useCallback((patch: Partial<Omit<Settings, 'persistence'>>) => {
    setState((current) => ({
      ...current,
      settings: { ...current.settings, ...patch },
    }));
  }, []);

  const setPersistence = useCallback((enabled: boolean) => {
    remembering.current = enabled;
    // Drop a queued write even before React runs the previous effect's cleanup.
    pendingSave.current = null;
    if (!enabled) setClearStatus('clearing');
    setState((current) => ({
      ...current,
      settings: { ...current.settings, persistence: enabled },
    }));
  }, []);

  const createProject = useCallback((input: CreateProjectInput) => {
    const createdAt = new Date().toISOString();
    const template = PROJECT_TEMPLATES[input.template];
    const project: Project = {
      id: createId('proj', input.schema),
      name: input.name.trim(),
      schema: input.schema.trim(),
      description: input.description.trim() || 'A local-only demo project with a clean schema.',
      template: input.template,
      tables: template.tables.map((table) => ({
        ...table,
        columns: table.columns.map((column) => ({ ...column })),
      })),
      createdAt,
    };
    const suite: Suite = {
      id: createId('suite', `${input.schema}-first-pass`),
      projectId: project.id,
      name: 'First pass',
      description: 'A safe place to define expected access before the first demo run.',
      createdAt,
    };
    setState((current) => ({
      ...current,
      projects: [...current.projects, project],
      suites: [...current.suites, suite],
      activeProjectId: project.id,
    }));
    return { project, suite };
  }, []);

  const createImportedProject = useCallback((inventory: ImportedInventory, name: string) => {
    const createdAt = new Date().toISOString();
    const schemas = Array.from(new Set(inventory.tables.map((table) => table.schema))).sort();
    const project: Project = {
      id: createId('proj', `${schemas[0] ?? 'imported'}-sql`),
      name: name.trim() || 'Imported policy set',
      schema: schemas.length === 0 ? 'no tables' : schemas.join(', '),
      description: `Static policy import from ${inventory.files.length} .sql file${
        inventory.files.length === 1 ? '' : 's'
      }. Parsed locally; no database was contacted and no policy was runtime-tested.`,
      template: 'imported',
      tables: inventory.tables.map((table) => ({
        name: table.displayName,
        schema: table.schema,
        columns: table.columns.map((column) => ({ ...column })),
        policyCount: table.policies.length,
        rlsEnabled: table.rls === 'enabled',
        rlsState: table.rls,
        columnsComplete: table.columnsComplete,
        primaryKey: [...table.primaryKey],
        note: !table.definedInFiles
          ? 'Referenced by a policy, but no CREATE TABLE was found in the supplied files.'
          : table.rls === 'enabled'
            ? 'RLS is enabled in the supplied files. This is static metadata, not a runtime result.'
            : table.rls === 'disabled'
              ? 'RLS is explicitly disabled in the supplied files.'
              : 'No ENABLE/DISABLE ROW LEVEL SECURITY statement was found in the supplied files.',
      })),
      createdAt,
      importedInventory: inventory,
    };
    const suite: Suite = {
      id: createId('suite', `${project.name}-checks`),
      projectId: project.id,
      name: 'Imported checks',
      description:
        'Suggested checks for the imported policy inventory. Suggestions only — run the local demo to produce clearly labelled simulated observations.',
      createdAt,
    };
    setState((current) => ({
      ...current,
      projects: [...current.projects, project],
      suites: [...current.suites, suite],
      activeProjectId: project.id,
    }));
    return { project, suite };
  }, []);

  const deleteImportedProject = useCallback((projectId: string) => {
    setState((current) => {
      const target = current.projects.find((project) => project.id === projectId);
      if (!target || target.template !== 'imported') return current;
      const projects = current.projects.filter((project) => project.id !== projectId);
      return {
        ...current,
        projects,
        suites: current.suites.filter((suite) => suite.projectId !== projectId),
        scenarios: current.scenarios.filter((scenario) => scenario.projectId !== projectId),
        runs: current.runs.filter((run) => run.projectId !== projectId),
        evidence: current.evidence.filter(
          (item) => item.packIdentity?.projectId !== projectId,
        ),
        activeProjectId:
          current.activeProjectId === projectId
            ? (projects[0]?.id ?? '')
            : current.activeProjectId,
      };
    });
  }, []);

  const createSuite = useCallback((input: CreateSuiteInput) => {
    const suite: Suite = {
      id: createId('suite', input.name),
      projectId: input.projectId,
      name: input.name.trim(),
      description:
        input.description.trim() || 'A local demo suite. Add expected access checks next.',
      createdAt: new Date().toISOString(),
    };
    setState((current) => ({ ...current, suites: [...current.suites, suite] }));
    return suite;
  }, []);

  const createScenario = useCallback((input: CreateScenarioInput) => {
    const id = createId('scenario', `${input.table}-${input.operation}-${input.identityId}`);
    const createdAt = new Date().toISOString();
    // Throws on a duplicate for the caller; the updater re-checks against the latest state.
    const scenario = buildScenario(input, stateRef.current.scenarios, id, createdAt);
    setState((current) => {
      try {
        buildScenario(input, current.scenarios, id, createdAt);
      } catch {
        return current;
      }
      return { ...current, scenarios: [...current.scenarios, scenario] };
    });
    return scenario;
  }, []);

  const toggleFlag = useCallback((scenarioId: string) => {
    setState((current) => ({
      ...current,
      scenarios: current.scenarios.map((item) =>
        item.id === scenarioId ? { ...item, flagged: !item.flagged } : item,
      ),
    }));
  }, []);

  const startRun = useCallback(
    (suiteId: string): Run | null => {
      const { suites, scenarios } = stateRef.current;
      const suite = suites.find((item) => item.id === suiteId);
      const suiteScenarios = scenarios.filter((item) => item.suiteId === suiteId);
      if (!suite || suiteScenarios.length === 0) return null;

      const runNumber = nextRunRef.current;
      nextRunRef.current = runNumber + 1;
      const runId = `RUN-${String(runNumber).padStart(4, '0')}`;

      const prepared = prepareDemoRun({
        runId,
        projectId: suite.projectId,
        suiteId,
        scenarios: suiteScenarios,
        identityKinds: IDENTITY_KINDS,
      });

      setState((current) => ({
        ...current,
        runs: [prepared.run, ...current.runs],
        nextRunNumber: nextRunRef.current,
      }));

      const timer = window.setTimeout(() => {
        setState((current) => applyRunCompletion(current, runId, prepared.scenarios));
      }, 4600);
      runTimers.current.push(timer);

      return prepared.run;
    },
    [],
  );

  const addEvidence = useCallback((evidence: ExecutionEvidence) => {
    setState((current) => ({
      ...current,
      evidence: [evidence, ...current.evidence].slice(0, MAX_EVIDENCE_RECORDS),
    }));
  }, []);

  const removeEvidence = useCallback((evidenceId: string) => {
    setState((current) => ({
      ...current,
      evidence: current.evidence.filter((item) => item.id !== evidenceId),
    }));
  }, []);

  const resetDemo = useCallback(() => {
    runTimers.current.forEach((timer) => { window.clearTimeout(timer); });
    runTimers.current = [];
    pendingSave.current = null;
    const cleared = clearDemoStorage();
    if (cleared === 'cleared') writesBlocked.current = false;
    const fresh = createInitialState();
    nextRunRef.current = fresh.nextRunNumber;
    if (!stateRef.current.settings.persistence) setClearStatus(cleared);
    setState({
      ...fresh,
      settings: { ...fresh.settings, persistence: stateRef.current.settings.persistence },
    });
  }, []);

  const activeProject = state.projects.find((project) => project.id === state.activeProjectId);

  const value = useMemo<DemoContextValue>(
    () => ({
      state,
      activeProject,
      setActiveProject,
      updateSettings,
      setPersistence,
      storageStatus,
      retryStorageClear,
      createProject,
      createImportedProject,
      deleteImportedProject,
      createSuite,
      createScenario,
      toggleFlag,
      startRun,
      addEvidence,
      removeEvidence,
      resetDemo,
    }),
    [
      state,
      activeProject,
      setActiveProject,
      updateSettings,
      setPersistence,
      storageStatus,
      retryStorageClear,
      createProject,
      createImportedProject,
      deleteImportedProject,
      createSuite,
      createScenario,
      toggleFlag,
      startRun,
      addEvidence,
      removeEvidence,
      resetDemo,
    ],
  );

  return <DemoContext.Provider value={value}>{children}</DemoContext.Provider>;
}

export function useDemo(): DemoContextValue {
  const context = useContext(DemoContext);
  if (!context) throw new Error('useDemo must be used inside DemoProvider');
  return context;
}
