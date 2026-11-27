import { useState } from 'react';
import { api } from './api.js';

const TRANSITIONS = {
  'Open': { 'In Progress': ['contractorName'], 'Closed': ['note'] },
  'In Progress': { 'Resolved': ['cost'] },
  'Resolved': { 'Closed': [], 'In Progress': ['note'] },
  'Closed': {}
};
const BUTTON_LABEL = { 'In Progress': 'Start work', 'Resolved': 'Mark resolved', 'Closed': 'Close request' };

export default function StatusActions({ request, onChanged }) {
  const next = TRANSITIONS[request.status] || {};
  const [target, setTarget] = useState(null);
  const [form, setForm] = useState({ contractorName: request.contractorName || '', contractorPhone: request.contractorPhone || '', cost: '', note: '' });
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const set = (field) => (event) => setForm({ ...form, [field]: event.target.value });
  const fieldError = (field) => error?.details?.[field] && <span className="field-error">{error.details[field]}</span>;

  if (Object.keys(next).length === 0) return <p className="muted">This request is closed. No further changes.</p>;

  const label = (status) => (request.status === 'Resolved' && status === 'In Progress' ? 'Reopen' : BUTTON_LABEL[status]);
  const needs = target ? next[target] : [];

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);
    setSending(true);
    const body = { status: target };
    if (target === 'In Progress' && request.status === 'Open') {
      body.contractorName = form.contractorName.trim();
      if (form.contractorPhone.trim()) body.contractorPhone = form.contractorPhone.trim();
    }
    if (target === 'Resolved') body.cost = form.cost.trim();
    if (form.note.trim()) body.note = form.note.trim();
    try {
      const updated = await api(`/api/maintenance/${request.id}/status`, { method: 'PATCH', body });
      setTarget(null);
      onChanged(updated);
    } catch (err) {
      setError(err);
    } finally {
      setSending(false);
    }
  }

  return (
    <div>
      <div className="row">
        {Object.keys(next).map((status) => (
          <button key={status} type="button" className={target === status ? '' : 'secondary'}
            onClick={() => { setTarget(status); setError(null); }}>
            {label(status)}
          </button>
        ))}
      </div>
      {target && (
        <form onSubmit={handleSubmit} noValidate style={{ marginTop: 16 }}>
          {error && !Object.keys(error.details || {}).some((k) => ['contractorName', 'contractorPhone', 'cost', 'note'].includes(k)) && (
            <div className="error">{error.message}</div>
          )}
          <div className="form-grid">
            {target === 'In Progress' && request.status === 'Open' && (
              <>
                <label>Contractor name
                  <input value={form.contractorName} onChange={set('contractorName')} />
                  {fieldError('contractorName')}
                </label>
                <label>Contractor phone <span className="hint">Optional</span>
                  <input value={form.contractorPhone} onChange={set('contractorPhone')} />
                  {fieldError('contractorPhone')}
                </label>
              </>
            )}
            {target === 'Resolved' && (
              <label>Cost of the repair
                <input inputMode="decimal" value={form.cost} onChange={set('cost')} placeholder="0" />
                {fieldError('cost')}
              </label>
            )}
            <label className={target === 'Resolved' ? '' : 'full'}>
              {needs.includes('note') ? 'Reason' : 'Note'} {!needs.includes('note') && <span className="hint">Optional</span>}
              <input value={form.note} onChange={set('note')} />
              {fieldError('note')}
            </label>
          </div>
          <div className="actions">
            <button type="submit" disabled={sending}>{sending ? 'Saving…' : `Confirm: ${target}`}</button>
            <button type="button" className="secondary" onClick={() => setTarget(null)} disabled={sending}>Cancel</button>
          </div>
        </form>
      )}
    </div>
  );
}
