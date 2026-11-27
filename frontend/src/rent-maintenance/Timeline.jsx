import { dateTime } from './format.js';

export default function Timeline({ history }) {
  return (
    <ul className="timeline">
      {history.map((h, index) => (
        <li key={index}>
          <b>{h.fromStatus ? `${h.fromStatus} → ${h.toStatus}` : 'Request sent'}</b>
          {h.note && <div>{h.note}</div>}
          <small>{h.changedBy.name} · {dateTime(h.changedAt)}</small>
        </li>
      ))}
    </ul>
  );
}
