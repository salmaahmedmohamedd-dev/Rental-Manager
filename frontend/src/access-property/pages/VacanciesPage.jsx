// Feature 2 - units that have been vacant longer than the threshold.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { vacancyApi } from '../api.js';
import { ErrorBox, Empty, fmt } from '../../tenancy-lease/components/Feedback.jsx';

export default function VacanciesPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { vacancyApi.list().then(setData).catch((e) => setError(e.message)); }, []);

  return (
    <>
      <div className="pagehead">
        <div><h2>Vacancy alerts</h2>
          <p>{data ? `Units vacant for more than ${data.thresholdDays} days. A daily check sends one alert per unit to the landlord and its manager.` : 'Loading…'}</p></div>
      </div>
      <ErrorBox error={error} />
      <div className="card">
        {!data ? null : data.units.length === 0 ? <Empty icon="🎉" text="No long-vacant units right now." /> : (
          <table>
            <thead><tr><th>Unit</th><th>Property</th><th>Vacant since</th><th>Days</th><th>Rent</th><th>Alert</th></tr></thead>
            <tbody>
              {data.units.map((u) => (
                <tr key={u.id}>
                  <td><b>{u.unitNumber}</b></td>
                  <td><Link to={`/properties/${u.propertyId}`}>{u.propertyName}</Link></td>
                  <td>{fmt(u.vacantSince)}</td>
                  <td><span className={`chip ${u.daysVacant >= data.thresholdDays * 2 ? 'red' : 'amber'}`}>{u.daysVacant} days</span></td>
                  <td>{u.monthlyRent?.toLocaleString() ?? '-'}</td>
                  <td>{u.alertedAt ? <small className="muted">sent {fmt(u.alertedAt)}</small> : <small className="muted">next daily check</small>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {data?.units.length > 0 && <p className="muted">Tip: open the property and press <b>Suggest rent</b> on the unit. A rent above the market range is a common reason for long vacancies.</p>}
    </>
  );
}
