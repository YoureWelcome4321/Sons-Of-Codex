import { useEffect, useState } from 'react';

import { fetchJson } from './api.js';

export default function useApi(path) {
  const [result, setResult] = useState({ loading: true });
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchJson(path, { signal: controller.signal }).then(
      (data) => { if (!controller.signal.aborted) setResult({ data }); },
      (error) => { if (!controller.signal.aborted) setResult({ error }); },
    );
    return () => controller.abort();
  }, [path, retry]);

  function reload() {
    setResult({ loading: true });
    setRetry((previous) => previous + 1);
  }

  return { ...result, reload, receive: (data) => setResult({ data }) };
}
