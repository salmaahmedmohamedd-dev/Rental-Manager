import { Empty } from '../ThemeKit.jsx';
import { date, money, monthLabel } from './format.js';

export default function RentReport({ report }) {
  return (
    <>
      <section className="card">
        <h3>Rent collection · {monthLabel(report.month)}</h3>
        <div className="table-wrap">
          <table>
            <thead>
              <tr><th>Property</th><th className="num">Expected</th><th className="num">Collected</th><th className="num">Outstanding</th><th className="num">Overdue</th></tr>
            </thead>
            <tbody>
              {report.properties.map((p) => (
                <tr key={p.propertyId}>
                  <td>{p.propertyName}</td>
                  <td className="num">{money(p.expected)}</td>
                  <td className="num">{money(p.collected)}</td>
                  <td className="num">{money(p.outstanding)}</td>
                  <td className="num">{money(p.overdue)}</td>
                </tr>
              ))}
              <tr>
                <td><b>Total</b></td>
                <td className="num"><b>{money(report.totals.expected)}</b></td>
                <td className="num"><b>{money(report.totals.collected)}</b></td>
                <td className="num"><b>{money(report.totals.outstanding)}</b></td>
                <td className="num"><b>{money(report.totals.overdue)}</b></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section className="card">
        <h3>Tenants with overdue rent</h3>
        {report.overdueTenants.length === 0 ? <Empty icon="🎉" text="Nobody is overdue." /> : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Tenant</th><th>Unit</th><th>Month</th><th>Due date</th><th className="num">Days late</th><th className="num">Outstanding</th></tr>
              </thead>
              <tbody>
                {report.overdueTenants.map((t) => (
                  <tr key={`${t.tenantId}-${t.period}`}>
                    <td>{t.tenantName}</td>
                    <td>{t.propertyName} · {t.unitNumber}</td>
                    <td>{monthLabel(t.period)}</td>
                    <td>{date(t.dueDate)}</td>
                    <td className="num">{t.daysLate}</td>
                    <td className="num"><b>{money(t.outstanding)}</b></td>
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
