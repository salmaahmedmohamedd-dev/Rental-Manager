import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, Hero } from '../ThemeKit.jsx';
import { getUser } from './session.js';
import useApi from './useApi.js';
import StatusBadge from './StatusBadge.jsx';
import { date } from './format.js';

const STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'];
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
const EMPTY_FILTERS = { propertyId: '', unitId: '', status: '', priority: '', includeClosed: false };

export default function MaintenanceListPage() {
  const staff = getUser().role !== 'tenant';
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const scope = useApi('/api/rm/scope');
  const requests = useApi('/api/maintenance', { ...filters, includeClosed: filters.includeClosed ? 'true' : undefined });

  const properties = scope.data?.properties || [];
  const units = properties
    .filter((p) => !filters.propertyId || p.id === filters.propertyId)
    .flatMap((p) => p.units.map((u) => ({ ...u, label: `${p.name} · ${u.unitNumber}` })));
  const set = (field) => (event) => {
    const value = event.target.type === 'checkbox' ? event.target.checked : event.target.value;
    setFilters({ ...filters, [field]: value, ...(field === 'propertyId' ? { unitId: '' } : {}) });
  };
  const rows = requests.data || [];

  return (
    <>
      <Hero title={staff ? 'Maintenance' : 'My requests'} sub={requests.data ? `${rows.length} request${rows.length === 1 ? '' : 's'} shown` : 'Report and follow up on repairs'}>
        <Link className="btn" to="/maintenance/new">+ New request</Link>
      </Hero>

      <section className="card">
        <div className="toolbar">
          {staff && (
            <label>Property
              <select value={filters.propertyId} onChange={set('propertyId')}>
                <option value="">All properties</option>
                {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          <label>Unit
            <select value={filters.unitId} onChange={set('unitId')}>
              <option value="">All units</option>
              {units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
            </select>
          </label>
          <label>Status
            <select value={filters.status} onChange={set('status')}>
              <option value="">Any status</option>
              {STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
          <label>Priority
            <select value={filters.priority} onChange={set('priority')}>
              <option value="">Any priority</option>
              {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
            </select>
          </label>
          <label className="check"><input type="checkbox" checked={filters.includeClosed} onChange={set('includeClosed')} /> Show closed</label>
          <button type="button" className="secondary" onClick={() => setFilters(EMPTY_FILTERS)}>Clear</button>
        </div>
      </section>

      <section className="card">
        {requests.loading && <p className="muted">Loading requests…</p>}
        {requests.error && <div className="error">{requests.error.message}</div>}
        {requests.data && rows.length === 0 && <Empty icon="🔧" text="No maintenance requests for these filters." />}
        {rows.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Created</th><th>Unit</th><th>Category</th><th>Priority</th><th>Status</th><th>Tenant</th><th>Contractor</th><th /></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>{date(r.createdAt)}</td>
                    <td>{r.property.name} · {r.unit.unitNumber}</td>
                    <td>{r.category}{r.hasPhoto ? ' 📷' : ''}</td>
                    <td><StatusBadge status={r.priority} /></td>
                    <td><StatusBadge status={r.status} /></td>
                    <td>{r.tenant?.name || <span className="muted">Vacant unit</span>}</td>
                    <td>{r.contractorName || <span className="muted">—</span>}</td>
                    <td><Link to={`/maintenance/${r.id}`}>View →</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
