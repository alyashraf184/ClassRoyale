import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchTranscriptPdf } from '../../client/src/academic/transcriptDownload.js';

const pdfResponse = (headers = {}) => new Response('%PDF-1.7\nexample\n%%EOF', { headers: { 'Content-Type': 'application/pdf', ...headers } });

test('requirement 56: download uses the displayed year and session credentials', async () => {
  const result = await fetchTranscriptPdf('/api/academic-history/me/transcripts', '2024-2025', {
    fetchImpl: async (url, options) => {
      assert.equal(url, '/api/academic-history/me/transcripts/2024-2025/pdf');
      assert.equal(options.credentials, 'include');
      assert.equal(options.cache, 'no-store');
      return pdfResponse({ 'Content-Disposition': 'attachment; filename="transcript-55-95501-2024-2025.pdf"' });
    },
  });
  assert.equal(result.filename, 'transcript-55-95501-2024-2025.pdf');
  assert.equal(await result.blob.slice(0, 5).text(), '%PDF-');
});

test('requirement 56: expired sessions do not produce a download', async () => {
  assert.equal(await fetchTranscriptPdf('/me', '2024-2025', { fetchImpl: async () => new Response('', { status: 401 }) }), null);
});

test('requirement 56: forbidden and missing transcripts show the server error', async () => {
  for (const status of [403, 404, 500]) {
    await assert.rejects(fetchTranscriptPdf('/me', '2024-2025', {
      fetchImpl: async () => new Response(JSON.stringify({ error: `Failure ${status}` }), { status }),
    }), new RegExp(`Failure ${status}`));
  }
});

function pdfResponseTruncated() {
  return new Response('%PDF-1.7\npartial', { headers: { 'Content-Type': 'application/pdf' } });
}

test('requirement 56: HTML and corrupt responses are not saved as PDFs', async () => {
  for (const response of [new Response('<html>Error</html>'), pdfResponseTruncated(), new Response('not a PDF', { headers: { 'Content-Type': 'application/pdf' } })]) {
    await assert.rejects(fetchTranscriptPdf('/me', '2024-2025', { fetchImpl: async () => response }), /PDF/);
  }
});

test('requirement 56: unsafe or absent attachment names use the selected year', async () => {
  for (const header of ['', 'attachment; filename="../../bad.pdf"']) {
    const result = await fetchTranscriptPdf('/me', '2024-2025', {
      fetchImpl: async () => pdfResponse({ 'Content-Disposition': header }),
    });
    assert.equal(result.filename, 'transcript-2024-2025.pdf');
  }
});
