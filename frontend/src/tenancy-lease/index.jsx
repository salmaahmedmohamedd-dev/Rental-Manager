// Public entry of Salma's service. Miriam/the shared App mounts these routes + nav links.
import { Route, NavLink } from 'react-router-dom';
import TenantsPage from './pages/TenantsPage.jsx';
import TenantNewPage from './pages/TenantNewPage.jsx';
import TenantDetailPage from './pages/TenantDetailPage.jsx';
import LeasesPage from './pages/LeasesPage.jsx';
import LeaseNewPage from './pages/LeaseNewPage.jsx';
import LeaseDetailPage from './pages/LeaseDetailPage.jsx';
import NotificationsPage from './pages/NotificationsPage.jsx';

export const tenancyLeaseRoutes = [
  <Route key="t" path="/tenants" element={<TenantsPage />} />,
  <Route key="tn" path="/tenants/new" element={<TenantNewPage />} />,
  <Route key="td" path="/tenants/:id" element={<TenantDetailPage />} />,
  <Route key="l" path="/leases" element={<LeasesPage />} />,
  <Route key="ln" path="/leases/new" element={<LeaseNewPage />} />,
  <Route key="ld" path="/leases/:id" element={<LeaseDetailPage />} />,
  <Route key="n" path="/notifications" element={<NotificationsPage />} />,
];

const Icon = ({ d }) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>);
export function TenancyLeaseNav() {
  const cls = ({ isActive }) => (isActive ? 'active' : '');
  return (<nav className="nav">
    <NavLink className={cls} to="/tenants"><Icon d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />Tenants</NavLink>
    <NavLink className={cls} to="/leases"><Icon d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M16 13H8M16 17H8" />Leases</NavLink>
    <NavLink className={cls} to="/notifications"><Icon d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0" />Notifications</NavLink>
  </nav>);
}
