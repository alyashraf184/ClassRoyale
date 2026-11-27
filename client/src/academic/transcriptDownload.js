export async function fetchTranscriptPdf(baseEndpoint, academicYear, { season, fetchImpl = fetch, signal } = {}) {
  const query = season ? `?season=${encodeURIComponent(season)}` : '';
  const response = await fetchImpl(`${baseEndpoint}/${encodeURIComponent(academicYear)}/pdf${query}`, {
    credentials: 'include', cache: 'no-store', headers: { Accept: 'application/json' }, signal,
  });
  if (response.status === 401) return null;
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || 'Unable to download this transcript.');
  }
  const type = response.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
  let blob;
  let suppliedName;
  if (type === 'application/json') {
    const payload = await response.json();
    try {
      if (typeof payload?.data !== 'string') throw new Error();
      const bytes = Uint8Array.from(atob(payload.data), (char) => char.charCodeAt(0));
      blob = new Blob([bytes], { type: 'application/pdf' });
    } catch {
      throw new Error('The downloaded PDF is invalid. Please try again.');
    }
    suppliedName = payload.filename;
  } else if (type === 'application/pdf') {
    blob = await response.blob();
    suppliedName = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') || '')?.[1];
  } else {
    throw new Error('The server did not return a PDF. Please try again.');
  }
  const trailer = await blob.slice(-1024).text();
  if (await blob.slice(0, 5).text() !== '%PDF-' || !trailer.trimEnd().endsWith('%%EOF')) {
    throw new Error('The downloaded PDF is invalid. Please try again.');
  }
  const suffix = season ? `-${season.replace(/[^A-Za-z0-9_-]/g, '')}` : '';
  const filename = typeof suppliedName === 'string' && /^[A-Za-z0-9_-]+\.pdf$/.test(suppliedName)
    ? suppliedName : `transcript-${academicYear.replace(/[^0-9-]/g, '')}${suffix}.pdf`;
  return { blob, filename };
}
