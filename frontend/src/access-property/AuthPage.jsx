// Login / register page (Access & Property service - Miriam).
import { useState } from 'react';
import { authApi, saveSession } from './api.js';
import './auth.css';

export default function AuthPage({ onLoggedIn, initialMode = 'login', onBack }) {
  const [mode, setMode] = useState(initialMode);
  const [f, setF] = useState({ name: '', email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (mode === 'register' && !f.name.trim()) return setError('Please enter your name.');
    if (!f.email.trim() || !f.password) return setError('Please enter your email and password.');
    if (mode === 'register' && f.password.length < 8) return setError('Password must be at least 8 characters.');
    setBusy(true);
    try {
      const data = mode === 'login'
        ? await authApi.login(f.email, f.password)
        : await authApi.register(f.name, f.email, f.password);
      saveSession(data);
      onLoggedIn(data.user);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-wrap">
      <form className="card auth-card" onSubmit={submit}>
        {onBack && <button type="button" className="linkbtn auth-back" onClick={onBack}>← Back</button>}
        <h2>Rental Manager</h2>
        <p className="muted auth-sub">{mode === 'login' ? 'Sign in to your account' : 'Create a landlord account'}</p>

        <div className="tabs auth-tabs" role="tablist">
          <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => { setMode('login'); setError(''); }}>Log in</button>
          <button type="button" className={mode === 'register' ? 'on' : ''} onClick={() => { setMode('register'); setError(''); }}>Register</button>
        </div>

        {error && <div className="error" role="alert">⚠️ {error}</div>}

        {mode === 'register' && <label>Name<input value={f.name} onChange={set('name')} autoComplete="name" /></label>}
        <label>Email<input type="email" value={f.email} onChange={set('email')} autoComplete="email" /></label>
        <label>Password<input type="password" value={f.password} onChange={set('password')}
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'} /></label>

        <button disabled={busy} className="auth-submit">
          {busy ? 'Please wait…' : mode === 'login' ? 'Log in' : 'Create account'}
        </button>
      </form>
    </div>
  );
}

// Small box shown in the sidebar: who is logged in + log out button.
export function UserBox({ user, onLogout }) {
  return (
    <div className="userbox">
      <b>{user.name}</b>
      <small>{user.email} · {user.role}</small>
      <button type="button" className="secondary" onClick={onLogout}>Log out</button>
    </div>
  );
}
