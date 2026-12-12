import React, { lazy } from 'react';
import { Routes, Route, Navigate, Link } from 'react-router-dom';
import WorkspaceGate from './features/access/WorkspaceGate';
import Layout from './features/navigation/Layout';
import PageErrorBoundary from './components/PageErrorBoundary';

// Страницы загружаются, только когда их открывают (главная — сразу).
import { ServiceHub, DevelopmentPage } from './features/navigation/ServiceHub';
import HomePage from './features/navigation/HomePage';
const ButterflyReportPage = lazy(() => import('./features/quality/butterfly/ButterflyReportPage'));
const ECToolReportPage = lazy(() => import('./features/quality/ECToolReportPage'));
const AlignmentReport = lazy(() => import('./features/quality/AlignmentReport'));
const RepassClosureRate = lazy(() => import('./features/quality/RepassClosureRate'));
const DrrLogisticsHistoryPage = lazy(() => import('./features/quality/drr/DrrLogisticsHistoryPage'));
const WorkshopUpdate = lazy(() => import('./features/quality/WorkshopUpdate'));
const BalancePage = lazy(() => import('./features/balance/BalancePage'));
const IdmsAnalyticsPage = lazy(() => import('./features/idms/IdmsAnalyticsPage'));
const AdminPage = lazy(() => import('./features/admin/AdminPage')); // /admin — по специальному паролю
const ReportPage = lazy(() => import('./features/quality/ReportPage'));
const DailyTopPage = lazy(() => import('./features/quality/DailyTopPage'));
const ModelStatusPage = lazy(() => import('./features/quality/ModelStatusPage'));
const CheckpointMapPage = lazy(() => import('./features/quality/CheckpointMapPage'));
const SgpAuditPage = lazy(() => import('./features/quality/SgpAuditPage'));
const MppWeeklyTopPage = lazy(() => import('./features/quality/MppWeeklyTopPage'));
const PartDefectSearchPage = lazy(() => import('./features/quality/PartDefectSearchPage'));
const DrrReportPage = lazy(() => import('./features/quality/drr/DrrReportPage'));
const DailyDashboardPage = lazy(() => import('./features/quality/DailyDashboardPage'));
const WarrantyPage = lazy(() => import('./features/quality/WarrantyPage'));
const TLMapPage = lazy(() => import('./features/quality/TLMapPage'));
const HoldsSgpPage = lazy(() => import('./features/quality/HoldsSgpPage'));
const SgpManagementPage = lazy(() => import('./features/quality/SgpManagementPage'));
const DrrCp7DashboardPage = lazy(() => import('./features/quality/drr/DrrCp7DashboardPage'));
import favicon from './assets/weblog.png';
const DrrCp7HistoryPage = lazy(() => import('./features/quality/drr/DrrCp7HistoryPage'));
const DrrCp8DashboardPage = lazy(() => import('./features/quality/drr/DrrCp8DashboardPage'));
const DrrTLDashboardPage = lazy(() => import('./features/quality/drr/DrrTLDashboardPage'));
const DrrPipDashboardPage = lazy(() => import('./features/quality/drr/DrrPipDashboardPage'));
const DefectElectronicsTopPage = lazy(() => import('./features/quality/DefectElectronicsTopPage'));
const BrigadeReportPage = lazy(() => import('./features/quality/BrigadeReportPage'));
const RemzoneWorkStatusPage = lazy(() => import('./features/quality/RemzoneWorkStatusPage'));
const VehicleOnWheelsPage = lazy(() => import('./features/quality/VehicleOnWheelsPage'));
const DrrWtPortalPage = lazy(() => import('./features/quality/drr/DrrWtPortalPage'));
const DrrCpFinalPage = lazy(() => import('./features/quality/drr/DrrCpFinalPage'));
const DrrCp6Page = lazy(() => import('./features/quality/drr/DrrCp6Page'));
const DrrCp5Page = lazy(() => import('./features/quality/drr/DrrCp5Page'));
const AllDrrDashboardPage = lazy(() => import('./features/quality/drr/AllDrrDashboardPage'));
const VrtReportPage = lazy(() => import('./features/quality/VrtReportPage'));
const DrrShiftDashboardPage = lazy(() => import('./features/quality/drr/DrrShiftDashboardPage'));
const LineDefectCapturePage = lazy(() => import('./features/quality/LineDefectCapturePage'));
const LineDefectsArchivePage = lazy(() => import('./features/quality/LineDefectsArchivePage'));
const ReppsReportPage = lazy(() => import('./features/quality/ReppsReportPage'));
const VoltageSpcPage = lazy(() => import('./features/quality/VoltageSpcPage'));
const DrrCp7TupDashboardPage = lazy(() => import('./features/quality/drr/DrrCp7TupDashboardPage'));
const RepelecReportPage = lazy(() => import('./features/quality/RepelecReportPage'));
const DrrElectronicsDashboardPage = lazy(() => import('./features/quality/drr/DrrElectronicsDashboardPage'));


const InspectionPage = lazy(() => import('./features/quality/InspectionPage'));


