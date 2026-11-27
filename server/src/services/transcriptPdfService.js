import PDFDocument from 'pdfkit';

// Requirement 56: the PDF copy of a requirement 55 transcript. It prints what the
// transcript screen shows and nothing else; totals are the builder's values, never recalculated.
const MARGIN = 50;
const CELL_PADDING = 6;
const FOOTER_OFFSET = 32;
const COLUMNS = [
  { label: 'Course code', key: 'courseCode', width: 85 },
  { label: 'Course name', key: 'courseName', width: 220 },
  { label: 'Credits', key: 'creditHours', width: 55, align: 'right' },
  { label: 'Grade', key: 'grade', width: 55, align: 'right' },
  { label: 'Result', key: 'result', width: 80 },
];
const TABLE_WIDTH = COLUMNS.reduce((sum, column) => sum + column.width, 0);
const COLORS = { ink: '#172722', muted: '#66756f', line: '#d8dfd8', soft: '#f4f7f3' };

function printable(value) {
  return value === null || value === undefined || value === '' ? '—' : String(value);
}

export function transcriptPdfFilename(transcript, semester) {
  const safe = (value) => String(value ?? '').replace(/[^A-Za-z0-9_-]/g, '');
  const suffix = semester ? `-${safe(semester.season)}` : '';
  return `transcript-${safe(transcript.student?.studentId) || 'student'}-${safe(transcript.academicYear)}${suffix}.pdf`;
}

