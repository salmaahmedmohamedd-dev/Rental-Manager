// First page before login (Access & Property service - Miriam): "Continue as…" landlord / manager / tenant.
// Only landlords register; managers and tenants get their login from their landlord.
import './auth.css';

const Arrow = () => (<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>);

export default function WelcomePage({ onRegister, onLogin }) {
  return (
    <div className="welcome">
      <svg className="welcome-skyline" viewBox="0 0 1280 220" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <path d="M0 220 V150 L60 110 L120 150 V220 Z" fill="#bf5530" />
        <path d="M110 220 V120 L180 70 L250 120 V220 Z" fill="#e8a23c" />
        <path d="M240 220 V160 L290 125 L340 160 V220 Z" fill="#4a78a5" />
        <path d="M930 220 V140 L990 100 L1050 140 V220 Z" fill="#4a78a5" />
        <path d="M1040 220 V110 L1110 60 L1180 110 V220 Z" fill="#e8a23c" />
        <path d="M1170 220 V150 L1230 110 L1290 150 V220 Z" fill="#bf5530" />
      </svg>

      <main className="welcome-card">
        <div className="welcome-head">
          <svg viewBox="0 0 44 36" width="70" height="57" aria-hidden="true">
            <path d="M2 34V22l8-6 8 6v12z" fill="#4a78a5" stroke="#3b2a22" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M16 34V14l9-7 9 7v20z" fill="#e8a23c" stroke="#3b2a22" strokeWidth="2.5" strokeLinejoin="round" />
            <path d="M30 34V20l6-5 6 5v14z" fill="#fbeed3" stroke="#3b2a22" strokeWidth="2.5" strokeLinejoin="round" />
          </svg>
          <h1>Rental Manager</h1>
          <p>Continue as…</p>
        </div>

        <nav className="welcome-doors" aria-label="Continue as">
          <button type="button" className="door door-landlord" onClick={onRegister}>
            <span className="door-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#3b2a22" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 21h18" /><path d="M5 21V8l7-5 7 5v13" /><path d="M10 21v-5h4v5" /></svg></span>
            <span className="door-text"><b>I'm a landlord</b><small>New here? Create your account</small></span>
            <Arrow />
          </button>
          <button type="button" className="door door-manager" onClick={onLogin}>
            <span className="door-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#3b2a22" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="7" width="18" height="13" rx="2" /><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg></span>
            <span className="door-text"><b>I'm a manager</b><small>Log in with the account your landlord made</small></span>
            <span className="door-tag">Log in</span>
          </button>
          <button type="button" className="door door-tenant" onClick={onLogin}>
            <span className="door-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fbeed3" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 11l9-8 9 8" /><path d="M5 10v11h14V10" /><circle cx="12" cy="15" r="2" /></svg></span>
            <span className="door-text"><b>I'm a tenant</b><small>See your reminders and notifications</small></span>
            <span className="door-tag">Log in</span>
          </button>
        </nav>

        <p className="welcome-foot">Already a landlord? <button type="button" className="linkbtn" onClick={onLogin}>Log in</button></p>
      </main>
    </div>
  );
}
