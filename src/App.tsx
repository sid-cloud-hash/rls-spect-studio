import { Suspense, lazy, useEffect, type ReactNode } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './components/ui/ErrorBoundary';
import Landing from './pages/Landing';
import { NotFound } from './pages/NotFound';
import { DemoProvider } from './state/DemoStore';
import { ToastProvider } from './state/ToastProvider';

const WorkspaceRoutes = lazy(() => import('./pages/WorkspaceRoutes'));

function ScrollToTop() {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [pathname]);

  return null;
}

const lazyWorkspace = (
  <Suspense fallback={<p className="small muted" aria-busy="true">Loading workspace…</p>}>
    <WorkspaceRoutes />
  </Suspense>
);

/** `workspace` lets tests render the /app routes eagerly (renderToString cannot resolve lazy). */
export function AppRoutes({ workspace = lazyWorkspace }: { workspace?: ReactNode }) {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/app/*" element={workspace} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}

/** Vite's base URL without its trailing slash, e.g. '/rls-spect-studio' on GitHub Pages. */
const ROUTER_BASENAME = import.meta.env.BASE_URL.replace(/\/$/, '');

export default function App() {
  return (
    <ErrorBoundary>
      <BrowserRouter basename={ROUTER_BASENAME || '/'}>
        <ToastProvider>
          <DemoProvider>
            <AppRoutes />
          </DemoProvider>
        </ToastProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}
