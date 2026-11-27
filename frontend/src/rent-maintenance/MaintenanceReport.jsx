import { Link } from 'react-router-dom';
import { Empty } from '../ThemeKit.jsx';
import StatusBadge from './StatusBadge.jsx';
import { date, money } from './format.js';

const COUNT_COLUMNS = [['open', 'Open'], ['inProgress', 'In progress'], ['resolved', 'Resolved'], ['closed', 'Closed'], ['total', 'Total']];

export default function MaintenanceReport({ report }) {
  return (
    <>
      <section className="card">
        <h3>Requests from {date(report.from)} to {date(report.to)}</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Property</th>{COUNT_COLUMNS.map(([, label]) => <th key={label} className="num">{label}</th>)}<th className="num">Cost</th></tr>
            </thead>
            <tbody>
              {report.properties.map((p) => (
                <tr key={p.propertyId}>
                  <td>{p.propertyName}</td>
                  {COUNT_COLUMNS.map(([key]) => <td key={key} className="num">{p[key]}</td>)}
                  <td className="num">{money(p.totalCost)}</td>
                </tr>
              ))}
              <tr>
                <td><b>Total</b></td>
                {COUNT_COLUMNS.map(([key]) => <td key={key} className="num"><b>{report.totals[key]}</b></td>)}
                <td className="num"><b>{money(report.totals.totalCost)}</b></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section className="card">
        <h3>Requests</h3>
        {report.requests.length === 0 ? <Empty icon="🔧" text="No requests in this period." /> : (
          <div className="table-wrap">
            <table>
              <thead><tr><th>Created</th><th>Unit</th><th>Category</th><th>Priority</th><th>Status</th><th className="num">Cost</th><th /></tr></thead>
              <tbody>
                {report.requests.map((r) => (
                  <tr key={r.id}>
                    <td>{date(r.createdAt)}</td>
                    <td>{r.property.name} · {r.unit.unitNumber}</td>
                    <td>{r.category}</td>
                    <td><StatusBadge status={r.priority} /></td>
                    <td><StatusBadge status={r.status} /></td>
                    <td className="num">{r.cost === null ? '—' : money(r.cost)}</td>
                    <td><Link to={`/maintenance/${r.id}`}>View →</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
