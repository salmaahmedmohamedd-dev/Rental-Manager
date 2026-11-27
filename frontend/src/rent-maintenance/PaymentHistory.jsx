import { Empty } from '../ThemeKit.jsx';
import useApi from './useApi.js';
import { date, money, monthLabel } from './format.js';

export default function PaymentHistory({ query }) {
  const { data, error, loading } = useApi('/api/payments', query);
  if (loading) return <p className="muted">Loading payments…</p>;
  if (error) return <div className="error">{error.message}</div>;
  if (data.length === 0) return <Empty icon="💸" text="No payments recorded yet." />;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Paid on</th><th>Tenant</th><th>Unit</th><th>For</th><th>Method</th><th>Reference</th>
            <th className="num">Amount</th><th>Recorded by</th>
          </tr>
        </thead>
        <tbody>
          {data.map((p) => (
            <tr key={p.id}>
              <td>{date(p.paidOn)}</td>
              <td>{p.tenantName}</td>
              <td>{p.propertyName} · {p.unitNumber}</td>
              <td>{monthLabel(p.period)}</td>
              <td>{p.method}</td>
              <td>{p.reference || '—'}</td>
              <td className="num"><b>{money(p.amount)}</b></td>
              <td className="muted">{p.recordedBy.name}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
