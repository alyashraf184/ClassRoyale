// The CSEN and DMET catalogue, from the "MET and DMET Curriculum" sheet of the requirements
// workbook. `hours` are the sheet's weekly lecture/tutorial/lab hours (2 hours = 1 session);
// credit hours are rounded up to the even totals the offering validator requires.
// `majors` lists the programmes whose study plan includes the course; `plan` overrides the
// semester in which a programme takes it (DMET 502 is semester 5 for DMET, 7 for CSEN).
// Courses students commonly repeat are offered in Winter and Spring so failures can be retaken.

const BOTH = ['CSEN', 'DMET'];
const CSEN = ['CSEN'];
const DMET = ['DMET'];

function course(code, name, creditHours, semester, majors, hours, { type = 'core', prerequisites = [], seasons, plan } = {}) {
  const faculty = code.startsWith('DMET') ? 'DMET' : 'CSEN';
  return {
    code, name, creditHours, type, faculty, majors, recommendedSemester: semester, hours,
    offeringSeasons: seasons ?? [semester % 2 ? 'Winter' : 'Spring'],
    prerequisites,
    plan: plan ?? Object.fromEntries(majors.map((major) => [major, semester])),
  };
}

export const CURRICULUM = [
  // Semester 1
  course('CSEN 102', 'Introduction to Computer Science', 6, 1, BOTH, [2, 2, 2], { seasons: ['Winter', 'Spring'] }),
  course('MATH 103', 'Maths', 8, 1, BOTH, [4, 4, 0], { seasons: ['Winter', 'Spring'] }),
  course('CHEMP 102', 'Chemistry (p)', 2, 1, BOTH, [0, 0, 2]),
  course('CHEMT 102', 'Chemistry (t)', 4, 1, BOTH, [2, 2, 0]),
  course('PHYS 101', 'Physics', 6, 1, BOTH, [3, 2, 0], { seasons: ['Winter', 'Spring'] }),
  course('EDPT 201', 'Production Technology', 4, 1, BOTH, [1, 2, 0]),
  course('AS 102', 'English for Academic Purposes', 2, 1, BOTH, [0, 2, 0], { seasons: ['Winter', 'Spring'] }),
  course('SM 101', 'Scientific Methods', 2, 1, BOTH, [0, 2, 0], { seasons: ['Winter', 'Spring'] }),
  course('DE 101', 'German 1', 4, 1, BOTH, [0, 4, 0], { type: 'huma', seasons: ['Winter', 'Spring'] }),
  // Semester 2
  course('MATH 203', 'Mathematics I', 8, 2, BOTH, [4, 4, 0], { prerequisites: ['MATH 103'], seasons: ['Winter', 'Spring'] }),
  course('PHYS 202', 'Physics II', 6, 2, BOTH, [3, 2, 0], { prerequisites: ['PHYS 101'] }),
  course('CSEN 202', 'Introduction to Computer Programming', 6, 2, BOTH, [2, 2, 2], { prerequisites: ['CSEN 102'], seasons: ['Winter', 'Spring'] }),
  course('ENGD 301', 'Engineering Drawing & Design', 4, 2, BOTH, [1, 2, 0]),
  course('ELCT 201', 'Digital Logic Design', 4, 2, BOTH, [2, 2, 0]),
  course('DE 202', 'German 2', 4, 2, BOTH, [0, 4, 0], { type: 'huma', seasons: ['Winter', 'Spring'] }),
  // Semester 3
  course('MATH 301', 'Mathematics III', 8, 3, BOTH, [4, 4, 0], { prerequisites: ['MATH 103', 'MATH 203'] }),
  course('PHYSP 301', 'Physics III (p)', 2, 3, BOTH, [0, 0, 2]),
  course('PHYST 301', 'Physics III (t)', 6, 3, BOTH, [3, 2, 0], { prerequisites: ['PHYS 101', 'PHYS 202'] }),
  course('ELCT 301', 'Electric Circuits I', 6, 3, BOTH, [2, 2, 2]),
  course('CSEN 301', 'Data Structures and Algorithms', 6, 3, BOTH, [2, 2, 2], { prerequisites: ['CSEN 102', 'CSEN 202'], seasons: ['Winter', 'Spring'] }),
  course('DE 303', 'German 3', 4, 3, BOTH, [0, 4, 0], { type: 'huma', seasons: ['Winter', 'Spring'] }),
  // Semester 4
  course('MATH 401', 'Mathematics IV Probability and Statistics', 4, 4, BOTH, [2, 2, 0], { prerequisites: ['MATH 103', 'MATH 203', 'MATH 301'] }),
  course('CSEN 403', 'Concepts of Programming Languages', 4, 4, BOTH, [2, 2, 0], { prerequisites: ['CSEN 202'] }),
  course('CSIS 402', 'Computer Organization and System Programming', 4, 4, BOTH, [2, 2, 0], { prerequisites: ['ELCT 201'] }),
  course('CSEN 401', 'Computer Programming Lab', 4, 4, BOTH, [2, 0, 2], { prerequisites: ['CSEN 202', 'CSEN 301'] }),
  course('ELCT 401', 'Electric Circuits II', 6, 4, BOTH, [2, 2, 2], { prerequisites: ['ELCT 301'] }),
  course('COMM 401', 'Signal and System Theory', 6, 4, BOTH, [2, 2, 2], { prerequisites: ['MATH 103'] }),
  course('CPS 402', 'Communication and Presentation Skills', 2, 4, BOTH, [0, 2, 0], { seasons: ['Winter', 'Spring'] }),
  course('RPW 401', 'Research Paper Writing', 2, 4, BOTH, [0, 2, 0], { seasons: ['Winter', 'Spring'] }),
  course('DE 404', 'German 4', 4, 4, BOTH, [0, 4, 0], { type: 'huma', seasons: ['Winter', 'Spring'] }),
  // Semester 5
  course('MATH 501', 'Mathematics V (Discrete Math)', 4, 5, BOTH, [2, 2, 0]),
  course('DMET 501', 'Introduction to Media Engineering', 4, 5, BOTH, [2, 2, 0], { prerequisites: ['CSEN 202'] }),
  course('CSEN 501', 'Data Base I', 6, 5, BOTH, [2, 2, 2]),
  course('CSEN 503', 'Introduction to Communication Networks', 4, 5, BOTH, [2, 2, 0], { prerequisites: ['CSEN 301'] }),
  course('CSEN 605', 'Digital System Design', 4, 5, BOTH, [2, 2, 0]),
  course('CSEN 502', 'Theory of Computation', 6, 5, CSEN, [4, 2, 0], { prerequisites: ['CSEN 202'] }),
  course('DMET 502', 'Computer Graphics', 6, 5, BOTH, [2, 2, 2], { prerequisites: ['CSEN 202', 'CSEN 301'], plan: { CSEN: 7, DMET: 5 } }),
  // Semester 6
  course('CSEN 601', 'Computer System Architecture', 6, 6, BOTH, [2, 2, 2], { prerequisites: ['ELCT 201', 'CSIS 402'] }),
  course('CSEN 602', 'Operating Systems', 4, 6, BOTH, [2, 2, 0], { prerequisites: ['CSEN 301'] }),
  course('MNGT 601', 'Introduction to Management', 2, 6, BOTH, [2, 0, 0], { type: 'huma' }),
  course('DMET 602', 'Network and Media lab', 4, 6, BOTH, [2, 0, 2], { prerequisites: ['CSEN 503'] }),
  course('CSEN 603', 'Software Engineering', 4, 6, CSEN, [2, 0, 2]),
  course('CSEN 604', 'Data Bases II', 4, 6, CSEN, [2, 0, 2], { prerequisites: ['CSEN 501'] }),
  course('DMET 601', 'Web Technologies and Usability', 4, 6, DMET, [2, 0, 2], { prerequisites: ['CSEN 202'] }),
  course('DMET 603', 'Digital Signal Processing', 4, 6, DMET, [2, 2, 0], { prerequisites: ['COMM 401'] }),
  // Semester 7
  course('CSEN 701', 'Embedded System Architecture', 6, 7, BOTH, [3, 2, 0]),
  course('CSEN 703', 'Analysis and Design of Algorithms', 4, 7, CSEN, [2, 2, 0]),
  course('CSEN 702', 'Microprocessors', 6, 7, CSEN, [3, 2, 0], { prerequisites: ['CSEN 601'] }),
  course('CSEN 704', 'Advanced Computer Lab', 4, 7, CSEN, [0, 0, 4]),
  course('DMET 702', 'Visualization and Animation', 8, 7, DMET, [3, 2, 2], { prerequisites: ['CSEN 202', 'CSEN 301', 'DMET 502'] }),
  course('DMET 703', 'Video and Audio Technology', 4, 7, DMET, [2, 2, 0], { prerequisites: ['DMET 603'] }),
  course('DMET 704', 'Multimedia & Networking', 4, 7, DMET, [2, 2, 0], { prerequisites: ['CSEN 503'] }),
  course('DMET 706', 'Advanced Media Lab', 4, 7, DMET, [0, 0, 4]),
  // Semester 9 (semester 8 is the bachelor project)
  course('DMET 901', 'Computer Vision', 4, 9, BOTH, [2, 2, 0], { prerequisites: ['DMET 502'] }),
  course('CSEN 901', 'Artificial Intelligence', 4, 9, CSEN, [2, 2, 0], { prerequisites: ['CSEN 301'] }),
  course('CSEN 903', 'Advanced Computer Lab', 4, 9, CSEN, [0, 0, 4]),
  course('DMET 902', 'Advanced Video Processing', 4, 9, DMET, [2, 2, 0], { prerequisites: ['DMET 603', 'DMET 703'] }),
  course('DMET 904', 'Advanced Media Lab', 4, 9, DMET, [0, 0, 4]),
  // Semester 10
  course('HUMA 1001', 'Project Management', 4, 10, BOTH, [2, 2, 0], { type: 'huma', seasons: ['Spring', 'Summer'] }),
  course('SEMN 1001', 'Seminar', 2, 10, BOTH, [2, 0, 0], { type: 'huma', seasons: ['Spring', 'Summer'] }),
  course('CSEN 1001', 'Computer and Network Security', 4, 10, CSEN, [2, 2, 0]),
  course('CSEN 1002', 'Advanced Computer Lab', 4, 10, CSEN, [0, 0, 4]),
  course('CSEN 1003', 'Compiler', 4, 10, CSEN, [2, 2, 0], { prerequisites: ['CSEN 502'] }),
  course('DMET 1001', 'Image Processing', 4, 10, DMET, [2, 2, 0], { prerequisites: ['DMET 603'] }),
  course('DMET 1002', 'Advanced Media Lab', 4, 10, DMET, [0, 0, 4]),
  course('DMET 1003', 'Audio and Acoustics', 4, 10, DMET, [2, 2, 0], { prerequisites: ['DMET 603', 'COMM 401'] }),
  // Electives: Elective I and II in semester 9 (Winter) and semester 10 (Spring), five per programme.
  course('ELEC 901', 'Machine Learning', 4, 9, CSEN, [2, 2, 0], { type: 'elective' }),
  course('ELEC 902', 'Cloud Computing', 4, 9, CSEN, [2, 2, 0], { type: 'elective' }),
  course('ELEC 903', 'Distributed Systems', 4, 9, CSEN, [2, 2, 0], { type: 'elective' }),
  course('ELEC 904', 'Computer Animation', 4, 9, DMET, [2, 2, 0], { type: 'elective' }),
  course('ELEC 905', 'Game Design', 4, 9, DMET, [2, 2, 0], { type: 'elective' }),
  course('ELEC 1001', 'Natural Language Processing', 4, 10, CSEN, [2, 2, 0], { type: 'elective' }),
  course('ELEC 1002', 'Information Retrieval', 4, 10, CSEN, [2, 2, 0], { type: 'elective' }),
  course('ELEC 1003', 'Virtual Reality', 4, 10, DMET, [2, 2, 0], { type: 'elective' }),
  course('ELEC 1004', 'Human-Computer Interaction', 4, 10, DMET, [2, 2, 0], { type: 'elective' }),
  course('ELEC 1005', '3D Modelling and Rendering', 4, 10, DMET, [2, 2, 0], { type: 'elective' }),
].map((entry) => ({ ...entry, faculty: entry.code.startsWith('ELEC') ? entry.majors[0] : entry.faculty }));

// Catalogue entries from earlier ad-hoc testing that are not part of the curriculum.
export const JUNK_COURSE_CODES = ['ZQX 102', 'ZQX 103', 'ZQX 405', 'GRADPLAN 101', 'GRADPLAN 102', 'GRADPLAN 103', 'EXITPLAN 101', 'EXITPLAN 102'];

// Weekly sessions per component: credit hours / 2 sessions in total, split in proportion to
// the sheet's lecture/tutorial/lab hours. Courses with no split (languages) are all tutorials.
export function slotComposition({ creditHours, hours }) {
  const total = creditHours / 2;
  const weights = hours.some(Boolean) ? hours : [0, 1, 0];
  const sum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((weight) => (weight / sum) * total);
  const slots = exact.map(Math.floor);
  const order = exact.map((value, index) => [value - Math.floor(value), weights[index], index])
    .sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  for (let index = 0; slots.reduce((a, b) => a + b, 0) < total; index += 1) slots[order[index % 3][2]] += 1;
  return { lectureSlots: slots[0], tutorialSlots: slots[1], labSlots: slots[2] };
}

// Semester in which a programme's study plan places a course.
export const planSemester = (entry, major) => entry.plan[major] ?? null;
