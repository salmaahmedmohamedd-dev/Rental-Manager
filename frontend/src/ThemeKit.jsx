import { useEffect, useState } from 'react';

const COLORS = ['#bf5530', '#4a78a5', '#d9893a', '#8a5a44', '#5b8a72', '#a8473a'];

export function Avatar({ name = '?', large }) {
  const initials = name.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase();
  const c = COLORS[[...name].reduce((a, ch) => a + ch.charCodeAt(0), 0) % COLORS.length];
  return <span className={`avatar${large ? ' lg' : ''}`} style={{ background: c }}>{initials}</span>;
}

export function DaysLeft({ date }) {
  const d = Math.ceil((new Date(date) - Date.now()) / 86400000);
  const cls = d <= 30 ? 'red' : d <= 60 ? 'amber' : 'green';
  return <span className={`chip ${cls}`}>{d < 0 ? 'Ended' : `${d} days left`}</span>;
}

export const Empty = ({ icon = '🗂️', text }) => (
  <div className="empty"><span className="big">{icon}</span>{text}</div>
);

export function Skyline() {
  const win = (x, y) => <rect key={`${x}${y}`} x={x} y={y} width="9" height="13" rx="1.5" fill="#fbeed3" stroke="#3b2a22" strokeWidth="2" />;
  return (
    <svg viewBox="0 0 300 170" role="img" aria-label="Buildings illustration">
      <path d="M118 80 L215 22" stroke="#3b2a22" strokeWidth="7" strokeLinecap="round" />
      <path d="M196 18 L222 18 L222 44" fill="none" stroke="#3b2a22" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M186 168 V70 L226 40 L266 70 V168 Z" fill="#e8a23c" stroke="#3b2a22" strokeWidth="4" strokeLinejoin="round" />
      {[198, 232].map((x) => [82, 112].map((y) => win(x, y)))}
      <rect x="216" y="136" width="20" height="32" rx="2" fill="#3b2a22" />
      <path d="M100 168 V96 L142 64 L184 96 V168 Z" fill="#d9693f" stroke="#3b2a22" strokeWidth="4" strokeLinejoin="round" />
      {[112, 148].map((x) => [100, 126].map((y) => win(x, y)))}
      <rect x="133" y="140" width="18" height="28" rx="2" fill="#3b2a22" />
      <path d="M30 168 V122 L66 96 L102 122 V168 Z" fill="#4a78a5" stroke="#3b2a22" strokeWidth="4" strokeLinejoin="round" />
      {win(76, 130)}
      <rect x="44" y="140" width="16" height="28" rx="2" fill="#3b2a22" />
      <path d="M10 168 H290" stroke="#3b2a22" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}

export const Hero = ({ title, sub, children }) => (
  <section className="hero-banner">
    <div className="copy"><h2>{title}</h2>{sub && <p>{sub}</p>}{children && <div className="act">{children}</div>}</div>
    <div className="art"><Skyline /></div>
  </section>
);

export const LogoMark = () => (
  <svg viewBox="0 0 44 36" aria-hidden="true">
    <path d="M2 34V22l8-6 8 6v12z" fill="#4a78a5" stroke="#3b2a22" strokeWidth="2.5" strokeLinejoin="round" />
    <path d="M16 34V14l9-7 9 7v20z" fill="#e8a23c" stroke="#3b2a22" strokeWidth="2.5" strokeLinejoin="round" />
    <path d="M30 34V20l6-5 6 5v14z" fill="#fbeed3" stroke="#3b2a22" strokeWidth="2.5" strokeLinejoin="round" />
  </svg>
);

export function ThemeToggle() {
  const [theme, setTheme] = useState(document.documentElement.getAttribute('data-theme') || 'light');
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try { localStorage.setItem('theme', theme); } catch { }
  }, [theme]);
  return (
    <div className="theme" role="group" aria-label="Colour theme">
      <button className={theme === 'light' ? 'on' : ''} onClick={() => setTheme('light')}>☀️ Light</button>
      <button className={theme === 'dark' ? 'on' : ''} onClick={() => setTheme('dark')}>🌙 Dark</button>
    </div>
  );
}
