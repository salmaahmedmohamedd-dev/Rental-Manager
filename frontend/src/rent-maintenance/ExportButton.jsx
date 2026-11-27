import { useEffect, useRef, useState } from 'react';
import { api } from './api.js';

const POLL_MS = 2000;
const GIVE_UP_MS = 60000;

export default function ExportButton({ type, params }) {
  const [state, setState] = useState({ phase: 'idle' });
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);
  const paramsKey = JSON.stringify(params);
  useEffect(() => { clearTimeout(timer.current); setState({ phase: 'idle' }); }, [paramsKey]);

  async function poll(jobId, startedAt) {
    try {
      const job = await api(`/api/reports/jobs/${jobId}`);
      if (job.status === 'Done') return setState({ phase: 'done', url: job.downloadUrl });
      if (job.status === 'Failed') return setState({ phase: 'failed', message: job.error || 'The export failed.' });
      if (Date.now() - startedAt > GIVE_UP_MS) return setState({ phase: 'failed', message: 'The export is taking too long. Try again later.' });
      timer.current = setTimeout(() => poll(jobId, startedAt), POLL_MS);
    } catch (error) {
      setState({ phase: 'failed', message: error.message });
    }
  }

  async function start() {
    setState({ phase: 'working' });
    try {
      const body = { type };
      for (const [key, value] of Object.entries(params)) if (value) body[key] = value;
      const { jobId } = await api('/api/reports/export', { method: 'POST', body });
      poll(jobId, Date.now());
    } catch (error) {
      setState({ phase: 'failed', message: error.message });
    }
  }

  return (
    <div className="row">
      <button type="button" onClick={start} disabled={state.phase === 'working'}>
        {state.phase === 'working' ? 'Preparing PDF…' : 'Export PDF'}
      </button>
      {state.phase === 'done' && <a className="btn secondary" href={state.url} target="_blank" rel="noreferrer">Download PDF</a>}
      {state.phase === 'failed' && <span className="field-error">{state.message}</span>}
    </div>
  );
}
