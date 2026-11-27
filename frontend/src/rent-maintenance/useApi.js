import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

export default function useApi(path, query) {
  const [state, setState] = useState({ data: null, error: null, loading: true });
  const queryKey = JSON.stringify(query || {});

  const load = useCallback(async () => {
    if (!path) return;
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await api(path, { query: JSON.parse(queryKey) });
      setState({ data, error: null, loading: false });
    } catch (error) {
      setState({ data: null, error, loading: false });
    }
  }, [path, queryKey]);

  useEffect(() => { load(); }, [load]);

  return { ...state, reload: load };
}
