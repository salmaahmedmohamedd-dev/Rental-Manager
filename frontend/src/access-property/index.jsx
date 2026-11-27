// Public entry of Miriam's service in the frontend: routes + sidebar links.
import { Route, NavLink } from 'react-router-dom';
import PropertiesPage from './pages/PropertiesPage.jsx';
import PropertyDetailPage from './pages/PropertyDetailPage.jsx';
import ManagersPage from './pages/ManagersPage.jsx';
import VacanciesPage from './pages/VacanciesPage.jsx';
import TenantAccountsPage from './pages/TenantAccountsPage.jsx';
import { isLandlord } from './api.js';

export const accessPropertyRoutes = [
  <Route key="p" path="/properties" element={<PropertiesPage />} />,
  <Route key="pd" path="/properties/:id" element={<PropertyDetailPage />} />,
  <Route key="m" path="/managers" element={<ManagersPage />} />,
  <Route key="v" path="/vacancies" element={<VacanciesPage />} />,
  <Route key="ta" path="/tenant-logins" element={<TenantAccountsPage />} />,
];

const Icon = ({ d }) => (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>);
export function AccessPropertyNav() {
  const cls = ({ isActive }) => (isActive ? 'active' : '');
  return (<nav className="nav" style={{ marginBottom: 8 }}>
    <NavLink className={cls} to="/properties"><Icon d="M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M10 21v-4h4v4" />Properties</NavLink>
    {isLandlord() && <NavLink className={cls} to="/managers"><Icon d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M19 8v6M22 11h-6" />Managers</NavLink>}
    <NavLink className={cls} to="/vacancies"><Icon d="M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2" />Vacancies</NavLink>
    <NavLink className={cls} to="/tenant-logins"><Icon d="M15 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM3 21v-2a6 6 0 0 1 9-5.2M17 13l2 2 4-4" />Tenant logins</NavLink>
  </nav>);
}

// What a tenant sees in the sidebar: only their notifications (staff pages are not for them).
export function TenantNav() {
  const cls = ({ isActive }) => (isActive ? 'active' : '');
  return (<nav className="nav">
    <NavLink className={cls} to="/notifications"><Icon d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9M13.73 21a2 2 0 0 1-3.46 0" />My notifications</NavLink>
  </nav>);
}
