import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { leasesApi, tenantsApi, propertiesApi } from '../api.js';
import { ErrorBox } from '../components/Feedback.jsx';

export default function LeaseNewPage() {
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [tenants, setTenants] = useState([]);
  const [properties, setProperties] = useState([]);
  const [units, setUnits] = useState([]);
  const [propertyId, setPropertyId] = useState('');
  const [f, setF] = useState({ tenantId: params.get('tenantId') || '', unitId: '', startDate: '', endDate: '', monthlyRent: '', dueDay: '1', deposit: '0' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    tenantsApi.search().then(setTenants).catch((e) => setError(e.message));
    propertiesApi.list().then(setProperties).catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    setUnits([]);
    if (propertyId) propertiesApi.units(propertyId).then((u) => setUnits(u.filter((x) => x.status === 'Vacant'))).catch((e) => setError(e.message));
  }, [propertyId]);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const pickUnit = (e) => {
    const u = units.find((x) => x._id === e.target.value);
    setF({ ...f, unitId: e.target.value, monthlyRent: u?.monthlyRent ?? f.monthlyRent });
  };

  async function submit(e) {
    e.preventDefault(); setError('');
    if (!f.tenantId || !f.unitId || !f.startDate || !f.endDate) return setError('Tenant, unit, start and end dates are required.');
    if (new Date(f.endDate) <= new Date(f.startDate)) return setError('End date must be after the start date.');
    if (!(Number(f.monthlyRent) > 0)) return setError('Monthly rent must be greater than zero.');
    setBusy(true);
    try {
      const lease = await leasesApi.create({ ...f, monthlyRent: Number(f.monthlyRent), dueDay: Number(f.dueDay), deposit: Number(f.deposit) });
      nav(`/leases/${lease._id}`);
    } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <>
      <div className="pagehead"><div><h2>Create lease</h2><p>Link a tenant to a vacant unit — the unit becomes Occupied automatically</p></div></div>
      <form onSubmit={submit} className="card">
        <ErrorBox error={error} />
        <div className="grid">
          <label>Tenant *<select value={f.tenantId} onChange={set('tenantId')}><option value="">Select…</option>
            {tenants.map((t) => <option key={t._id} value={t._id}>{t.fullName}</option>)}</select></label>
          <label>Property *<select value={propertyId} onChange={(e) => setPropertyId(e.target.value)}><option value="">Select…</option>
            {properties.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}</select></label>
          <label>Vacant unit *<select value={f.unitId} onChange={pickUnit} disabled={!propertyId}><option value="">Select…</option>
            {units.map((u) => <option key={u._id} value={u._id}>{u.unitNumber}</option>)}</select></label>
          <label>Monthly rent *<input type="number" min="0" step="0.01" value={f.monthlyRent} onChange={set('monthlyRent')} /></label>
          <label>Start date *<input type="date" value={f.startDate} onChange={set('startDate')} /></label>
          <label>End date *<input type="date" value={f.endDate} onChange={set('endDate')} /></label>
          <label>Payment day of month (1–28) *<input type="number" min="1" max="28" value={f.dueDay} onChange={set('dueDay')} /></label>
          <label>Security deposit<input type="number" min="0" step="0.01" value={f.deposit} onChange={set('deposit')} /></label>
        </div>
        <p><button disabled={busy}>{busy ? 'Creating…' : 'Create lease'}</button></p>
      </form>
    </>
  );
}