// Takes exactly the object returned by buildTranscript and resolves with the whole PDF in
// memory, so a rendering failure can still be answered with a normal JSON error.
export function renderTranscriptPdf(transcript, semester) {
  return new Promise((resolve, reject) => {
    try {
      // The built-in Helvetica fonts cover Latin characters only.
      const doc = new PDFDocument({ size: 'A4', margin: MARGIN, bufferPages: true, info: { Title: 'Academic transcript' } });
      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      const bottom = () => doc.page.height - MARGIN - 20;
      let y = MARGIN;

      function line(text, { font = 'Helvetica', size = 10, color = COLORS.ink, gap = 4 } = {}) {
        doc.font(font).fontSize(size).fillColor(color);
        doc.text(text, MARGIN, y, { width: TABLE_WIDTH });
        y = doc.y + gap;
      }

      function rowHeight(cells, font) {
        doc.font(font).fontSize(9);
        return Math.max(...COLUMNS.map((column, index) => doc.heightOfString(cells[index], { width: column.width - CELL_PADDING * 2 }))) + CELL_PADDING * 2;
      }

      function drawRow(cells, { font = 'Helvetica', fill = null } = {}) {
        const height = rowHeight(cells, font);
        if (fill) doc.rect(MARGIN, y, TABLE_WIDTH, height).fill(fill);
        doc.font(font).fontSize(9).fillColor(COLORS.ink);
        let x = MARGIN;
        COLUMNS.forEach((column, index) => {
          doc.text(cells[index], x + CELL_PADDING, y + CELL_PADDING, { width: column.width - CELL_PADDING * 2, align: column.align ?? 'left' });
          x += column.width;
        });
        y += height;
        doc.moveTo(MARGIN, y).lineTo(MARGIN + TABLE_WIDTH, y).lineWidth(0.5).strokeColor(COLORS.line).stroke();
      }

      const headerCells = COLUMNS.map((column) => column.label);
      const drawHeaderRow = () => drawRow(headerCells, { font: 'Helvetica-Bold', fill: COLORS.soft });

      function newPage() {
        doc.addPage();
        y = MARGIN;
      }

      // A table that reaches the end of a page continues on the next one under a repeated header row.
      function drawTable(title, results) {
        const firstCells = resultCells(results[0]);
        const needed = (title ? 20 : 0) + rowHeight(headerCells, 'Helvetica-Bold') + rowHeight(firstCells, 'Helvetica');
        if (y + needed > bottom()) newPage();
        if (title) line(title, { font: 'Helvetica-Bold', size: 10, gap: 6 });
        drawHeaderRow();
        for (const result of results) {
          const cells = resultCells(result);
          if (y + rowHeight(cells, 'Helvetica') > bottom()) {
            newPage();
            drawHeaderRow();
          }
          drawRow(cells);
        }
        y += 10;
      }

      function resultCells(result) {
        return [
          printable(result.courseCode), printable(result.courseName), printable(result.creditHours), printable(result.grade),
          result.passed === true ? 'Passed' : result.passed === false ? 'Failed' : '—',
        ];
      }

      function drawTotals(label, totals) {
        if (y + 22 > bottom()) newPage();
        const gpa = typeof totals?.gpa === 'number' ? totals.gpa.toFixed(2) : '—';
        line(`${label}:  Credits attempted ${printable(totals?.attemptedHours)}   ·   Credits earned ${printable(totals?.earnedHours)}   ·   GPA ${gpa}`,
          { font: 'Helvetica-Bold', size: 9, gap: 14 });
      }

      const student = transcript.student ?? {};
      const generatedAt = new Intl.DateTimeFormat('en-GB', {
        dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Cairo',
      }).format(new Date());

      line('ClassRoyale — GUC Advising', { size: 10, color: COLORS.muted, gap: 6 });
      line('Academic transcript', { font: 'Helvetica-Bold', size: 20, gap: 4 });
      line('Unofficial copy', { font: 'Helvetica-Oblique', size: 10, color: COLORS.muted, gap: 14 });
      for (const [label, value] of [
        ['Student', student.fullName], ['Student ID', student.studentId], ['Major', student.major],
        ['Academic year', transcript.academicYear], ['Generated', `${generatedAt} (Cairo time)`],
      ]) {
        doc.font('Helvetica-Bold').fontSize(10).fillColor(COLORS.ink).text(`${label}: `, MARGIN, y, { continued: true, width: TABLE_WIDTH });
        doc.font('Helvetica').text(printable(value));
        y = doc.y + 3;
      }
      y += 6;
      doc.moveTo(MARGIN, y).lineTo(MARGIN + TABLE_WIDTH, y).lineWidth(1).strokeColor(COLORS.line).stroke();
      y += 16;

      for (const season of semester ? [semester] : transcript.seasons ?? []) {
        if (y + 90 > bottom()) newPage();
        line(printable(season.termName ?? season.season), { font: 'Helvetica-Bold', size: 13, gap: 8 });
        if (season.regular?.length) drawTable(null, season.regular);
        else line('No regular exam results are recorded for this term.', { size: 9, color: COLORS.muted, gap: 10 });
        // Makeup tables exist only where the student sat a makeup in this term.
        if (season.firstMakeup?.length) drawTable('First makeup', season.firstMakeup);
        if (season.secondMakeup?.length) drawTable('Second makeup', season.secondMakeup);
        drawTotals(`${printable(season.termName ?? season.season)} totals`, season.totals);
      }

      if (!semester) {
        if (y + 40 > bottom()) newPage();
        doc.moveTo(MARGIN, y).lineTo(MARGIN + TABLE_WIDTH, y).lineWidth(1).strokeColor(COLORS.line).stroke();
        y += 12;
        drawTotals(`Academic year ${printable(transcript.academicYear)} totals`, transcript.totals);
      }

      // Footers are written last, when the page count is known.
      const pages = doc.bufferedPageRange();
      for (let index = 0; index < pages.count; index += 1) {
        doc.switchToPage(pages.start + index);
        doc.page.margins.bottom = 0;
        doc.font('Helvetica').fontSize(8).fillColor(COLORS.muted);
        const footerY = doc.page.height - FOOTER_OFFSET;
        doc.text('ClassRoyale — GUC Advising · Unofficial copy', MARGIN, footerY, { width: TABLE_WIDTH, align: 'left', lineBreak: false });
        doc.text(`Page ${index + 1} of ${pages.count}`, MARGIN, footerY, { width: TABLE_WIDTH, align: 'right', lineBreak: false });
      }
      doc.end();
    } catch (error) {
      reject(error);
    }
  });
}
