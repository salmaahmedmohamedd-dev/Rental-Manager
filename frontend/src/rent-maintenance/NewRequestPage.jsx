import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Empty } from '../ThemeKit.jsx';
import { api } from './api.js';
import useApi from './useApi.js';
import PhotoPicker from './PhotoPicker.jsx';

const CATEGORIES = ['Plumbing', 'Electrical', 'Appliance', 'Structural', 'Pest', 'Other'];
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];

export default function NewRequestPage() {
  const navigate = useNavigate();
  const scope = useApi('/api/rm/scope');
  const [form, setForm] = useState({ unitId: '', category: 'Plumbing', priority: 'Medium', description: '' });
  const [photoKey, setPhotoKey] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const set = (field) => (event) => { setError(null); setForm({ ...form, [field]: event.target.value }); };
  const fieldError = (field) => error?.details?.[field] && <span className="field-error">{error.details[field]}</span>;

  const units = (scope.data?.properties || []).flatMap((p) => p.units.map((u) => ({
    id: u.id, label: `${p.name} · ${u.unitNumber} (${u.lease ? u.lease.tenantName : 'vacant'})`
  })));
  const length = form.description.trim().length;

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);
    setSending(true);
    try {
      const body = { ...form, description: form.description.trim() };
      if (photoKey) body.photoKey = photoKey;
      const created = await api('/api/maintenance', { method: 'POST', body });
      navigate(`/maintenance/${created.id}`, { state: { notice: 'Your request was sent. You can follow its progress here.' } });
    } catch (err) {
      setError(err);
      setSending(false);
    }
  }

  if (scope.loading) return <p className="muted">Loading…</p>;
  if (scope.error) return <div className="error">{scope.error.message}</div>;

  return (
    <>
      <p><Link to="/maintenance">← Back to maintenance</Link></p>
      <div className="pagehead"><div><h2>New maintenance request</h2><p>Tell us what is wrong and how urgent it is.</p></div></div>
      {units.length === 0 ? (
        <section className="card"><Empty icon="🏠" text="You have no active lease, so there is no unit to report for." /></section>
      ) : (
        <section className="card">
          {error && !error.details?.unitId && !error.details?.description && !error.details?.category && !error.details?.priority && (
            <div className="error">{error.details?.photoKey || error.message}</div>
          )}
          <form onSubmit={handleSubmit} noValidate>
            <div className="form-grid">
              <label>Unit
                <select value={form.unitId} onChange={set('unitId')}>
                  <option value="">Choose a unit…</option>
                  {units.map((u) => <option key={u.id} value={u.id}>{u.label}</option>)}
                </select>
                {fieldError('unitId')}
              </label>
              <label>Category
                <select value={form.category} onChange={set('category')}>
                  {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
                </select>
                {fieldError('category')}
              </label>
              <label>Priority
                <select value={form.priority} onChange={set('priority')}>
                  {PRIORITIES.map((p) => <option key={p}>{p}</option>)}
                </select>
                {fieldError('priority')}
              </label>
              <label className="full">Description
                <textarea rows={5} maxLength={1000} value={form.description} onChange={set('description')}
                  placeholder="What is the problem, where is it, since when?" />
                <span className="hint">{length} / 1000 characters (at least 10)</span>
                {fieldError('description')}
              </label>
              <div className="full">
                <label>Photo</label>
                <PhotoPicker onChange={setPhotoKey} onBusy={setUploading} />
              </div>
            </div>
            <div className="actions">
              <button type="submit" disabled={sending || uploading}>{sending ? 'Sending…' : 'Send request'}</button>
              {uploading && <span className="muted">Waiting for the photo upload to finish…</span>}
            </div>
          </form>
        </section>
      )}
    </>
  );
}
