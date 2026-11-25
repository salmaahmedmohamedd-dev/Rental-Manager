// Feature 3 - managers and their workload (landlord only).
import { useEffect, useState } from 'react';
import { managerApi } from '../api.js';
import { ErrorBox, OkBox, Empty, Avatar } from '../../tenancy-lease/components/Feedback.jsx';

const emptyForm = { name: '', email: '', password: '', maxWorkload: '50' };

function WorkloadBar({ m }) {
  const pct = Math.min(100, m.utilisation);
  const color = m.overloaded ? 'var(--red-ink)' : pct >= 80 ? 'var(--gold)' : 'var(--ok-ink)';
  return (
    <div style={{ minWidth: 160 }}>
      <div style={{ height: 12, borderRadius: 999, border: '2px solid var(--line)', background: 'var(--soft)', overflow: 'hidden' }}>
        <div style={{ width: `${pct}%`, height: '100%', background: color }} />
      </div>
      <small className="muted">{m.workload} / {m.maxWorkload} units · {m.utilisation}%{m.overloaded ? ' · over limit' : ''}</small>
    </div>
  );
}

export default function ManagersPage() {
  const [list, setList] = useState(null);
  const [f, setF] = useState(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const load = () => managerApi.list().then(setList).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  const run = async (fn) => {
    setError(''); setMsg(''); setBusy(true);
    try { setMsg(await fn()); await load(); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  function submit(e) {
    e.preventDefault();
    if (!f.name.trim() || !f.email.trim() || f.password.length < 8) return setError('Name, email and a password of at least 8 characters are required.');
    run(async () => {
      const r = await managerApi.create({ ...f, maxWorkload: Number(f.maxWorkload) });
      setF(emptyForm); setShowForm(false);
      return `${r.manager.name} added.${r.propertiesAssigned ? ` ${r.propertiesAssigned} unassigned propert${r.propertiesAssigned === 1 ? 'y was' : 'ies were'} given to your managers.` : ''}`;
    });
  }
  const changeLimit = (m) => {
    const v = window.prompt(`New maximum workload (units) for ${m.name}:`, m.maxWorkload);
    if (v) run(async () => { await managerApi.update(m.id, { maxWorkload: Number(v) }); return `${m.name}'s limit is now ${v} units.`; });
  };
  const setStatus = (m, status) => {
    if (status === 'suspended' && !window.confirm(`Suspend ${m.name}? Their properties will be given to your other managers.`)) return;
    run(async () => {
      const r = await managerApi.update(m.id, { status });
      if (status === 'active') return `${m.name} is active again.`;
      return `${m.name} suspended. ${r.propertiesReassigned || 0} propert${r.propertiesReassigned === 1 ? 'y' : 'ies'} reassigned${r.propertiesUnassigned ? `, ${r.propertiesUnassigned} left without a manager (nobody had room)` : ''}.`;
    });
  };

  return (
    <>
      <div className="pagehead">
        <div><h2>Managers</h2><p>New properties go automatically to the least busy manager who has room</p></div>
        <button onClick={() => setShowForm(!showForm)}>{showForm ? 'Cancel' : '+ Add manager'}</button>
      </div>
      <ErrorBox error={error} /><OkBox msg={msg} />

      {showForm && (
        <form onSubmit={submit} className="card">
          <h3>New manager account</h3>
          <div className="grid">
            <label>Name *<input value={f.name} onChange={set('name')} /></label>
            <label>Email *<input type="email" value={f.email} onChange={set('email')} /></label>
            <label>Temporary password *<input type="password" value={f.password} onChange={set('password')} autoComplete="new-password" /></label>
            <label>Maximum workload (units)<input type="number" min="1" max="1000" value={f.maxWorkload} onChange={set('maxWorkload')} /></label>
          </div>
          <p><button disabled={busy}>{busy ? 'Saving…' : 'Create manager'}</button></p>
        </form>
      )}

      <div className="card">
        {list === null ? <p className="muted">Loading…</p> : list.length === 0 ? <Empty icon="🧑‍💼" text="No managers yet. Add one and your properties will be shared out automatically." /> : (
          <table>
            <thead><tr><th>Manager</th><th>Properties</th><th>Workload</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {list.map((m) => (
                <tr key={m.id}>
                  <td><div className="person"><Avatar name={m.name} /><div>{m.name}<small>{m.email}</small></div></div></td>
                  <td>{m.status === 'active' ? m.properties : '-'}</td>
                  <td>{m.status === 'active' ? <WorkloadBar m={m} /> : '-'}</td>
                  <td><span className={`chip ${m.status === 'active' ? 'green' : 'red'}`}>{m.status}</span></td>
                  <td className="row">
                    {m.status === 'active' && <button className="secondary" disabled={busy} onClick={() => changeLimit(m)}>Limit</button>}
                    {m.status === 'active'
                      ? <button className="danger" disabled={busy} onClick={() => setStatus(m, 'suspended')}>Suspend</button>
                      : <button className="secondary" disabled={busy} onClick={() => setStatus(m, 'active')}>Re-activate</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
