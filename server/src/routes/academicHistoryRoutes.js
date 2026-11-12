import { Router } from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { buildAcademicHistory, buildTranscript, isAcademicYear, listAttendedYears } from '../services/academicHistoryService.js';
import { renderTranscriptPdf, transcriptPdfFilename } from '../services/transcriptPdfService.js';

const router = Router();
// Academic results must not be reused from a browser or shared HTTP cache.
router.use((_request, response, next) => {
  response.set('Cache-Control', 'no-store');
  next();
});
router.use(requireAuth);

// Requirement 54: an Advising Student reads only their own history. The id always comes
// from the session; nothing supplied by the client can select another student.
router.get('/me', requireRole('advising_student'), async (request, response) => {
  const academicHistory = await buildAcademicHistory(request.authenticatedUserId);
  if (!academicHistory) return response.status(404).json({ error: 'Advising student not found.' });
  return response.json({ academicHistory });
});

// Advisors (with active membership) and Coordinators may open any advising student,
// including inactive accounts and students assigned to another Advisor.
router.get('/students/:id', requireRole('advisor', 'coordinator'), async (request, response) => {
  const academicHistory = await buildAcademicHistory(request.params.id);
  if (!academicHistory) return response.status(404).json({ error: 'Advising student not found.' });
  return response.json({ academicHistory });
});

// Requirement 55: transcripts follow exactly the same access rules as the history above.
async function sendYears(studentId, response) {
  const years = await listAttendedYears(studentId);
  if (!years) return response.status(404).json({ error: 'Advising student not found.' });
  return response.json({ years });
}

// Shared by the JSON and PDF routes: returns the transcript, or answers 400/404 and returns null.
async function loadTranscript(studentId, academicYear, response) {
  if (!isAcademicYear(academicYear)) {
    response.status(400).json({ error: 'Select a valid academic year such as 2025-2026.' });
    return null;
  }
  const transcript = await buildTranscript(studentId, academicYear);
  if (!transcript) {
    response.status(404).json({ error: 'Advising student not found.' });
    return null;
  }
  if (!transcript.seasons.length) {
    response.status(404).json({ error: 'No transcript for this academic year.' });
    return null;
  }
  return transcript;
}

async function sendTranscript(studentId, academicYear, response) {
  const transcript = await loadTranscript(studentId, academicYear, response);
  if (!transcript) return undefined;
  return response.json({ transcript });
}

// Requirement 56: the same transcript as a PDF. It is rendered completely before any
// header is sent, so every failure is still a JSON error.
async function sendTranscriptPdf(studentId, academicYear, response) {
  const transcript = await loadTranscript(studentId, academicYear, response);
  if (!transcript) return undefined;
  let pdf;
  try {
    pdf = await renderTranscriptPdf(transcript);
  } catch (error) {
    console.error('Transcript PDF rendering failed:', error.message);
    return response.status(500).json({ error: 'Unable to prepare the transcript PDF. Please try again.' });
  }
  response.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${transcriptPdfFilename(transcript)}"`,
    'Cache-Control': 'no-store',
    'Content-Length': String(pdf.length),
  });
  return response.end(pdf);
}

router.get('/me/transcripts', requireRole('advising_student'),
  (request, response) => sendYears(request.authenticatedUserId, response));
router.get('/me/transcripts/:academicYear', requireRole('advising_student'),
  (request, response) => sendTranscript(request.authenticatedUserId, request.params.academicYear, response));
router.get('/students/:id/transcripts', requireRole('advisor', 'coordinator'),
  (request, response) => sendYears(request.params.id, response));
router.get('/students/:id/transcripts/:academicYear', requireRole('advisor', 'coordinator'),
  (request, response) => sendTranscript(request.params.id, request.params.academicYear, response));
router.get('/me/transcripts/:academicYear/pdf', requireRole('advising_student'),
  (request, response) => sendTranscriptPdf(request.authenticatedUserId, request.params.academicYear, response));
router.get('/students/:id/transcripts/:academicYear/pdf', requireRole('advisor', 'coordinator'),
  (request, response) => sendTranscriptPdf(request.params.id, request.params.academicYear, response));

router.use((error, _request, response, _next) => {
  console.error('Academic history request failed:', error.message);
  return response.status(500).json({ error: 'Unable to load academic history. Please try again.' });
});

export default router;
