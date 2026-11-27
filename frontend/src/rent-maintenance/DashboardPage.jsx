import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Empty, Hero } from '../ThemeKit.jsx';
import { api } from './api.js';
import { getUser } from './session.js';
import useApi from './useApi.js';
import ProgressBar from './ProgressBar.jsx';
import StatusBadge from './StatusBadge.jsx';
import { date, money, monthLabel, thisMonth } from './format.js';

export default function DashboardPage() {
  const isLandlord = getUser().role === 'landlord';
  const [month, setMonth] = useState(thisMonth());
  const [notice, setNotice] = useState(null);
  const [jobError, setJobError] = useState(null);
  const [running, setRunning] = useState(false);
  const dashboard = useApi('/api/dashboard', { month });
  const rent = useApi('/api/reports/rent', { month });

  async function runJob(path, describe) {
    setNotice(null);
    setJobError(null);
    setRunning(true);
    try {
      const result = await api(path, { method: 'POST' });
      setNotice(result.queued ? 'The job was queued. Refresh in a few seconds to see the result.' : describe(result));
      dashboard.reload();
      rent.reload();
    } catch (error) {
      setJobError(error.message);
    } finally {
      setRunning(false);
    }
  }

  const d = dashboard.data;
  return (
    <>
      <Hero title="Dashboard" sub={`${monthLabel(month)} at a glance: occupancy, rent and maintenance.`}>
        {isLandlord && (
          <div className="row">
            <button type="button" disabled={running}
              onClick={() => runJob('/api/rent-charges/generate', (r) => `Generated this month's rent: ${r.created} new charge${r.created === 1 ? '' : 's'}.`)}>
              Generate this month's rent
            </button>
            <button type="button" disabled={running}
              onClick={() => runJob('/api/rent-charges/mark-overdue', (r) => `${r.updated} charge${r.updated === 1 ? '' : 's'} marked overdue.`)}>
              Mark overdue
            </button>
          </div>
        )}
      </Hero>

      <section className="card">
        <div className="toolbar"><label>Month <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} /></label></div>
      </section>

      {notice && <div className="ok">{notice}</div>}
      {jobError && <div className="error">{jobError}</div>}
      {dashboard.error && <div className="error">{dashboard.error.message}</div>}
      {dashboard.loading && !d && <p className="muted">Loading dashboard…</p>}

      {d && (
        <>
          <div className="stats">
            <div className="stat"><small>Occupancy</small><b>{d.occupancy.rate}%</b><small>{d.occupancy.occupied} of {d.occupancy.total} units rented</small></div>
            <div className="stat"><small>Collected / due</small><b>{money(d.rent.collected)}</b><small>of {money(d.rent.due)} · {money(d.rent.overdueAmount)} overdue</small></div>
            <div className="stat"><small>Open maintenance</small><b>{d.maintenance.open + d.maintenance.inProgress}</b><small>{d.maintenance.open} open · {d.maintenance.inProgress} in progress</small></div>
          </div>

          <section className="card">
            <h3>Rent collected by property</h3>
            {rent.data?.properties.map((p) => (
              <div className="progress-row" key={p.propertyId}>
                <span>{p.propertyName}</span>
                <ProgressBar value={p.collected} max={p.expected} label={`${p.propertyName} rent collected`} />
                <small>{money(p.collected)} / {money(p.expected)}</small>
              </div>
            ))}
          </section>

          <div className="cards-2">
            <section className="card">
              <h3>Overdue tenants</h3>
              {d.overdueTenants.length === 0 ? <Empty icon="🎉" text="Nobody is overdue." /> : (
                <ul className="plain-list">
                  {d.overdueTenants.map((t) => (
                    <li key={`${t.tenantId}-${t.period}`}>
                      <span><b>{t.tenantName}</b><br /><small className="muted">{t.propertyName} · {t.unitNumber} · {monthLabel(t.period)}</small></span>
                      <span className="num"><b>{money(t.outstanding)}</b><br /><small className="muted">{t.daysLate} days late</small></span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="card">
              <h3>Latest maintenance</h3>
              {d.latestRequests.length === 0 ? <Empty icon="🔧" text="No requests yet." /> : (
                <ul className="plain-list">
                  {d.latestRequests.map((r) => (
                    <li key={r.id}>
                      <span><Link to={`/maintenance/${r.id}`}>{r.property.name} · {r.unit.unitNumber}</Link><br /><small className="muted">{r.category} · {date(r.createdAt)}</small></span>
                      <StatusBadge status={r.status} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}
