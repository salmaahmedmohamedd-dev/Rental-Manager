// Shell for local development. In the full app, Miriam's login page sets localStorage 'token'
// (JWT) and 'role'; the tenancy-lease routes below plug into the shared router/sidebar.
import { useEffect, useState } from 'react';
import { Routes, Route, Navigate, useNavigate, useLocation } from 'react-router-dom';
import { tenancyLeaseRoutes, TenancyLeaseNav } from './tenancy-lease';
import AuthPage, { UserBox } from './access-property/AuthPage.jsx';
import WelcomePage from './access-property/WelcomePage.jsx';
import { accessPropertyRoutes, AccessPropertyNav, TenantNav } from './access-property';
import { authApi, clearSession, currentUser } from './access-property/api.js';
import { rentMaintenanceRoutes, RentMaintenanceNav } from './rent-maintenance/index.jsx';

function ThemeToggle() {
  const [theme, setTheme] = useState(document.documentElement.getAttribute('data-theme') || 'light');
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('theme', theme); } catch { /* storage unavailable */ }
  }, [theme]);
  return (
    <div className="theme" role="group" aria-label="Colour theme">
      <button className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')}>☀️ Light</button>
      <button className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')}>🌙 Dark</button>
    </div>
  );
}

// "← Back" at the top of every page; hidden when there is no previous page in this tab.
function BackButton() {
  const navigate = useNavigate();
  useLocation(); // re-render on every page change
  const canGoBack = (window.history.state?.idx ?? 0) > 0;
  if (!canGoBack) return null;
  return <button type="button" className="secondary backbtn" onClick={() => navigate(-1)}>← Back</button>;
}

const LogoMark = () => (
  <svg viewBox="0 0 44 36" aria-hidden="true">
    <path d="M2 34V22l8-6 8 6v12z" fill="#4a78a5" stroke="#3b2a22" strokeWidth="2.5" strokeLinejoin="round" />
    <path d="M16 34V14l9-7 9 7v20z" fill="#e8a23c" stroke="#3b2a22" strokeWidth="2.5" strokeLinejoin="round" />
    <path d="M30 34V20l6-5 6 5v14z" fill="#fbeed3" stroke="#3b2a22" strokeWidth="2.5" strokeLinejoin="round" />
  </svg>
);

export default function App() {
  // Miriam - Access & Property: show the login page until the user has a valid token.
  const [user, setUser] = useState(currentUser);
  const [screen, setScreen] = useState('welcome');   // before login: 'welcome' | 'login' | 'register'
  useEffect(() => {
    if (!user) return;
    authApi.me().then((d) => setUser(d.user)).catch(() => { clearSession(); setUser(null); });
  }, []);
  if (!user) {
    if (screen === 'welcome') return <WelcomePage onRegister={() => setScreen('register')} onLogin={() => setScreen('login')} />;
    return <AuthPage key={screen} initialMode={screen} onLoggedIn={setUser} onBack={() => setScreen('welcome')} />;
  }
  const logout = () => { clearSession(); setUser(null); setScreen('welcome'); };
  // Tenants only see their notifications; landlords and managers see the full app.
  const tenant = user.role === 'tenant';

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="logo"><LogoMark /><span>Rental<br />Manager</span></div>
        {tenant ? <><TenantNav /><RentMaintenanceNav role="tenant" /></> : <><AccessPropertyNav /><TenancyLeaseNav /><RentMaintenanceNav role={user.role} /></>}
        <div className="sidefoot"><UserBox user={user} onLogout={logout} /><ThemeToggle /></div>
      </aside>
      <main className="main">
        <BackButton />
        <Routes>
          <Route path="/" element={<Navigate to={tenant ? '/notifications' : '/properties'} replace />} />
          {!tenant && accessPropertyRoutes}
          {tenancyLeaseRoutes}
          {rentMaintenanceRoutes}
          {tenant && <Route path="*" element={<Navigate to="/notifications" replace />} />}
        </Routes>
      </main>
    </div>
  );
}
