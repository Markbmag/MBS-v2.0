import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import AppShell from './shell/AppShell';
import { HomeEntry } from './launcher/HomeEntry';
import { PageSpinner } from './launcher/PageSpinner';
import { LAUNCHER_PATH } from './launcher/service';

const HomePage = lazy(() => import('./pages/HomePage'));
const SavedQuestions = lazy(() => import('./pages/SavedQuestions'));
const SavedItem = lazy(() => import('./pages/SavedItem'));
const SearchPage = lazy(() => import('./pages/SearchPage'));
const BrowsePage = lazy(() => import('./pages/BrowsePage'));
const DashboardsPage = lazy(() => import('./pages/DashboardsPage'));
const DatasetsPage = lazy(() => import('./pages/DatasetsPage'));
const GlossaryPage = lazy(() => import('./pages/GlossaryPage'));
const KanbanApp = lazy(() => import('./kanban/KanbanApp'));
const LauncherPage = lazy(() => import('./launcher/LauncherPage'));
const EMBEDDED_MBS = import.meta.env.VITE_MBS_EMBEDDED === '1';

function LegacyStartRedirect() {
  useEffect(() => { window.location.replace('/services'); }, []);
  return <PageSpinner />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route path={LAUNCHER_PATH} element={EMBEDDED_MBS ? <LegacyStartRedirect /> : <Suspense fallback={<PageSpinner />}><LauncherPage /></Suspense>} />
      <Route path="kanban/*" element={<Suspense fallback={<PageSpinner />}><KanbanApp /></Suspense>} />
      <Route element={<HomeEntry><AppShell /></HomeEntry>}>
        <Route index element={<Navigate to="/search-engine" replace />} />
        <Route path="search-engine" element={<HomePage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="browse" element={<BrowsePage />} />
        <Route path="questions" element={<SavedQuestions />} />
        <Route path="questions/:id" element={<SavedItem kind="questions" />} />
        <Route path="dashboards/:id" element={<SavedItem kind="dashboards" />} />
        <Route path="datasets" element={<DatasetsPage />} />
        <Route path="dashboards" element={<DashboardsPage />} />
        <Route path="glossary" element={<GlossaryPage />} />
        <Route path="*" element={<Navigate to="/search-engine" replace />} />
      </Route>
    </Routes>
  );
}
