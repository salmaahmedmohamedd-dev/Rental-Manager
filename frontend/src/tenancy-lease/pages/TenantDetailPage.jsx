import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { tenantsApi } from '../api.js';
import TenantForm from '../components/TenantForm.jsx';
import { ErrorBox, OkBox, fmt, Avatar } from '../components/Feedback.jsx';

const LeaseTable = ({ leases }) => leases.length === 0 ? <p className="muted">Nothing here yet.</p> : (
  <table><thead><tr><th>Property / Unit</th><th>Period</th><th>Rent</th><th>Status</th><th /></tr></thead>
    <tbody>{leases.map((l) => (<tr key={l._id}>
      <td>{l.property?.name} – {l.unit?.unitNumber}</td><td>{fmt(l.startDate)} → {fmt(l.endDate)}</td>
      <td>{l.monthlyRent}</td><td><span className={`badge ${l.status}`}>{l.status}</span></td>
      <td style={{ textAlign: 'right' }}><Link to={`/leases/${l._id}`}>Manage →</Link></td></tr>))}</tbody></table>);

export default function TenantDetailPage() {
  const { id } = useParams();
  const [tenant, setTenant] = useState(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState('');
  const [ok, setOk] = useState('');
  const load = () => tenantsApi.get(id).then(setTenant).catch((e) => setError(e.message));
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [id]);

  if (error && !tenant) return <ErrorBox error={error} />;
  if (!tenant) return <p>Loading…</p>;
  return (
    <>
      <div className="pagehead">
        <div className="hero"><Avatar name={tenant.fullName} large /><div><h2>{tenant.fullName}</h2><p>{tenant.email}</p></div></div>
        <div className="row"><button className="secondary" onClick={() => setEditing(!editing)}>{editing ? 'Cancel' : '✏️ Edit'}</button>
          <Link className="btn" to={`/leases/new?tenantId=${tenant._id}`}>＋ Create lease</Link></div>
      </div>
      <OkBox msg={ok} /><ErrorBox error={error} />
      {editing ? (
        <TenantForm initial={tenant} submitLabel="Save changes" onSubmit={async (f) => { await tenantsApi.update(id, f); setOk('Tenant updated.'); setEditing(false); load(); }} />
      ) : (
        <div className="card info">
          <div><small>Phone</small><b>{tenant.phone}</b></div>
          <div><small>Email</small><b>{tenant.email}</b></div>
          <div><small>Emergency contact</small><b>{tenant.emergencyContact?.name}</b><div className="muted">{tenant.emergencyContact?.relationship || '—'} · {tenant.emergencyContact?.phone}</div></div>
        </div>)}
      <div className="card"><h3>Active leases</h3><LeaseTable leases={tenant.activeLeases} /></div>
      <div className="card"><h3>Lease history</h3><LeaseTable leases={tenant.leaseHistory} /></div>
    </>
  );
}
