// Person 7: CSV export helpers shared by the P7 admin pages (reqs 126, 127).

// Saves a CSV export response as a file. The server's filename (Content-Disposition) is used
// when it looks safe; otherwise `fallbackName`.
export async function saveCsvDownload(response, fallbackName) {
  const blob = await response.blob();
  const suppliedName = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1];
  const filename = suppliedName && /^[A-Za-z0-9-]+\.csv$/.test(suppliedName) ? suppliedName : fallbackName;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

// The server's "too many exports" message (429), plus how long to wait when it says.
export async function exportLimitMessage(response) {
  const result = await response.json().catch(() => ({}));
  const seconds = Number(response.headers.get('Retry-After'));
  const wait = Number.isFinite(seconds) && seconds > 0 ? ` You can export again in ${seconds} second${seconds === 1 ? '' : 's'}.` : '';
  return `${result.error || 'Too many exports in a short time. Please wait a moment and try again.'}${wait}`;
}
