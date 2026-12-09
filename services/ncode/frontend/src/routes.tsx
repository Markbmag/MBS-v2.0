import { lazy, Suspense, useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import AppShell from './shell/AppShell';
import { HomeEntry } from './launcher/HomeEntry';
import { PageSpinner } from './launcher/PageSpinner';
import { LAUNCHER_PATH } from './launcher/service';

const HomePage = lazy(() => import('./pages/HomePage'));
const SearchPage = lazy(() => import('./pages/SearchPage'));
const BrowsePage = lazy(() => import('./pages/BrowsePage'));
const QuestionsPage = lazy(() => import('./pages/QuestionsPage'));
const SqlPage = lazy(() => import('./pages/SqlPage'));
const LibraryPage = lazy(() => import('./pages/LibraryPage'));
const SavedQuestionPage = lazy(() => import('./pages/SavedQuestionPage'));
const DashboardsPage = lazy(() => import('./pages/DashboardsPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const CombinePage = lazy(() => import('./pages/CombinePage'));
const DatasetsPage = lazy(() => import('./pages/DatasetsPage'));
const XrayPage = lazy(() => import('./pages/XrayPage'));
const SubscriptionsPage = lazy(() => import('./pages/SubscriptionsPage'));
const AdminPage = lazy(() => import('./pages/AdminPage'));
const ChartGalleryPage = lazy(() => import('./pages/ChartGalleryPage'));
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
        <Route path="library" element={<LibraryPage />} />
        <Route path="library/c/:id" element={<LibraryPage />} />
        <Route path="library/archive" element={<LibraryPage archive />} />
        <Route path="questions" element={<QuestionsPage />} />
        <Route path="questions/:id" element={<SavedQuestionPage />} />
        <Route path="sql" element={<SqlPage />} />
        <Route path="combine" element={<CombinePage />} />
        <Route path="datasets" element={<DatasetsPage />} />
        <Route path="xray" element={<XrayPage />} />
        <Route path="dashboards" element={<DashboardsPage />} />
        <Route path="dashboards/:id" element={<DashboardPage />} />
        <Route path="subscriptions" element={<SubscriptionsPage />} />
        <Route path="glossary" element={<GlossaryPage />} />
        <Route path="search-admin" element={<AdminPage />} />
        <Route path="search-admin/charts" element={<ChartGalleryPage />} />
        <Route path="*" element={<Navigate to="/search-engine" replace />} />
      </Route>
    </Routes>
  );
}
