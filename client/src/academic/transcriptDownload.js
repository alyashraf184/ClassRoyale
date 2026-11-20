// Always request the year currently displayed, using the authenticated session.
export async function fetchTranscriptPdf(baseEndpoint, academicYear, { fetchImpl = fetch, signal } = {}) {
  const response = await fetchImpl(`${baseEndpoint}/${encodeURIComponent(academicYear)}/pdf`, {
    credentials: 'include', cache: 'no-store', signal,
  });
  if (response.status === 401) return null;
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || 'Unable to download this transcript.');
  }
  if (!/^application\/pdf(?:;|$)/i.test(response.headers.get('Content-Type') || '')) {
    throw new Error('The server did not return a PDF. Please try again.');
  }
  const blob = await response.blob();
  const trailer = await blob.slice(-1024).text();
  if (await blob.slice(0, 5).text() !== '%PDF-' || !trailer.trimEnd().endsWith('%%EOF')) {
    throw new Error('The downloaded PDF is invalid. Please try again.');
  }
  const suppliedName = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1];
  const filename = suppliedName && /^[A-Za-z0-9_-]+\.pdf$/.test(suppliedName)
    ? suppliedName : `transcript-${academicYear.replace(/[^0-9-]/g, '')}.pdf`;
  return { blob, filename };
}
