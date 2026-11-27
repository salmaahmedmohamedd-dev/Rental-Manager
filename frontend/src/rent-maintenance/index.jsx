import { Navigate, NavLink, Route } from 'react-router-dom';
import { getUser } from './session.js';
import { rmNavItems } from './nav.jsx';
import DashboardPage from './DashboardPage.jsx';
import RentPage from './RentPage.jsx';
import ChargeDetailPage from './ChargeDetailPage.jsx';
import MaintenanceListPage from './MaintenanceListPage.jsx';
import NewRequestPage from './NewRequestPage.jsx';
import RequestDetailPage from './RequestDetailPage.jsx';
import ReportsPage from './ReportsPage.jsx';

function StaffOnly({ children }) {
  const role = getUser()?.role;
  return role === 'landlord' || role === 'manager' ? children : <Navigate to="/rent" replace />;
}

export const rentMaintenanceRoutes = [
  <Route key="rm-dashboard" path="/dashboard" element={<StaffOnly><DashboardPage /></StaffOnly>} />,
  <Route key="rm-rent" path="/rent" element={<RentPage />} />,
  <Route key="rm-charge" path="/rent/:id" element={<ChargeDetailPage />} />,
  <Route key="rm-maintenance" path="/maintenance" element={<MaintenanceListPage />} />,
  <Route key="rm-new-request" path="/maintenance/new" element={<NewRequestPage />} />,
  <Route key="rm-request" path="/maintenance/:id" element={<RequestDetailPage />} />,
  <Route key="rm-reports" path="/reports" element={<StaffOnly><ReportsPage /></StaffOnly>} />
];

export function RentMaintenanceNav({ role }) {
  const items = rmNavItems(role ?? getUser()?.role);
  return (
    <nav className="nav">
      {items.map((item) => (
        <NavLink key={item.to} to={item.to} className={({ isActive }) => (isActive ? 'active' : '')}>
          {item.icon}{item.label}
        </NavLink>
      ))}
    </nav>
  );
}
