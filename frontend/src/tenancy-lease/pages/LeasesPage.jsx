import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { leasesApi } from '../api.js';
import { ErrorBox, fmt, Avatar, Empty, DaysLeft, Hero } from '../components/Feedback.jsx';

export default function LeasesPage() {
  const [view, setView] = useState('all'); // all | 30 | 60
  const [leases, setLeases] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    setLoading(true); setError('');
    (view === 'all' ? leasesApi.list() : leasesApi.expiring(Number(view)))
      .then(setLeases).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, [view]);

  return (
    <>
      <Hero title="Leases" sub="Track every agreement and see what is expiring soon">
        <Link className="btn" to="/leases/new">＋ Create lease</Link>
      </Hero>
      <div className="stats">
        <div className="stat"><small>Shown</small><b>{leases.length}</b></div>
        <div className="stat"><small>Ending within 30 days</small><b>{leases.filter((l) => l.status === 'Active' && (new Date(l.endDate) - Date.now()) / 864e5 <= 30).length}</b></div>
        <div className="stat"><small>Total monthly rent</small><b>{leases.reduce((a, l) => a + (l.monthlyRent || 0), 0).toLocaleString()}</b></div>
      </div>
      <div className="tabs">
        {[['all', 'All leases'], ['30', 'Expiring ≤ 30 days'], ['60', 'Expiring ≤ 60 days']].map(([v, label]) => (
          <button key={v} className={view === v ? 'on' : ''} onClick={() => setView(v)}>{label}</button>))}
      </div>
      <ErrorBox error={error} />
      <div className="card">
        {loading ? <p className="muted">Loading…</p> : leases.length === 0 ? <Empty icon="📄" text="No leases in this view." /> : (
          <table><thead><tr><th>Tenant</th><th>Property · Unit</th><th>Ends</th><th>Rent</th><th>Status</th><th /></tr></thead>
            <tbody>{leases.map((l) => (<tr key={l._id}>
              <td><div className="person"><Avatar name={l.tenant?.fullName} /><b>{l.tenant?.fullName}</b></div></td>
              <td>{l.property?.name} · {l.unit?.unitNumber}</td>
              <td>{fmt(l.endDate)}<br />{l.status === 'Active' && <DaysLeft date={l.endDate} />}</td>
              <td><b>{l.monthlyRent?.toLocaleString()}</b></td><td><span className={`badge ${l.status}`}>{l.status}</span></td>
              <td style={{ textAlign: 'right' }}><Link to={`/leases/${l._id}`}>Open →</Link></td></tr>))}</tbody></table>)}
      </div>
    </>
  );
}
