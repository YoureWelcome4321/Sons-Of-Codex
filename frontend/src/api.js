export function numericValue(value) {
  return value === '' ? null : Number(value);
}

export async function postJson(path, body, signal) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || result === null) {
    throw new Error(result?.error ?? 'Не удалось получить ответ сервера.');
  }
  return result;
}
