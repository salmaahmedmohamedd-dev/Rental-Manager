import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { leasesApi } from '../api.js';
import { ErrorBox, OkBox, fmt, Avatar, DaysLeft } from '../components/Feedback.jsx';

export default function LeaseDetailPage() {
  const { id } = useParams();
  const [lease, setLease] = useState(null);
  const [mode, setMode] = useState(null); // 'renew' | 'terminate'
  const [form, setForm] = useState({ reason: '', newEndDate: '', monthlyRent: '' });
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => leasesApi.get(id).then(setLease).catch((e) => setError(e.message));
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);

  async function act(e) {
    e.preventDefault(); setError(''); setOk('');
    if (!form.reason.trim()) return setError('A reason is required.');
    setBusy(true);
    try {
      if (mode === 'renew') {
        if (!form.newEndDate) throw new Error('Choose the new end date.');
        await leasesApi.renew(id, { reason: form.reason, newEndDate: form.newEndDate, ...(form.monthlyRent ? { monthlyRent: Number(form.monthlyRent) } : {}) });
        setOk('Lease renewed.');
      } else {
        await leasesApi.terminate(id, form.reason);
        setOk('Lease terminated. The unit is now vacant.');
      }
      setMode(null); setForm({ reason: '', newEndDate: '', monthlyRent: '' }); load();
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  async function upload(e) {
    const file = e.target.files[0];
    if (!file) return;
    setError(''); setOk('');
    try { await leasesApi.uploadDocument(id, file); setOk('Document uploaded.'); load(); } catch (err) { setError(err.message); }
  }

  async function viewDocument(e) {
    e.preventDefault(); setError('');
    const win = window.open('', '_blank');
    try { const { url } = await leasesApi.documentUrl(id); win.location.href = url; } catch (err) { win.close(); setError(err.message); }
  }

  if (error && !lease) return <ErrorBox error={error} />;
  if (!lease) return <p>Loading…</p>;
  const active = lease.status === 'Active';
  return (
    <>
      <div className="pagehead">
        <div className="hero"><Avatar name={lease.tenant?.fullName} large />
          <div><h2>{lease.property?.name} · Unit {lease.unit?.unitNumber}</h2>
            <p><span className={`badge ${lease.status}`}>{lease.status}</span> {active && <DaysLeft date={lease.endDate} />}</p></div></div>
      </div>
      <ErrorBox error={error} /><OkBox msg={ok} />
      <div className="card info">
        <div><small>Tenant</small><b><Link to={`/tenants/${lease.tenant?._id}`}>{lease.tenant?.fullName}</Link></b></div>
        <div><small>Period</small><b>{fmt(lease.startDate)} → {fmt(lease.endDate)}</b></div>
        <div><small>Monthly rent</small><b>{lease.monthlyRent?.toLocaleString()}</b></div>
        <div><small>Payment day</small><b>Day {lease.dueDay} of month</b></div>
        <div><small>Security deposit</small><b>{lease.deposit?.toLocaleString()}</b></div>
        <div><small>Signed document</small><b>{lease.document?.url ? <a href="#" onClick={viewDocument}>📎 View PDF</a> : <span className="muted">Not uploaded</span>}</b></div>
      </div>
      {active && (
        <div className="card">
          <div className="row">
            <button onClick={() => setMode('renew')}>🔄 Renew</button>
            <button className="danger" onClick={() => setMode('terminate')}>⛔ Terminate</button>
            <label style={{ marginLeft: 'auto', minWidth: 260 }}>Upload signed PDF<input type="file" accept="application/pdf" onChange={upload} /></label>
          </div>
          {mode && (
            <form onSubmit={act}>
              <h4>{mode === 'renew' ? 'Renew lease' : 'Terminate lease'}</h4>
              {mode === 'renew' && (<div className="grid">
                <label>New end date *<input type="date" value={form.newEndDate} onChange={(e) => setForm({ ...form, newEndDate: e.target.value })} /></label>
                <label>New monthly rent (optional)<input type="number" min="0" value={form.monthlyRent} onChange={(e) => setForm({ ...form, monthlyRent: e.target.value })} /></label></div>)}
              <label>Reason *<textarea rows="2" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
              <p><button disabled={busy}>{busy ? 'Saving…' : 'Confirm'}</button>{' '}<button type="button" className="secondary" onClick={() => setMode(null)}>Cancel</button></p>
            </form>)}
        </div>)}
      <div className="card"><h3>History</h3>
        <table><thead><tr><th>Date</th><th>Action</th><th>Reason</th><th>End date</th></tr></thead>
          <tbody>{lease.history.map((h, i) => (<tr key={i}><td>{fmt(h.at)}</td><td><span className="badge">{h.action}</span></td><td>{h.reason || '—'}</td><td>{fmt(h.newEndDate || h.previousEndDate)}</td></tr>))}</tbody></table></div>
    </>
  );
}
