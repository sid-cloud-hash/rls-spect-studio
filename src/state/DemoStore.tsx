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
import { DEMO_RUN_PROVENANCE, prepareDemoRun } from '../lib/engine';
import type {
  DemoState,
  ImportedInventory,
  Operation,
  Project,
  Run,
  Scenario,
  Settings,
  Suite,
} from '../lib/types';

const STORAGE_KEY = 'rls-spect-studio:v1';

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
  updateSettings: (patch: Partial<Settings>) => void;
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
  resetDemo: () => void;
}

const DemoContext = createContext<DemoContextValue | null>(null);

function normalizeState(value: unknown): DemoState | null {
  if (!value || typeof value !== 'object') return null;
  const candidate = value as Partial<DemoState>;
  if (
    !Array.isArray(candidate.projects) ||
    !Array.isArray(candidate.suites) ||
    !Array.isArray(candidate.scenarios) ||
    !Array.isArray(candidate.runs)
  ) {
    return null;
  }

  const base = createInitialState();
  const projects = candidate.projects as Project[];
  if (projects.length === 0) return null;

  const runningResults = candidate.runs
    .filter((run): run is Run => Boolean(run) && run!.status === 'running')
    .flatMap((run) => run.results ?? []);

  const scenarios = (candidate.scenarios as Scenario[]).map((scenario) => {
    const rerun = runningResults.find((result) => result.scenarioId === scenario.id);
    return rerun ? { ...scenario, actual: rerun.actual, evidence: rerun.evidence } : scenario;
  });

  const runs = (candidate.runs as Run[]).map((run) => ({
    ...run,
    status: run.status === 'running' ? ('complete' as const) : run.status,
    executionMode: run.executionMode ?? 'demo-simulation',
    provenance: run.provenance ?? DEMO_RUN_PROVENANCE,
  }));

  return {
    projects,
    suites: candidate.suites as Suite[],
    scenarios,
    runs,
    settings: { ...base.settings, ...(candidate.settings ?? {}) },
    activeProjectId: projects.some((project) => project.id === candidate.activeProjectId)
      ? (candidate.activeProjectId as string)
      : projects[0].id,
    nextRunNumber:
      typeof candidate.nextRunNumber === 'number' ? candidate.nextRunNumber : base.nextRunNumber,
  };
}

function loadState(): DemoState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    return normalizeState(JSON.parse(raw)) ?? createInitialState();
  } catch {
    return createInitialState();
  }
}

function createId(prefix: string, seed: string): string {
  const slug = seed
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  return `${prefix}-${slug || 'demo'}-${Date.now().toString(36)}`;
}

export function DemoProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<DemoState>(loadState);
  const runTimers = useRef<number[]>([]);
  const nextRunRef = useRef(state.nextRunNumber);

  useEffect(() => {
    nextRunRef.current = Math.max(nextRunRef.current, state.nextRunNumber);
  }, [state.nextRunNumber]);

  useEffect(
    () => () => {
      runTimers.current.forEach((timer) => window.clearTimeout(timer));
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
    return () => media.removeEventListener('change', apply);
  }, [state.settings.theme, state.settings.motion, state.settings.density]);

  useEffect(() => {
    if (!state.settings.persistence) {
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch {
        /* storage can be unavailable in hardened browsers */
      }
      return;
    }

    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        /* keep the demo usable if storage is full or blocked */
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [state]);

  const setActiveProject = useCallback((projectId: string) => {
    setState((current) =>
      current.projects.some((project) => project.id === projectId)
        ? { ...current, activeProjectId: projectId }
        : current,
    );
  }, []);

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setState((current) => ({
      ...current,
      settings: { ...current.settings, ...patch },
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

  const createScenario = useCallback(
    (input: CreateScenarioInput) => {
      const duplicate = state.scenarios.find(
        (item) =>
          item.suiteId === input.suiteId &&
          item.table === input.table &&
          item.operation === input.operation &&
          item.identityId === input.identityId,
      );
      if (duplicate) {
        throw new Error(
          'A check for this table, operation and identity already exists in the suite.',
        );
      }

      const scenario: Scenario = {
        id: createId('scenario', `${input.table}-${input.operation}-${input.identityId}`),
        projectId: input.projectId,
        suiteId: input.suiteId,
        table: input.table,
        operation: input.operation,
        identityId: input.identityId,
        expected: input.expected,
        actual: 'not-run',
        evidence: 'none',
        rationale:
          input.rationale.trim() ||
          'Expected access recorded in the workbench. Observation will remain unknown until a demo run.',
        evidenceNotes:
          input.evidenceNotes.trim() ||
          'No observation yet. This check stays “Not tested” until a demo run.',
        origin: 'created',
        createdAt: new Date().toISOString(),
        flagged: false,
      };

      setState((current) => ({ ...current, scenarios: [...current.scenarios, scenario] }));
      return scenario;
    },
    [state.scenarios],
  );

  const toggleFlag = useCallback((scenarioId: string) => {
    setState((current) => ({
      ...current,
      scenarios: current.scenarios.map((item) =>
        item.id === scenarioId ? { ...item, flagged: !item.flagged } : item,
      ),
      runs: current.runs.map((run) => ({
        ...run,
        results: run.results.map((result) =>
          result.scenarioId === scenarioId ? { ...result, flagged: !result.flagged } : result,
        ),
      })),
    }));
  }, []);

  const startRun = useCallback(
    (suiteId: string): Run | null => {
      const suite = state.suites.find((item) => item.id === suiteId);
      const suiteScenarios = state.scenarios.filter((item) => item.suiteId === suiteId);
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
        setState((current) => ({
          ...current,
          runs: current.runs.map((run) =>
            run.id === runId ? { ...run, status: 'complete' } : run,
          ),
          scenarios: current.scenarios.map((item) => {
            const observed = prepared.scenarios.find((candidate) => candidate.id === item.id);
            return observed
              ? { ...item, actual: observed.actual, evidence: observed.evidence }
              : item;
          }),
        }));
      }, 4600);
      runTimers.current.push(timer);

      return prepared.run;
    },
    [state.suites, state.scenarios],
  );

  const resetDemo = useCallback(() => {
    runTimers.current.forEach((timer) => window.clearTimeout(timer));
    runTimers.current = [];
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      /* no-op */
    }
    const fresh = createInitialState();
    nextRunRef.current = fresh.nextRunNumber;
    setState(fresh);
  }, []);

  const activeProject = state.projects.find((project) => project.id === state.activeProjectId);

  const value = useMemo<DemoContextValue>(
    () => ({
      state,
      activeProject,
      setActiveProject,
      updateSettings,
      createProject,
      createImportedProject,
      deleteImportedProject,
      createSuite,
      createScenario,
      toggleFlag,
      startRun,
      resetDemo,
    }),
    [
      state,
      activeProject,
      setActiveProject,
      updateSettings,
      createProject,
      createImportedProject,
      deleteImportedProject,
      createSuite,
      createScenario,
      toggleFlag,
      startRun,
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
