export function numericValue(value) {
  return value === '' ? null : Number(value);
}

export async function fetchJson(path, { method = 'GET', body, signal } = {}) {
  const response = await fetch(path, {
    method,
    ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    signal,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result === null) {
    const error = new Error(result?.error ?? 'Не удалось получить ответ сервера.');
    error.status = response.status;
    error.payload = result;
    throw error;
  }
  return result;
}

export function postJson(path, body, signal) {
  return fetchJson(path, { method: 'POST', body, signal });
}
