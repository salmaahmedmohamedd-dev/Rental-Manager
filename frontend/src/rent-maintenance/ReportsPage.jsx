import { useState } from 'react';
import { Hero } from '../ThemeKit.jsx';
import useApi from './useApi.js';
import RentReport from './RentReport.jsx';
import MaintenanceReport from './MaintenanceReport.jsx';
import ExportButton from './ExportButton.jsx';
import { thisMonth } from './format.js';

export default function ReportsPage() {
  const [tab, setTab] = useState('rent');
  const [rentFilters, setRentFilters] = useState({ month: thisMonth(), propertyId: '' });
  const [maintFilters, setMaintFilters] = useState({ from: '', to: '', propertyId: '' });
  const scope = useApi('/api/rm/scope');
  const rent = useApi(tab === 'rent' ? '/api/reports/rent' : null, rentFilters);
  const maint = useApi(tab === 'maintenance' ? '/api/reports/maintenance' : null, maintFilters);
  const properties = scope.data?.properties || [];
  const current = tab === 'rent' ? rent : maint;

  const propertySelect = (filters, setFilters) => (
    <label>Property
      <select value={filters.propertyId} onChange={(e) => setFilters({ ...filters, propertyId: e.target.value })}>
        <option value="">All properties</option>
        {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </label>
  );

  return (
    <>
      <Hero title="Reports" sub="Rent collection, overdue tenants and maintenance costs, ready to export as PDF." />

      <div className="tabs" role="tablist">
        <button type="button" className={tab === 'rent' ? 'on' : ''} onClick={() => setTab('rent')}>Rent collection</button>
        <button type="button" className={tab === 'maintenance' ? 'on' : ''} onClick={() => setTab('maintenance')}>Maintenance</button>
      </div>

      <section className="card">
        <div className="toolbar">
          {tab === 'rent' ? (
            <>
              <label>Month <input type="month" value={rentFilters.month} onChange={(e) => setRentFilters({ ...rentFilters, month: e.target.value })} /></label>
              {propertySelect(rentFilters, setRentFilters)}
              <ExportButton type="rent" params={rentFilters} />
            </>
          ) : (
            <>
              <label>From <input type="date" value={maintFilters.from} onChange={(e) => setMaintFilters({ ...maintFilters, from: e.target.value })} /></label>
              <label>To <input type="date" value={maintFilters.to} onChange={(e) => setMaintFilters({ ...maintFilters, to: e.target.value })} /></label>
              {propertySelect(maintFilters, setMaintFilters)}
              <ExportButton type="maintenance" params={maintFilters} />
            </>
          )}
        </div>
        {tab === 'maintenance' && !maintFilters.from && !maintFilters.to && <span className="hint">No dates chosen: showing the last 90 days.</span>}
      </section>

      {current.loading && <p className="muted">Loading report…</p>}
      {current.error && <div className="error">{current.error.message}</div>}
      {tab === 'rent' && rent.data && <RentReport report={rent.data} />}
      {tab === 'maintenance' && maint.data && <MaintenanceReport report={maint.data} />}
    </>
  );
}
