import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { tenantsApi, propertiesApi } from '../api.js';
import { ErrorBox, Avatar, Empty, Hero } from '../components/Feedback.jsx';

export default function TenantsPage() {
  const [filters, setFilters] = useState({ search: '', property: '', unit: '', leaseStatus: '' });
  const [tenants, setTenants] = useState([]);
  const [properties, setProperties] = useState([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = (f = filters) => {
    setLoading(true); setError('');
    tenantsApi.search(f).then(setTenants).catch((e) => setError(e.message)).finally(() => setLoading(false));
  };
  useEffect(() => { load(); propertiesApi.list().then(setProperties).catch(() => {}); /* eslint-disable-next-line */ }, []);
  const set = (k) => (e) => setFilters({ ...filters, [k]: e.target.value });

  return (
    <>
      <Hero title="Your tenants" sub={`${tenants.length} tenant${tenants.length === 1 ? '' : 's'} · search and manage everyone renting from you`}>
        <Link className="btn" to="/tenants/new">＋ Register tenant</Link>
      </Hero>
      <form className="card toolbar" onSubmit={(e) => { e.preventDefault(); load(); }}>
        <input placeholder="🔍  Search by name…" value={filters.search} onChange={set('search')} />
        <select value={filters.property} onChange={set('property')}>
          <option value="">All properties</option>
          {properties.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
        </select>
        <input placeholder="Unit no." value={filters.unit} onChange={set('unit')} style={{ width: 100 }} />
        <select value={filters.leaseStatus} onChange={set('leaseStatus')}>
          <option value="">Any lease status</option><option>Active</option><option>Terminated</option><option>Expired</option>
        </select>
        <button>Search</button>
        <button type="button" className="secondary" onClick={() => { const c = { search: '', property: '', unit: '', leaseStatus: '' }; setFilters(c); load(c); }}>Clear</button>
      </form>
      <ErrorBox error={error} />
      <div className="card">
        {loading ? <p className="muted">Loading…</p> : tenants.length === 0 ? <Empty icon="🧑‍🤝‍🧑" text="No tenants found. Try a different search." /> : (
          <table>
            <thead><tr><th>Tenant</th><th>Phone</th><th>Current unit</th><th /></tr></thead>
            <tbody>{tenants.map((t) => (
              <tr key={t._id}>
                <td><div className="person"><Avatar name={t.fullName} /><div><b>{t.fullName}</b><small>{t.email}</small></div></div></td>
                <td>{t.phone}</td>
                <td>{t.activeLease ? <span className="badge Active">{t.activeLease.property?.name} · {t.activeLease.unit?.unitNumber}</span> : <span className="muted">No active lease</span>}</td>
                <td style={{ textAlign: 'right' }}><Link to={`/tenants/${t._id}`}>View →</Link></td>
              </tr>))}
            </tbody>
          </table>)}
      </div>
    </>
  );
}
