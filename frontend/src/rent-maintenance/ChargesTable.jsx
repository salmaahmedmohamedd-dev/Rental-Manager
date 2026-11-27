import { Link } from 'react-router-dom';
import { Avatar, Empty } from '../ThemeKit.jsx';
import StatusBadge from './StatusBadge.jsx';
import { date, money, monthLabel } from './format.js';

export default function ChargesTable({ charges, canPay, onPay }) {
  if (charges.length === 0) return <Empty icon="🧾" text="No rent charges for these filters." />;
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Tenant</th><th>Month</th><th>Due date</th>
            <th className="num">Due</th><th className="num">Paid</th><th className="num">Outstanding</th>
            <th>Status</th><th />
          </tr>
        </thead>
        <tbody>
          {charges.map((c) => (
            <tr key={c.id}>
              <td>
                <div className="person">
                  <Avatar name={c.tenant.name} />
                  <div>{c.tenant.name}<small>{c.property.name} · {c.unit.unitNumber}</small></div>
                </div>
              </td>
              <td>{monthLabel(c.period)}</td>
              <td>
                {date(c.dueDate)}
                {c.originalDueDate && <span className="hint" title={c.dueMovedReason}>Moved from {date(c.originalDueDate)}</span>}
              </td>
              <td className="num">{money(c.amountDue)}</td>
              <td className="num">{money(c.amountPaid)}</td>
              <td className="num"><b>{money(c.outstanding)}</b></td>
              <td><StatusBadge status={c.status} /></td>
              <td>
                <div className="row">
                  {canPay && c.outstanding > 0 && (
                    <button type="button" className="secondary" onClick={() => onPay(c)}>Record payment</button>
                  )}
                  <Link to={`/rent/${c.id}`}>View →</Link>
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
