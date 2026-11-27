import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Avatar, Empty } from '../ThemeKit.jsx';
import { getUser } from './session.js';
import { api } from './api.js';
import useApi from './useApi.js';
import StatusBadge from './StatusBadge.jsx';
import RecordPaymentForm from './RecordPaymentForm.jsx';
import { date, money, monthLabel } from './format.js';

export default function ChargeDetailPage() {
  const { id } = useParams();
  const role = getUser().role;
  const staff = role !== 'tenant';
  const { data: charge, error, loading, reload } = useApi(`/api/rent-charges/${id}`);
  const [notice, setNotice] = useState(null);
  const [undoError, setUndoError] = useState(null);

  async function undoPayment(p) {
    if (!window.confirm(`Undo the payment of ${money(p.amount)}? The amount will be owed again.`)) return;
    setUndoError(null);
    try {
      const { charge: updated } = await api(`/api/payments/${p.id}`, { method: 'DELETE' });
      setNotice(`Payment of ${money(p.amount)} undone. Status is now ${updated.status}.`);
      reload();
    } catch (err) {
      setUndoError(err.message);
    }
  }

  if (loading && !charge) return <p className="muted">Loading…</p>;
  if (error) return <><p><Link to="/rent">← Back to rent</Link></p><div className="error">{error.message}</div></>;

  return (
    <>
      <p><Link to="/rent">← Back to rent</Link></p>
      <div className="pagehead">
        <div className="hero">
          <Avatar name={charge.tenant.name} large />
          <div>
            <h2>{charge.property.name} · Unit {charge.unit.unitNumber}</h2>
            <div className="row" style={{ marginTop: 8 }}><StatusBadge status={charge.status} /><span className="muted">{monthLabel(charge.period)}</span></div>
          </div>
        </div>
      </div>

      {notice && <div className="ok">{notice}</div>}
      {undoError && <div className="error">{undoError}</div>}

      <section className="card">
        <div className="info">
          <div><small>Tenant</small><b>{charge.tenant.name}</b></div>
          <div><small>Month</small><b>{monthLabel(charge.period)}</b></div>
          <div>
            <small>Due date</small><b>{date(charge.dueDate)}</b>
            {charge.originalDueDate && (
              <span className="hint">Moved from {date(charge.originalDueDate)}: {charge.dueMovedReason}</span>
            )}
          </div>
          <div><small>Amount due</small><b>{money(charge.amountDue)}</b></div>
          <div><small>Paid</small><b>{money(charge.amountPaid)}</b></div>
          <div><small>Outstanding</small><b>{money(charge.outstanding)}</b></div>
        </div>
      </section>

      {staff && charge.outstanding > 0 && (
        <RecordPaymentForm
          key={charge.amountPaid}
          charge={charge}
          onDone={({ payment, charge: updated }) => {
            setNotice(`Payment of ${money(payment.amount)} recorded. Status is now ${updated.status}.`);
            reload();
          }}
        />
      )}

      <section className="card">
        <h3>Payments</h3>
        {charge.payments.length === 0 ? <Empty icon="💸" text="No payments for this month yet." /> : (
          <table>
            <thead><tr><th>Paid on</th><th>Method</th><th>Reference</th><th className="num">Amount</th><th>Recorded by</th>{role === 'landlord' && <th />}</tr></thead>
            <tbody>
              {charge.payments.map((p) => (
                <tr key={p.id}>
                  <td>{date(p.paidOn)}</td><td>{p.method}</td><td>{p.reference || '—'}</td>
                  <td className="num"><b>{money(p.amount)}</b></td><td className="muted">{p.recordedBy.name}</td>
                  {role === 'landlord' && (
                    <td><button type="button" className="danger" onClick={() => undoPayment(p)}>Undo</button></td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}
