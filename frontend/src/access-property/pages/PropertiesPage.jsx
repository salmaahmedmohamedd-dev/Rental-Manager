import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { propertyApi, isLandlord } from '../api.js';
import { ErrorBox, Empty } from '../../tenancy-lease/components/Feedback.jsx';

const emptyForm = { name: '', address: '', type: '', area: '' };

export default function PropertiesPage() {
  const [items, setItems] = useState(null);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [f, setF] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const landlord = isLandlord();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const load = () => propertyApi.list().then(setItems).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);

  async function submit(e) {
    e.preventDefault(); setError('');
    if (!f.name.trim() || !f.address.trim()) return setError('Name and address are required.');
    setBusy(true);
    try { await propertyApi.create(f); setF(emptyForm); setShowForm(false); await load(); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  const totals = (items || []).reduce((a, p) => ({ total: a.total + p.units.total, vacant: a.vacant + p.units.vacant, occupied: a.occupied + p.units.occupied }), { total: 0, vacant: 0, occupied: 0 });

  return (
    <>
      <div className="pagehead">
        <div><h2>Properties</h2><p>{landlord ? 'Your buildings and their units' : 'Properties assigned to you'}</p></div>
        {landlord && <button onClick={() => setShowForm(!showForm)}>{showForm ? 'Cancel' : '+ Add property'}</button>}
      </div>

      <div className="stats">
        <div className="stat"><small>Units</small><b>{totals.total}</b></div>
        <div className="stat"><small>Vacant</small><b>{totals.vacant}</b></div>
        <div className="stat"><small>Occupied</small><b>{totals.occupied}</b></div>
      </div>

      <ErrorBox error={error} />

      {showForm && (
        <form onSubmit={submit} className="card">
          <h3>New property</h3>
          <div className="grid">
            <label>Name *<input value={f.name} onChange={set('name')} /></label>
            <label>Address *<input value={f.address} onChange={set('address')} /></label>
            <label>Type<input value={f.type} onChange={set('type')} placeholder="Apartment building, villa…" /></label>
            <label>Area<input value={f.area} onChange={set('area')} placeholder="Maadi, Zamalek…" /></label>
          </div>
          <p><button disabled={busy}>{busy ? 'Saving…' : 'Save property'}</button></p>
        </form>
      )}

      <div className="card">
        {items === null ? <p className="muted">Loading…</p> : items.length === 0 ? (
          <Empty icon="🏢" text={landlord ? 'No properties yet. Add your first one.' : 'No properties are assigned to you yet.'} />
        ) : (
          <table>
            <thead><tr><th>Property</th><th>Area</th><th>Units</th><th>Vacant</th><th>Occupied</th><th>Maintenance</th></tr></thead>
            <tbody>
              {items.map((p) => (
                <tr key={p.id}>
                  <td><Link to={`/properties/${p.id}`}>{p.name}</Link><small className="muted" style={{ display: 'block' }}>{p.address}</small></td>
                  <td>{p.area || '-'}</td>
                  <td>{p.units.total}</td>
                  <td><span className="chip green">{p.units.vacant}</span></td>
                  <td><span className="chip red">{p.units.occupied}</span></td>
                  <td><span className="chip amber">{p.units.maintenance}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
