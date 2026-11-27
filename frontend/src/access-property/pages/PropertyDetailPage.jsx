import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { propertyApi, unitApi, managerApi, rentApi, isLandlord } from '../api.js';
import { ErrorBox, OkBox, Empty, fmt } from '../../tenancy-lease/components/Feedback.jsx';

const emptyUnit = { unitNumber: '', floor: '', rooms: '', sizeSqm: '', monthlyRent: '' };
const STATUS_CLASS = { Vacant: 'green', Occupied: 'red', 'Under Maintenance': 'amber' };
const clean = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== ''));

export default function PropertyDetailPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const landlord = isLandlord();
  const [p, setP] = useState(null);
  const [units, setUnits] = useState([]);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [u, setU] = useState(emptyUnit);
  const [editing, setEditing] = useState(null);   // unit being edited: { id, unitNumber, floor, rooms, sizeSqm, monthlyRent }
  const [editProp, setEditProp] = useState(null); // { name, address, type, area } while editing the property
  const [busy, setBusy] = useState(false);
  const [managers, setManagers] = useState([]);
  const [pick, setPick] = useState('');
  const [rent, setRent] = useState({});   // unitId -> suggestion response (or { loading })

  const load = () => Promise.all([propertyApi.get(id), propertyApi.units(id)])
    .then(([prop, list]) => { setP(prop); setUnits(list); })
    .catch((e) => setError(e.message));
  useEffect(() => { load(); }, [id]);
  useEffect(() => { if (landlord) managerApi.list().then((l) => setManagers(l.filter((m) => m.status === 'active'))).catch(() => {}); }, [landlord]);

  const assign = (managerId) => run(async () => {
    const r = await managerApi.assign(id, managerId || undefined);
    setPick('');
    setMsg(`Assigned to ${r.manager.name}: ${r.reason}.`);
  });
  async function suggestRent(unit) {
    setRent((x) => ({ ...x, [unit.id]: { loading: true } }));
    try { const r = await rentApi.suggest(unit.id); setRent((x) => ({ ...x, [unit.id]: r })); }
    catch (err) { setRent((x) => ({ ...x, [unit.id]: null })); setError(err.message); }
  }

  const run = async (fn, okText) => {
    setError(''); setMsg(''); setBusy(true);
    try { await fn(); if (okText) setMsg(okText); await load(); }
    catch (err) { setError(err.message); } finally { setBusy(false); }
  };

  function addUnit(e) {
    e.preventDefault();
    if (!u.unitNumber.trim() || !u.monthlyRent) return setError('Unit number and monthly rent are required.');
    run(async () => { await propertyApi.addUnit(id, clean(u)); setU(emptyUnit); }, `Unit ${u.unitNumber} added.`);
  }
  const archive = () => {
    if (!window.confirm(`Archive ${p.name}? It will disappear from your lists.`)) return;
    setError('');
    propertyApi.archive(id).then(() => nav('/properties')).catch((e) => setError(e.message));
  };

  if (!p) return <><ErrorBox error={error} />{!error && <p className="muted">Loading…</p>}</>;

  return (
    <>
      <div className="pagehead">
        <div>
          <p><Link to="/properties">← Properties</Link></p>
          <h2>{p.name}</h2>
          <p>{p.address}{p.area ? ` · ${p.area}` : ''}{p.type ? ` · ${p.type}` : ''}</p>
        </div>
        {landlord && (
          <div className="row">
            <button className="secondary" onClick={() => setEditProp(editProp ? null : { name: p.name, address: p.address || '', type: p.type || '', area: p.area || '' })}>{editProp ? 'Cancel' : 'Edit property'}</button>
            <button className="danger" onClick={archive}>Archive property</button>
          </div>
        )}
      </div>

      <div className="stats">
        <div className="stat"><small>Vacant</small><b>{p.units.vacant}</b></div>
        <div className="stat"><small>Under maintenance</small><b>{p.units.maintenance}</b></div>
        <div className="stat"><small>Occupied</small><b>{p.units.occupied}</b></div>
      </div>

      <ErrorBox error={error} /><OkBox msg={msg} />

      {editProp && (
        <form className="card" onSubmit={(e) => { e.preventDefault(); run(async () => { await propertyApi.update(id, editProp); setEditProp(null); }, 'Property updated.'); }}>
          <h3>Edit property</h3>
          <div className="grid">
            <label>Name *<input value={editProp.name} onChange={(e) => setEditProp({ ...editProp, name: e.target.value })} /></label>
            <label>Address *<input value={editProp.address} onChange={(e) => setEditProp({ ...editProp, address: e.target.value })} /></label>
            <label>Type<input value={editProp.type} onChange={(e) => setEditProp({ ...editProp, type: e.target.value })} /></label>
            <label>Area<input value={editProp.area} onChange={(e) => setEditProp({ ...editProp, area: e.target.value })} placeholder="Filled from the address if empty" /></label>
          </div>
          <p><button disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button></p>
        </form>
      )}

      {editing && (
        <form className="card" onSubmit={(e) => {
          e.preventDefault();
          const { id: unitId, ...fields } = editing;
          run(async () => { await unitApi.update(unitId, clean(fields)); setEditing(null); }, `Unit ${editing.unitNumber} updated.`);
        }}>
          <h3>Edit unit {editing.unitNumber}</h3>
          <div className="grid">
            <label>Unit number *<input value={editing.unitNumber} onChange={(e) => setEditing({ ...editing, unitNumber: e.target.value })} /></label>
            <label>Monthly rent *<input type="number" min="0" step="0.01" value={editing.monthlyRent} onChange={(e) => setEditing({ ...editing, monthlyRent: e.target.value })} /></label>
            <label>Floor<input type="number" value={editing.floor} onChange={(e) => setEditing({ ...editing, floor: e.target.value })} /></label>
            <label>Rooms<input type="number" min="0" value={editing.rooms} onChange={(e) => setEditing({ ...editing, rooms: e.target.value })} /></label>
            <label>Size (m²)<input type="number" min="0" step="0.1" value={editing.sizeSqm} onChange={(e) => setEditing({ ...editing, sizeSqm: e.target.value })} /></label>
          </div>
          <p className="row"><button disabled={busy}>{busy ? 'Saving…' : 'Save unit'}</button><button type="button" className="secondary" onClick={() => setEditing(null)}>Cancel</button></p>
        </form>
      )}

      <div className="card">
        <h3>Manager</h3>
        <div className="row">
          {p.managers.length ? p.managers.map((m) => <span key={m.id} className="badge">{m.name}</span>) : <span className="muted">No manager assigned yet.</span>}
          {landlord && (
            <>
              <button className="secondary" disabled={busy} onClick={() => assign()}>Auto-assign</button>
              <select value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Choose a manager…</option>
                {managers.map((m) => <option key={m.id} value={m.id}>{m.name} ({m.workload}/{m.maxWorkload} units)</option>)}
              </select>
              <button className="secondary" disabled={busy || !pick} onClick={() => assign(pick)}>Assign</button>
            </>
          )}
        </div>
      </div>

      {landlord && (
        <form onSubmit={addUnit} className="card">
          <h3>Add unit</h3>
          <div className="grid">
            <label>Unit number *<input value={u.unitNumber} onChange={(e) => setU({ ...u, unitNumber: e.target.value })} /></label>
            <label>Monthly rent *<input type="number" min="0" step="0.01" value={u.monthlyRent} onChange={(e) => setU({ ...u, monthlyRent: e.target.value })} /></label>
            <label>Floor<input type="number" value={u.floor} onChange={(e) => setU({ ...u, floor: e.target.value })} /></label>
            <label>Rooms<input type="number" min="0" value={u.rooms} onChange={(e) => setU({ ...u, rooms: e.target.value })} /></label>
            <label>Size (m²)<input type="number" min="0" step="0.1" value={u.sizeSqm} onChange={(e) => setU({ ...u, sizeSqm: e.target.value })} /></label>
          </div>
          <p><button disabled={busy}>{busy ? 'Saving…' : 'Add unit'}</button></p>
        </form>
      )}

      <div className="card">
        <h3>Units</h3>
        {units.length === 0 ? <Empty icon="🚪" text="No units yet." /> : (
          <table>
            <thead><tr><th>Unit</th><th>Floor</th><th>Rooms</th><th>Size</th><th>Rent / month</th><th>Status</th><th></th></tr></thead>
            <tbody>
              {units.map((x) => (
                <tr key={x.id}>
                  <td><b>{x.unitNumber}</b></td>
                  <td>{x.floor ?? '-'}</td>
                  <td>{x.rooms ?? '-'}</td>
                  <td>{x.sizeSqm ? `${x.sizeSqm} m²` : '-'}</td>
                  <td>
                    <span className="row">{x.monthlyRent?.toLocaleString() ?? '-'}
                      <button className="secondary" onClick={() => { setEditing({ id: x.id, unitNumber: x.unitNumber, monthlyRent: x.monthlyRent ?? '', floor: x.floor ?? '', rooms: x.rooms ?? '', sizeSqm: x.sizeSqm ?? '' }); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>Edit</button></span>
                  </td>
                  <td>
                    <span className={`chip ${STATUS_CLASS[x.status]}`}>{x.status}</span>
                    {x.status === 'Vacant' && x.vacantSince && <small className="muted" style={{ display: 'block' }}>since {fmt(x.vacantSince)}</small>}
                  </td>
                  <td>
                    {x.status === 'Vacant' && <button className="secondary" disabled={busy} onClick={() => run(() => unitApi.setStatus(x.id, 'Under Maintenance'), `Unit ${x.unitNumber} is under maintenance.`)}>Maintenance</button>}
                    {x.status === 'Under Maintenance' && <button className="secondary" disabled={busy} onClick={() => run(() => unitApi.setStatus(x.id, 'Vacant'), `Unit ${x.unitNumber} is vacant again.`)}>Mark vacant</button>}
                    {x.status === 'Occupied' && <small className="muted">Has a lease</small>}
                    <button className="secondary" style={{ marginLeft: 6 }} onClick={() => suggestRent(x)}>Suggest rent</button>
                    {rent[x.id] && <RentBox r={rent[x.id]} busy={busy}
                      onApply={(v) => run(async () => { await unitApi.update(x.id, { monthlyRent: v }); setRent((y) => ({ ...y, [x.id]: null })); }, `Rent of unit ${x.unitNumber} set to ${v.toLocaleString()}.`)} />}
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

// Feature 1 - shows the suggested range for one unit.
const POSITION = { below: ['amber', 'below the market'], within: ['green', 'within the market range'], above: ['red', 'above the market'] };
function RentBox({ r, onApply, busy }) {
  if (r.loading) return <small className="muted" style={{ display: 'block' }}>Calculating…</small>;
  if (!r.suggestion) return <small className="muted" style={{ display: 'block' }}>{r.reason}</small>;
  const s = r.suggestion;
  const [cls, label] = POSITION[s.position] || [];
  return (
    <div style={{ marginTop: 8, padding: 10, border: '2px dashed var(--line)', borderRadius: 12, minWidth: 220 }}>
      <b>{s.min.toLocaleString()} – {s.max.toLocaleString()}</b> / month<br />
      <small className="muted">Suggested {s.suggested.toLocaleString()} · {s.comparables} {s.basis} units · {s.confidence} confidence · by {s.comparedBy}</small>
      {label && <div><span className={`chip ${cls}`}>Current rent is {label}</span></div>}
      {s.vacancy?.note && <small className="muted" style={{ display: 'block', marginTop: 6 }}>⏳ {s.vacancy.note}</small>}
      {s.currentRent !== s.suggested && <p style={{ margin: '8px 0 0' }}><button disabled={busy} onClick={() => onApply(s.suggested)}>Use {s.suggested.toLocaleString()}</button></p>}
    </div>
  );
}
