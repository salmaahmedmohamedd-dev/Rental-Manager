import { useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { getUser } from './session.js';
import useApi from './useApi.js';
import StatusBadge from './StatusBadge.jsx';
import StatusActions from './StatusActions.jsx';
import Timeline from './Timeline.jsx';
import { dateTime, money } from './format.js';

export default function RequestDetailPage() {
  const { id } = useParams();
  const location = useLocation();
  const staff = getUser().role !== 'tenant';
  const { data: request, error, loading, reload } = useApi(`/api/maintenance/${id}`);
  const [notice, setNotice] = useState(location.state?.notice || null);

  if (loading && !request) return <p className="muted">Loading…</p>;
  if (error) return <><p><Link to="/maintenance">← Back to maintenance</Link></p><div className="error">{error.message}</div></>;

  return (
    <>
      <p><Link to="/maintenance">← Back to maintenance</Link></p>
      <div className="pagehead">
        <div>
          <h2>{request.property.name} · Unit {request.unit.unitNumber}</h2>
          <div className="row" style={{ marginTop: 8 }}>
            <StatusBadge status={request.status} /><StatusBadge status={request.priority} />
            <span className="muted">{request.category}</span>
          </div>
        </div>
      </div>

      {notice && <div className="ok">{notice}</div>}

      <section className="card">
        <div className="info">
          <div><small>Tenant</small><b>{request.tenant?.name || 'Vacant unit'}</b></div>
          <div><small>Reported by</small><b>{request.requestedBy.name}</b></div>
          <div><small>Reported</small><b>{dateTime(request.createdAt)}</b></div>
          <div><small>Contractor</small><b>{request.contractorName || '—'}</b></div>
          <div><small>Contractor phone</small><b>{request.contractorPhone || '—'}</b></div>
          <div><small>Cost</small><b>{request.cost === null ? '—' : money(request.cost)}</b></div>
        </div>
      </section>

      <div className="cards-2">
        <section className="card">
          <h3>Problem</h3>
          <p className="description">{request.description}</p>
          {request.photoUrl && <><h4>Photo</h4><img className="photo" src={request.photoUrl} alt="Photo of the problem" /></>}
        </section>
        <section className="card">
          <h3>Progress</h3>
          <Timeline history={request.history} />
        </section>
      </div>

      {staff && (
        <section className="card">
          <h3>Update status</h3>
          <StatusActions
            key={request.status}
            request={request}
            onChanged={(updated) => { setNotice(`Status changed to ${updated.status}.`); reload(); }}
          />
        </section>
      )}
    </>
  );
}