function NcodeRedirect({ to }) {
  React.useEffect(() => {
    const {pathname, search, hash} = window.location;
    const target = pathname.startsWith('/kanban/') ? '/ncode' + pathname : to;
    window.location.replace(target + search + hash);
  }, [to]);
  return <p role="status">Открываем MBS…</p>;
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<HomePage />} />
        <Route path="/services" element={<ServiceHub />} />
        <Route path="/kanban/*" element={<WorkspaceGate title="MBS"><NcodeRedirect to="/ncode/kanban" /></WorkspaceGate>} />
        <Route path="/search-engine" element={<WorkspaceGate title="MBS"><NcodeRedirect to="/ncode/search" /></WorkspaceGate>} />
        <Route path="/cpa" element={<DevelopmentPage name="MBS CPA" />} />
        <Route path="/home-new" element={<Navigate to="/" replace />} /> {/* старый адрес предпросмотра */}
        <Route path="/butterfly-report" element={
          <PageErrorBoundary fallback={<section role="alert"><h2>Butterfly Quality Report временно недоступен</h2><Link to="/">На главную MBS</Link></section>}>
            <ButterflyReportPage />
          </PageErrorBoundary>
        } />
        <Route path="/ec-tool-report" element={<ECToolReportPage />} />
        <Route path="/alignment-report" element={<AlignmentReport />} />
        <Route path="/repass-closure-rate" element={<RepassClosureRate />} />
        <Route path="/drr-logistics-history" element={<DrrLogisticsHistoryPage />} />
        <Route path="/workshop-update" element={<WorkshopUpdate />} />
        <Route path="/balance" element={<WorkspaceGate title="Балансировка"><BalancePage /></WorkspaceGate>} />
        <Route path="/idms" element={
          <PageErrorBoundary fallback={<section role="alert"><h2>Аналитика IDMS временно недоступна</h2><Link to="/">На главную MBS</Link></section>}>
            <WorkspaceGate title="MBS IDMS"><IdmsAnalyticsPage /></WorkspaceGate>
          </PageErrorBoundary>
        } />
        <Route path="/admin" element={<AdminPage />} />
        <Route path="/report" element={<ReportPage />} />
        <Route path="/daily-top" element={<DailyTopPage />} />
        <Route path="/model-status" element={<ModelStatusPage />} />
        <Route path="/checkpoint-map" element={<CheckpointMapPage />} />
        <Route path="/sgp-audit" element={<SgpAuditPage />} />
        <Route path="/sgp-management" element={<SgpManagementPage />} />
        <Route path="/mpp-weekly-top" element={<MppWeeklyTopPage />} />
        <Route path="/part-defect-search" element={<PartDefectSearchPage />} />
        <Route path="/drr-report" element={<DrrReportPage />} />
        <Route path="/daily-dashboard" element={<DailyDashboardPage />} />
        <Route path="/warranty" element={<WarrantyPage />} />
        <Route path="/tl-map" element={<TLMapPage />} />
        <Route path="/holds-sgp" element={<HoldsSgpPage />} />
        <Route path="/drr-cp7-dashboard" element={<DrrCp7DashboardPage />} />
        <Route path="/drr-cp7-history" element={<DrrCp7HistoryPage />} />
        <Route path="/drr-cp8-dashboard" element={<DrrCp8DashboardPage />} />
        <Route path="/drr-tl-dashboard" element={<DrrTLDashboardPage />} />
        <Route path="/drr-pip-dashboard" element={<DrrPipDashboardPage />} />
        <Route path="/defect-electronics-top" element={<DefectElectronicsTopPage />} />
        <Route path="/brigade-report" element={<BrigadeReportPage />} />
        <Route path="/remzone-work-status" element={<RemzoneWorkStatusPage />} />
        <Route path="/vehicle-on-wheels" element={<VehicleOnWheelsPage />} />
        <Route path="/drr-wt-portal-old" element={<DrrWtPortalPage />} />
        <Route path="/drr-wt-portal" element={<DrrCpFinalPage />} />
        <Route path="/drr-cp6" element={<DrrCp6Page />} />
        <Route path="/drr-cp5" element={<DrrCp5Page />} />
        <Route path="/all-drr-dashboard" element={<AllDrrDashboardPage />} />
        <Route path="/vrt-report" element={<VrtReportPage />} />
        <Route path="/drr-shift-dashboard" element={<DrrShiftDashboardPage />} />
        <Route path="/defect-capture" element={<LineDefectCapturePage />} />
        <Route path="/line-defects-archive" element={<LineDefectsArchivePage />} />
        <Route path="/repps-report" element={<ReppsReportPage />} />
        <Route path="/voltage-spc" element={<VoltageSpcPage />} />
        <Route path="/drr-cp7-tup" element={<DrrCp7TupDashboardPage />} />
        <Route path="/repelec-report" element={<RepelecReportPage />} />
        <Route path="/drr-electronics-dashboard" element={<DrrElectronicsDashboardPage />} />





        <Route path="/inspection" element={<InspectionPage />} />
      </Route>
    </Routes>
  );
}
