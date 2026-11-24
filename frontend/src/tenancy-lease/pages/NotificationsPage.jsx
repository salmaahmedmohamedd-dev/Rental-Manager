import { useEffect, useState } from 'react';
import { notificationsApi } from '../api.js';
import { ErrorBox, Empty, Hero } from '../components/Feedback.jsx';

const ICON = { rent_due: ['💰', '#e8a23c'], rent_overdue: ['🚨', '#d9693f'], lease_expiry: ['⏳', '#9bb8d6'], maintenance: ['🔧', '#a9cf9f'], general: ['🔔', '#f0dcb7'] };

export default function NotificationsPage() {
  const [data, setData] = useState({ unreadCount: 0, items: [] });
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = () => notificationsApi.list(onlyUnread).then(setData).catch((e) => setError(e.message)).finally(() => setLoading(false));
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); /* eslint-disable-next-line */ }, [onlyUnread]); // near real-time polling

  const read = async (n) => { if (!n.read) { try { await notificationsApi.markRead(n._id); load(); } catch (e) { setError(e.message); } } };
  const readAll = async () => { try { await notificationsApi.markAllRead(); load(); } catch (e) { setError(e.message); } };

  return (
    <>
      <Hero title={<>Notifications {data.unreadCount > 0 && <span className="pill">{data.unreadCount} new</span>}</>} sub="Rent reminders, lease expiry and updates from across the system">
        <div className="row">
          <button onClick={readAll} disabled={!data.unreadCount}>✓ Mark all as read</button>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, textTransform: 'none', fontSize: 14, color: 'inherit' }}><input type="checkbox" style={{ width: 'auto', margin: 0 }} checked={onlyUnread} onChange={(e) => setOnlyUnread(e.target.checked)} /> Unread only</label>
        </div>
      </Hero>
      <ErrorBox error={error} />
      {loading ? <p className="muted">Loading…</p> : data.items.length === 0 ? <div className="card"><Empty icon="🎉" text="You're all caught up." /></div> : data.items.map((n) => {
        const [icon, bg] = ICON[n.type] || ICON.general;
        return (
          <div key={n._id} className={`notif ${n.read ? '' : 'unread'}`}>
            <div className="ico" style={{ background: bg }}>{icon}</div>
            <div className="body"><p>{n.message}</p><small>{n.type.replace('_', ' ')} · {new Date(n.createdAt).toLocaleString()}</small></div>
            {!n.read && <button className="secondary" onClick={() => read(n)}>Mark read</button>}
          </div>);
      })}
    </>
  );
}
