import { useState } from 'react';
import { Hero } from '../ThemeKit.jsx';
import { getUser } from './session.js';
import useApi from './useApi.js';
import ChargesTable from './ChargesTable.jsx';
import RecordPaymentForm from './RecordPaymentForm.jsx';
import PaymentHistory from './PaymentHistory.jsx';
import { money, monthLabel, thisMonth } from './format.js';

const STATUSES = ['Pending', 'Partially Paid', 'Paid', 'Overdue'];

export default function RentPage() {
  const user = getUser();
  const staff = user.role !== 'tenant';
  const [filters, setFilters] = useState({ month: thisMonth(), propertyId: '', status: '' });
  const [tab, setTab] = useState('charges');
  const [paying, setPaying] = useState(null);
  const [notice, setNotice] = useState(null);

  const scope = useApi(staff ? '/api/rm/scope' : null);
  const charges = useApi('/api/rent-charges', filters);
  const set = (field) => (event) => setFilters({ ...filters, [field]: event.target.value });

  function handlePaid({ payment, charge }) {
    setPaying(null);
    setNotice(`Payment of ${money(payment.amount)} recorded for ${charge.tenant.name}. Status is now ${charge.status}.`);
    charges.reload();
  }

  const rows = charges.data || [];
  const outstanding = rows.reduce((sum, c) => sum + c.outstanding, 0);

  return (
    <>
      <Hero
        title={staff ? 'Rent' : 'My rent'}
        sub={charges.data
          ? `${monthLabel(filters.month)} · ${rows.length} charge${rows.length === 1 ? '' : 's'} · ${money(outstanding)} outstanding`
          : monthLabel(filters.month)}
      />

      <section className="card">
        <div className="toolbar">
          <label>Month <input type="month" value={filters.month} onChange={set('month')} /></label>
          {staff && (
            <label>Property
              <select value={filters.propertyId} onChange={set('propertyId')}>
                <option value="">All properties</option>
                {(scope.data?.properties || []).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
          )}
          <label>Status
            <select value={filters.status} onChange={set('status')}>
              <option value="">Any status</option>
              {STATUSES.map((s) => <option key={s}>{s}</option>)}
            </select>
          </label>
          <button type="button" className="secondary" onClick={() => setFilters({ month: thisMonth(), propertyId: '', status: '' })}>Clear</button>
        </div>
      </section>

      <div className="tabs" role="tablist">
        <button type="button" className={tab === 'charges' ? 'on' : ''} onClick={() => setTab('charges')}>Charges</button>
        <button type="button" className={tab === 'history' ? 'on' : ''} onClick={() => setTab('history')}>Payment history</button>
      </div>

      {notice && <div className="ok">{notice}</div>}

      {tab === 'charges' && (
        <>
          {paying && <RecordPaymentForm key={paying.id} charge={paying} onDone={handlePaid} onCancel={() => setPaying(null)} />}
          <section className="card">
            {charges.loading && <p className="muted">Loading charges…</p>}
            {charges.error && <div className="error">{charges.error.message}</div>}
            {charges.data && (
              <ChargesTable charges={rows} canPay={staff} onPay={(c) => { setNotice(null); setPaying(c); }} />
            )}
          </section>
        </>
      )}

      {tab === 'history' && (
        <section className="card">
          <PaymentHistory />
        </section>
      )}
    </>
  );
}
