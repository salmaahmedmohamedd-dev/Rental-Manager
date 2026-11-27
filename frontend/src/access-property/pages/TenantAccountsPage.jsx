// Tenant login accounts: the landlord or a manager creates the tenant's login.
// The User ID is what goes into the tenant record (Tenants page) so the two are linked.
import { useEffect, useState } from 'react';
import { tenantAccountApi } from '../api.js';
import { ErrorBox, OkBox, Empty, Avatar, fmt } from '../../tenancy-lease/components/Feedback.jsx';

const emptyForm = { name: '', email: '', password: '' };

export default function TenantAccountsPage() {
  const [list, setList] = useState(null);
  const [f, setF] = useState(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const load = () => tenantAccountApi.list().then(setList).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const run = async (fn) => {
    setError(''); setMsg(''); setBusy(true);
    try { setMsg(await fn()); await load(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  function submit(e) {
    e.preventDefault();
    if (!f.name.trim() || !f.email.trim() || f.password.length < 8) return setError('Name, email and a password of at least 8 characters are required.');
    run(async () => {
      const t = await tenantAccountApi.create(f);
      setF(emptyForm); setShowForm(false);
      return `Login created for ${t.name}. Give them their email and temporary password. User ID: ${t.id}`;
    });
  }
  const copy = (text) => { try { navigator.clipboard.writeText(text); setMsg('User ID copied.'); } catch { setMsg(text); } };

  return (
    <>
      <div className="pagehead">
        <div><h2>Tenant logins</h2><p>Create a login so a tenant can see their notifications. Put the User ID in their tenant record to link the two.</p></div>
        <button onClick={() => setShowForm(!showForm)}>{showForm ? 'Cancel' : '+ Add tenant login'}</button>
      </div>
      <ErrorBox error={error} /><OkBox msg={msg} />

      {showForm && (
        <form onSubmit={submit} className="card">
          <h3>New tenant login</h3>
          <div className="grid">
            <label>Name *<input value={f.name} onChange={set('name')} /></label>
            <label>Email *<input type="email" value={f.email} onChange={set('email')} /></label>
            <label>Temporary password *<input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" /></label>
          </div>
          <p><button disabled={busy}>{busy ? 'Saving…' : 'Create login'}</button></p>
        </form>
      )}

      <div className="card">
        {list === null ? <p className="muted">Loading…</p> : list.length === 0 ? <Empty icon="🔑" text="No tenant logins yet." /> : (
          <table>
            <thead><tr><th>Tenant</th><th>User ID</th><th>Created</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {list.map((t) => (
                <tr key={t.id}>
                  <td><div className="person"><Avatar name={t.name} /><div>{t.name}<small>{t.email}</small></div></div></td>
                  <td><code style={{ fontSize: 12 }}>{t.id.slice(0, 8)}…</code> <button className="secondary" onClick={() => copy(t.id)}>Copy</button></td>
                  <td>{fmt(t.createdAt)}</td>
                  <td><span className={`chip ${t.status === 'active' ? 'green' : 'red'}`}>{t.status}</span></td>
                  <td>{t.status === 'active'
                    ? <button className="danger" disabled={busy} onClick={() => run(async () => { await tenantAccountApi.setStatus(t.id, 'suspended'); return `${t.name} can no longer log in.`; })}>Suspend</button>
                    : <button className="secondary" disabled={busy} onClick={() => run(async () => { await tenantAccountApi.setStatus(t.id, 'active'); return `${t.name} can log in again.`; })}>Re-activate</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
