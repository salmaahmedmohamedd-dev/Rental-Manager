import { useState } from 'react';
import { api } from './api.js';
import { money, today, monthLabel } from './format.js';

const METHODS = ['Cash', 'Transfer', 'Cheque'];

export default function RecordPaymentForm({ charge, onDone, onCancel }) {
  const [form, setForm] = useState({ amount: String(charge.outstanding), paidOn: today(), method: 'Cash', reference: '' });
  const [error, setError] = useState(null);
  const [sending, setSending] = useState(false);
  const set = (field) => (event) => setForm({ ...form, [field]: event.target.value });
  const fieldError = (field) => error?.details?.[field] && <span className="field-error">{error.details[field]}</span>;

  async function handleSubmit(event) {
    event.preventDefault();
    setError(null);
    setSending(true);
    try {
      const body = { rentChargeId: charge.id, amount: form.amount.trim(), paidOn: form.paidOn, method: form.method };
      if (form.reference.trim()) body.reference = form.reference.trim();
      const result = await api('/api/payments', { method: 'POST', body });
      onDone(result);
    } catch (err) {
      setError(err);
      setSending(false);
    }
  }

  return (
    <section className="card">
      <h3>Record payment · {charge.tenant.name} · {monthLabel(charge.period)}</h3>
      <p className="muted">Outstanding: <b>{money(charge.outstanding)}</b> of {money(charge.amountDue)}</p>
      {error && !Object.keys(error.details || {}).some((k) => ['amount', 'paidOn', 'method', 'reference'].includes(k)) && (
        <div className="error">{error.message}</div>
      )}
      <form onSubmit={handleSubmit} noValidate>
        <div className="form-grid">
          <label>Amount
            <input inputMode="decimal" value={form.amount} onChange={set('amount')} />
            {fieldError('amount')}
          </label>
          <label>Paid on
            <input type="date" value={form.paidOn} max={today()} onChange={set('paidOn')} />
            {fieldError('paidOn')}
          </label>
          <label>Method
            <select value={form.method} onChange={set('method')}>
              {METHODS.map((m) => <option key={m}>{m}</option>)}
            </select>
            {fieldError('method')}
          </label>
          <label>Reference <span className="hint">Optional: transfer or cheque number</span>
            <input value={form.reference} maxLength={100} onChange={set('reference')} />
            {fieldError('reference')}
          </label>
        </div>
        <div className="actions">
          <button type="submit" disabled={sending}>{sending ? 'Saving…' : 'Save payment'}</button>
          {onCancel && <button type="button" className="secondary" onClick={onCancel} disabled={sending}>Cancel</button>}
        </div>
      </form>
    </section>
  );
}
