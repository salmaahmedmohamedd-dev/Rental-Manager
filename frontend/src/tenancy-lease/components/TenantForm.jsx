import { useState } from 'react';
import { ErrorBox } from './Feedback.jsx';

const empty = { fullName: '', phone: '', email: '', emergencyContact: { name: '', phone: '', relationship: '' } };

export default function TenantForm({ initial, onSubmit, submitLabel = 'Save' }) {
  const [f, setF] = useState(initial ? { ...empty, ...initial, emergencyContact: { ...empty.emergencyContact, ...initial.emergencyContact } } : empty);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setEC = (k) => (e) => setF({ ...f, emergencyContact: { ...f.emergencyContact, [k]: e.target.value } });

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!f.fullName.trim() || !f.phone.trim() || !f.email.trim() || !f.emergencyContact.name.trim() || !f.emergencyContact.phone.trim()) {
      return setError('Please fill in all required fields.');
    }
    setBusy(true);
    try { await onSubmit(f); } catch (err) { setError(err.message); } finally { setBusy(false); }
  }

  return (
    <form onSubmit={submit} className="card">
      <ErrorBox error={error} />
      <div className="grid">
        <label>Full name *<input value={f.fullName} onChange={set('fullName')} /></label>
        <label>Phone *<input value={f.phone} onChange={set('phone')} /></label>
        <label>Email *<input type="email" value={f.email} onChange={set('email')} /></label>
      </div>
      <h4>Emergency contact</h4>
      <div className="grid">
        <label>Name *<input value={f.emergencyContact.name} onChange={setEC('name')} /></label>
        <label>Phone *<input value={f.emergencyContact.phone} onChange={setEC('phone')} /></label>
        <label>Relationship<input value={f.emergencyContact.relationship} onChange={setEC('relationship')} /></label>
      </div>
      <p><button disabled={busy}>{busy ? 'Saving…' : submitLabel}</button></p>
    </form>
  );
}
