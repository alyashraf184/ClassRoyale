import mongoose from 'mongoose';
import { oid } from './util.js';

// Every account the seed manages. Existing accounts keep their _id (and so their history) and
// are renamed in place; `was` records their previous email for the login sheet. New accounts get
// a deterministic _id. All accounts use the shared test password.
const existing = (hex) => new mongoose.Types.ObjectId(hex);

function person(key, fullName, email, role, extra = {}) {
  return { key, fullName, email, role, isActive: true, _id: extra.id ? existing(extra.id) : oid(`user:${key}`), ...extra };
}

export const STAFF = [
  person('karim', 'Dr. Karim Adel', 'karim.adel@guc.edu.eg', 'advisor', { id: '6ac6513b0611c5b4a56430f8', was: 'test.advisor@guc.edu.eg', model: true, member: true,
    notes: 'Model advisor. About 13 assigned students covering every workflow status, pending slot-change requests, drafts at every stage and graduation plans in every state.',
    reqs: '1–5, 13, 31, 43–48, 50–54, 58–64, 70–83, 95–96, 103–108, 110, 119, 121' }),
  person('ahmedHassan', 'Dr. Ahmed Hassan', 'ahmed.hassan@guc.edu.eg', 'advisor', { id: '6acaa1f3bb0be4b3e89958a9', was: 'demo.advisor.01@guc.edu.eg', member: true,
    notes: 'Owns the private graduation-plan draft for Farida Nabil (invisible to everyone else).', reqs: '104–106, 110' }),
  person('mariamElSayed', 'Dr. Mariam El-Sayed', 'mariam.elsayed@guc.edu.eg', 'advisor', { id: '6acaa1f3bb0be4b3e89958aa', was: 'demo.advisor.02@guc.edu.eg', member: true,
    notes: 'Advises mostly DMET students, including the mandatory-removal and probation scenarios.', reqs: '52, 61, 64' }),
  person('omarKhalil', 'Dr. Omar Khalil', 'omar.khalil@guc.edu.eg', 'advisor', { id: '6acaa1f3bb0be4b3e89958ab', was: 'demo.advisor.03@guc.edu.eg', member: true,
    notes: 'A second advisor for Advisor-filter tests; took over students from the removed advisor.', reqs: '14, 45, 52, 67, 111' }),
  person('salmaNaguib', 'Dr. Salma Naguib', 'salma.naguib@guc.edu.eg', 'advisor', { id: '6acaa1f3bb0be4b3e89958ac', was: 'demo.advisor.04@guc.edu.eg', member: true,
    notes: 'Advises the probation-warning student and the unattended-courses student.', reqs: '52, 118' }),
  person('ziadMaged', 'Ziad Maged', 'ziad.maged@guc.edu.eg', 'advisor', { id: '6ad3444e8e80271d101f0440', was: 'ziad.maged@guc.edu.eg', member: true,
    notes: 'Active advisor with two students.', reqs: '50–53' }),
  person('heshamWahba', 'Dr. Hesham Wahba', 'hesham.wahba@guc.edu.eg', 'advisor', { id: '6af638086d0ee773ff95ffc1', was: 'req55.advisor@guc.edu.eg', removed: true,
    notes: 'Removed from the advising system; membership history and earlier assignments are kept. Can be re-added.', reqs: '11–13' }),
  person('raniaLotfy', 'Dr. Rania Lotfy', 'rania.lotfy@guc.edu.eg', 'advisor', {
    notes: 'Advisor account that is not yet in the advising system, so a coordinator can add her.', reqs: '11, 13' }),
  person('nadia', 'Dr. Nadia Sherif', 'nadia.sherif@guc.edu.eg', 'coordinator', { id: '6ac6513b0611c5b4a56430f9', was: 'test.coordinator@guc.edu.eg', model: true,
    notes: 'Model coordinator. Pending removal requests, exit exams, a submitted graduation plan, extra-hours requests awaiting a decision, slot changes, the pending-work dashboard, advisors and templates.',
    reqs: '1–9, 11–14, 28–31, 43–48, 54–56, 58–63, 65–82, 84–87, 95, 98–102, 109–113, 120–127' }),
  person('tamerEzzat', 'Tamer Ezzat', 'tamer.ezzat@guc.edu.eg', 'coordinator', { id: '6af638086d0ee773ff95ffc4', was: 'req55.coordinator@guc.edu.eg', isActive: false,
    notes: 'Inactive account: login is refused; an administrator can re-activate it.', reqs: '1, 10' }),
  person('mona', 'Mona Fawzy', 'mona.fawzy@guc.edu.eg', 'administrator', { id: '6ac6513b0611c5b4a56430fa', was: 'test.administrator@guc.edu.eg', model: true,
    notes: 'Model administrator. Terms, catalogue and import, Winter 2026 offerings (two unpublished) and past-term sources for duplication, the student directory, account activation, financial records and activity history.',
    reqs: '1–10, 16–27, 31, 59, 98–102, 123–128' }),
  person('youssefMansour', 'Youssef Mansour', 'youssef.mansour@guc.edu.eg', 'administrator', { id: '6acaa1f3bb0be4b3e89958ad', was: 'demo.admin.01@guc.edu.eg', notes: 'Spare administrator.', reqs: '16–27' }),
  person('nourAbdelrahman', 'Nour Abdelrahman', 'nour.abdelrahman@guc.edu.eg', 'administrator', { id: '6acaa1f3bb0be4b3e89958ae', was: 'demo.admin.02@guc.edu.eg', notes: 'Spare administrator.', reqs: '16–27' }),
  // Teaching assistants teach the offerings (requirement 22) and can be added as advisors (11).
  ...[
    ['dinaHassan', 'Dina Hassan', '6acb58f9bb0be4b3e89993e3', 'demo.ta.01@guc.edu.eg'],
    ['kareemNabil', 'Kareem Nabil', '6acb58f9bb0be4b3e89993e4', 'demo.ta.02@guc.edu.eg'],
    ['mariamFawzy', 'Mariam Fawzy', '6acb58fabb0be4b3e89993e5', 'demo.ta.03@guc.edu.eg'],
    ['tarekSamir', 'Tarek Samir', '6acb58fabb0be4b3e89993e6', 'demo.ta.04@guc.edu.eg'],
    ['hebaMounir', 'Heba Mounir', '6acbddebbb0be4b3e899dc8a', 'demo.weekly.ta.01@guc.edu.eg'],
    ['samehGalal', 'Sameh Galal', '6acbddebbb0be4b3e899dc8b', 'demo.weekly.ta.02@guc.edu.eg'],
    ['nohaEzz', 'Noha Ezz', '6acbddebbb0be4b3e899dc8c', 'demo.weekly.ta.03@guc.edu.eg'],
    ['waelShawky', 'Wael Shawky', '6acbddebbb0be4b3e899dc8d', 'demo.weekly.ta.04@guc.edu.eg'],
    ['reemAdly', 'Reem Adly', '6acbddebbb0be4b3e899dc8e', 'demo.weekly.ta.05@guc.edu.eg'],
    ['bassemFouad', 'Bassem Fouad', '6acbddebbb0be4b3e899dc8f', 'demo.weekly.ta.06@guc.edu.eg'],
    ['shadyRaafat', 'Shady Raafat', '6acbddebbb0be4b3e899dc90', 'demo.weekly.ta.07@guc.edu.eg'],
    ['injyMorsy', 'Injy Morsy', '6acbddebbb0be4b3e899dc91', 'demo.weekly.ta.08@guc.edu.eg'],
    ['hossamBadr', 'Hossam Badr', '6acbddebbb0be4b3e899dc92', 'demo.weekly.ta.09@guc.edu.eg'],
    ['amiraSobhy', 'Amira Sobhy'], ['khaledEzzat', 'Khaled Ezzat'], ['yasmineFouad', 'Yasmine Fouad'],
    ['mostafaHegazy', 'Mostafa Hegazy'], ['daliaKamal', 'Dalia Kamal'], ['ehabSami', 'Ehab Sami'],
    ['nermineAdel', 'Nermine Adel'], ['ramyLabib', 'Ramy Labib'],
  ].map(([key, fullName, id, was]) => person(key, fullName, `${fullName.toLowerCase().replace(/\s+/g, '.')}@guc.edu.eg`, 'teaching_assistant', {
    id, was, notes: 'Teaching assistant; instructor of Winter 2026 offerings.', reqs: '11, 22' })),
];

const student = (key, fullName, email, role, major, semester, scenario, extra = {}) => person(key, fullName, email, role, { major, semester, scenario, ...extra });

// Normal students. `group` is the standard schedule study group (1-3) in Winter 2026.
export const NORMAL_STUDENTS = [
  student('ahmedMostafa', 'Ahmed Mostafa', 'ahmed.mostafa@student.guc.edu.eg', 'normal_student', 'CSEN', 5, 'normal', { id: '6ac6513a0611c5b4a56430f6', was: 'normal.student@student.guc.edu.eg', group: '1', model: true,
    notes: 'Model normal student. CSEN 5 group 1 with a processed schedule; two open swap requests from other groups name group 1; own withdrawn swap request; can submit a new swap until 5 Dec.',
    reqs: '1–5, 31–39, 49, 116, 117' }),
  student('samer', 'Samer Nesim Eryan', 'samer.nesim.eryan@student.guc.edu.eg', 'normal_student', 'CSEN', 5, 'normal', { id: '6af1dec1732be572ee85dd79', was: 'samer.nesim.eryan@student.guc.edu.eg', group: '2',
    notes: 'Latest swap request withdrawn.', reqs: '38, 39' }),
  student('amrFathy', 'Amr Fathy', 'amr.fathy@student.guc.edu.eg', 'normal_student', 'CSEN', 5, 'normal', { id: '6acaa1f4bb0be4b3e89958b5', was: 'demo.normal.03@student.guc.edu.eg', group: '3',
    notes: 'Open swap request group 3 → group 1 (visible to Ahmed Mostafa).', reqs: '35–37' }),
  student('youssefRamadan', 'Youssef Ramadan', 'youssef.ramadan@student.guc.edu.eg', 'normal_student', 'CSEN', 5, 'normal', { group: '2',
    notes: 'Open swap request group 2 → group 1 (visible to Ahmed Mostafa).', reqs: '35–37' }),
  student('karimMahmoud', 'Karim Mahmoud', 'karim.mahmoud@student.guc.edu.eg', 'normal_student', 'CSEN', 3, 'normal', { id: '6acaa1f3bb0be4b3e89958b3', was: 'demo.normal.01@student.guc.edu.eg', group: '1',
    notes: 'Open swap request group 1 → groups 2 or 3.', reqs: '35–37' }),
  student('ziadAshraf', 'Ziad Ashraf', 'ziad.ashraf@student.guc.edu.eg', 'normal_student', 'CSEN', 3, 'normal', { id: '6acaa1f4bb0be4b3e89958b8', was: 'demo.normal.06@student.guc.edu.eg', group: '2',
    notes: 'Can complete Karim Mahmoud\'s swap.', reqs: '36, 37' }),
  student('mennaGamal', 'Menna Gamal', 'menna.gamal@student.guc.edu.eg', 'normal_student', 'CSEN', 3, 'normal', { group: '3',
    notes: 'Can complete Karim Mahmoud\'s swap.', reqs: '36, 37' }),
  student('ibrahimSaad', 'Ibrahim Saad', 'ibrahim.saad@student.guc.edu.eg', 'normal_student', 'CSEN', 3, 'normal', { group: '1',
    notes: 'Second member of CSEN 3 group 1.', reqs: '31–34' }),
  student('lailaIbrahim', 'Laila Ibrahim', 'laila.ibrahim@student.guc.edu.eg', 'normal_student', 'CSEN', 1, 'normal', { id: '6acaa1f3bb0be4b3e89958b4', was: 'demo.normal.02@student.guc.edu.eg', group: '2',
    notes: 'Open swap request group 2 → group 1.', reqs: '35–38' }),
  student('mariamHelmy', 'Mariam Helmy', 'mariam.helmy@student.guc.edu.eg', 'normal_student', 'CSEN', 1, 'normal', { group: '1',
    notes: 'Can complete Laila Ibrahim\'s swap.', reqs: '36, 37' }),
  student('hamzaSelim', 'Hamza Selim', 'hamza.selim@student.guc.edu.eg', 'normal_student', 'CSEN', 1, 'normal', { group: '3',
    notes: 'First-semester student with no academic history yet.', reqs: '31–33' }),
  student('farahSamir', 'Farah Samir', 'farah.samir@student.guc.edu.eg', 'normal_student', 'CSEN', 7, 'normal', { id: '6acaa1f4bb0be4b3e89958b6', was: 'demo.normal.04@student.guc.edu.eg', group: '1',
    notes: 'Only CSEN 7 group, so there are no swap destinations (empty state). Her swap request from Winter 2025 expired.', reqs: '34, 38' }),
  student('hanaMostafa', 'Hana Mostafa', 'hana.mostafa@student.guc.edu.eg', 'normal_student', 'DMET', 5, 'normal', { id: '6acaa1f4bb0be4b3e89958b7', was: 'demo.normal.05@student.guc.edu.eg', group: '2',
    notes: 'Completed a swap with Mai Adel (moved from group 1 to group 2).', reqs: '37, 38' }),
  student('maiAdel', 'Mai Adel', 'mai.adel@student.guc.edu.eg', 'normal_student', 'DMET', 5, 'normal', { group: '1',
    notes: 'Completed Hana Mostafa\'s swap request (moved from group 2 to group 1).', reqs: '37' }),
  student('sherifAyman', 'Sherif Ayman', 'sherif.ayman@student.guc.edu.eg', 'normal_student', 'DMET', 5, 'normal', { group: '1',
    notes: 'DMET 5 timetable, distinct from CSEN 5.', reqs: '31–34' }),
  student('nourhanAli', 'Nourhan Ali', 'nourhan.ali@student.guc.edu.eg', 'normal_student', 'DMET', 1, 'normal', { group: '1',
    notes: 'DMET 1 timetable, distinct from CSEN 1.', reqs: '31–34' }),
  student('omarFekry', 'Omar Fekry', 'omar.fekry@student.guc.edu.eg', 'normal_student', 'DMET', 1, 'normal', { group: '2',
    notes: 'DMET 1 group 2.', reqs: '31–34' }),
  student('rawanTamer', 'Rawan Tamer', 'rawan.tamer@student.guc.edu.eg', 'normal_student', 'DMET', 3, 'normal', { group: '1',
    notes: 'Open swap request group 1 → group 2.', reqs: '35–37' }),
  student('hazemNour', 'Hazem Nour', 'hazem.nour@student.guc.edu.eg', 'normal_student', 'DMET', 3, 'normal', { group: '1',
    notes: 'DMET 3 group 1.', reqs: '31–34' }),
  student('daliaOsama', 'Dalia Osama', 'dalia.osama@student.guc.edu.eg', 'normal_student', 'DMET', 3, 'normal', { group: '2',
    notes: 'Can complete Rawan Tamer\'s swap.', reqs: '36, 37' }),
  student('tasneemYehia', 'Tasneem Yehia', 'tasneem.yehia@student.guc.edu.eg', 'normal_student', 'DMET', 7, 'normal', { group: null,
    notes: 'DMET 7 has only an unpublished template, so no schedule yet (empty state).', reqs: '28–31' }),
  student('mahmoudEhab', 'Mahmoud Ehab', 'mahmoud.ehab@student.guc.edu.eg', 'normal_student', 'CSEN', 3, 'normal', { group: null,
    notes: 'No study group yet: a coordinator assigns one, which creates the processed schedule.', reqs: '30' }),
  student('kenzyRamy', 'Kenzy Ramy', 'kenzy.ramy@student.guc.edu.eg', 'normal_student', 'DMET', 3, 'normal', { id: '6ac6513b0611c5b4a56430fb', was: 'inactive.student@student.guc.edu.eg', group: null, isActive: false,
    notes: 'Inactive account: login refused; appears under the inactive account filter.', reqs: '1, 8, 10' }),
];

// Advising students. `scenario` selects history, schedule and request fixtures in scenarios.js.
export const ADVISING_STUDENTS = [
  student('mohamedSaleh', 'Mohamed Saleh', 'mohamed.saleh@student.guc.edu.eg', 'advising_student', 'CSEN', 9, 'model', { id: '6ac6513b0611c5b4a56430f7', was: 'advising.student@student.guc.edu.eg', advisor: 'karim', model: true,
    notes: 'Model advising student. Ready-for-review draft; slot-change history (approved, rejected); full past history with a failed course, 1st and 2nd makeups, an unattended course and a Summer retake; preferences; a wallet refund credit; an accepted graduation plan and an approved exit exam (CSEN 702). Bachelor-project eligible.',
    reqs: '1–5, 15, 31–33, 40–42, 54–57, 59, 61, 89, 114, 115, 117' }),
  student('youssefSamer', 'Youssef Samer', 'youssef.osmanosman@student.guc.edu.eg', 'advising_student', 'CSEN', 5, 'probation2', { id: '6acfb91924cdc91551ec8c9c', was: 'youssef.osmanosman@student.guc.edu.eg', advisor: 'salmaNaguib',
    notes: 'Probation in Spring and Summer 2026 → probation warning email on server start. Allowance 23 hours, no extra hours. Not Started, preferences submitted.', reqs: '57–59, 62, 118' }),
  student('habibaMostafa', 'Habiba Mostafa', 'habiba.mostafa@student.guc.edu.eg', 'advising_student', 'DMET', 3, 'probation1', { id: '6af1ed65c169fd001ea473fd', was: 'probation.test.caa9c6@student.guc.edu.eg', advisor: 'ziadMaged',
    notes: 'Good standing until Summer 2026, when two courses first taken that summer were failed: on probation for one term only, so no warning email. Allowance 26 hours.', reqs: '59, 118' }),
  student('omarHossam', 'Omar Hossam', 'omar.hossam@student.guc.edu.eg', 'advising_student', 'CSEN', 3, 'rfrRejected', { id: '6acaa1f4bb0be4b3e89958b9', was: 'demo.advising.01@student.guc.edu.eg', advisor: 'karim',
    notes: 'Ready for Student Review; one rejected slot-change request. Did not attend DE 202 (passed it the following Summer). Allowance 34 hours.', reqs: '31, 40–42' }),
  student('mariamTarek', 'Mariam Tarek', 'mariam.tarek@student.guc.edu.eg', 'advising_student', 'DMET', 5, 'changePending', { id: '6acaa1f4bb0be4b3e89958ba', was: 'demo.advising.02@student.guc.edu.eg', advisor: 'karim',
    notes: 'Change Request Pending: one pending, one approved and one withdrawn slot-change request. Failed three semester 2 courses in one term and passed all of them the following Summer.', reqs: '40–48, 81, 119' }),
  student('youssefAdel', 'Youssef Adel', 'youssef.adel@student.guc.edu.eg', 'advising_student', 'CSEN', 7, 'pendingApproval', { id: '6acaa1f4bb0be4b3e89958bb', was: 'demo.advising.03@student.guc.edu.eg', advisor: 'karim',
    notes: 'Ready for Student Review. Semester 7, so no extra hours are possible (at most 3 outside semesters 9–10, and every short course is passed). Transfer student: semesters 1–2 credited from another university. Allowance 28 hours.', reqs: '6, 59, 83' }),
  student('nourMohamed', 'Nour Mohamed', 'nour.mohamed@student.guc.edu.eg', 'advising_student', 'DMET', 7, 'awaitingPayment', { id: '6acaa1f4bb0be4b3e89958bc', was: 'demo.advising.04@student.guc.edu.eg', advisor: 'mariamElSayed',
    notes: 'Ready for Student Review. Wallet EGP 5,000. Semester 7, so no extra hours are possible.', reqs: '83, 94' }),
  student('salmaEmad', 'Salma Emad', 'salma.emad@student.guc.edu.eg', 'advising_student', 'CSEN', 9, 'deferred', { id: '6acaa1f4bb0be4b3e89958bd', was: 'demo.advising.05@student.guc.edu.eg', advisor: 'omarKhalil',
    notes: 'Deferred to Next Installment: extra-hours charge added to the next installment; wallet EGP 300 (too little to pay by wallet). Allowance 24 hours.', reqs: '92, 94, 97–102, 122' }),
  student('aliShebl', 'Ali Shebl', 'ali.shebl@student.guc.edu.eg', 'advising_student', 'CSEN', 7, 'processed', { id: '6acbd937cef406c1704e021b', was: 'ali.shebl@student.guc.edu.eg', advisor: 'karim',
    notes: 'Processed schedule (processed, reopened, processed again) with registered courses shown as current. Transfer student: semesters 1–2 credited.', reqs: '31–33, 49, 81, 82, 116, 123–126' }),
  student('mohamedAnwar', 'Mohamed Anwar', 'mohamed.anwar@student.guc.edu.eg', 'advising_student', 'DMET', 5, 'reopened', { id: '6acbd937cef406c1704e022a', was: 'demo.req31.stale.review@student.guc.edu.eg', advisor: 'karim',
    notes: 'Processed then reopened with a reason, so the schedule is back in Draft and hidden from the student. Failed three semester 4 courses in one term and passed them the following Summer.', reqs: '6, 82, 123–126' }),
  student('ayaKhaled', 'Aya Khaled', 'aya.khaled@student.guc.edu.eg', 'advising_student', 'CSEN', 5, 'rfrCoordinator', { id: '6acbd936cef406c1704e01f2', was: 'demo.req31.ready.coordinator@student.guc.edu.eg', advisor: 'karim',
    notes: 'Ready for Student Review, marked by the coordinator. One rejected extra-hours request. Transfer student: semesters 1–2 credited.', reqs: '31, 80, 87' }),
  student('seifHamdy', 'Seif Hamdy', 'seif.hamdy@student.guc.edu.eg', 'advising_student', 'DMET', 3, 'rfrAdvisor', { id: '6acbd936cef406c1704e01fa', was: 'demo.req31.ready.advisor@student.guc.edu.eg', advisor: 'ahmedHassan',
    notes: 'Ready for Student Review, marked by his advisor.', reqs: '31, 80' }),
  student('malakAshraf', 'Malak Ashraf', 'malak.ashraf@student.guc.edu.eg', 'advising_student', 'CSEN', 3, 'incompleteLab', { id: '6acbd936cef406c1704e0202', was: 'demo.req31.incomplete@student.guc.edu.eg', advisor: 'karim',
    notes: 'Draft missing a lab slot: a blocking issue, hidden from the student. Transfer student: semester 1 credited.', reqs: '74–79' }),
  student('hassanRagab', 'Hassan Ragab', 'hassan.ragab@student.guc.edu.eg', 'advising_student', 'DMET', 5, 'completeUnmarked', { id: '6acbd937cef406c1704e020a', was: 'demo.req31.unmarked@student.guc.edu.eg', advisor: 'ahmedHassan',
    notes: 'Complete and valid draft that is not yet marked Ready for Student Review. Did not attend EDPT 201 (passed it the following Summer).', reqs: '79, 80' }),
  student('omarNahas', 'Omar Nahas', 'omar.nahas@student.guc.edu.eg', 'advising_student', 'CSEN', 5, 'clash', { id: '6acbd937cef406c1704e0212', was: 'demo.req31.blocked@student.guc.edu.eg', advisor: 'karim',
    notes: 'Draft with a timetable clash (blocking validation issue). One withdrawn extra-hours request.', reqs: '77, 79, 96' }),
  student('blob', 'Blob', 'blob.student@student.guc.edu.eg', 'advising_student', 'DMET', 7, 'readyToProcess', { id: '6ac65f3dfd662ac488fb5479', was: 'blob.student@student.guc.edu.eg', advisor: 'karim',
    notes: 'Ready for Student Review; schedule can be processed. Semester 7, so no extra hours are possible. Failed three semester 3 courses in one term (passed in Summer) and MATH 501.', reqs: '81, 83' }),
  student('kareemLotfy', 'Kareem Lotfy', 'kareem.lotfy@student.guc.edu.eg', 'advising_student', 'DMET', 3, 'eligibleCourses', { id: '6af641495a60877d6e7956cf', was: 'eligible.courses.student@student.guc.edu.eg', advisor: 'omarKhalil',
    notes: 'Not Started. Entered with an undeclared major (DMET declared later). Failed CSEN 202, so CSEN 301 is excluded from eligible courses (unmet prerequisite). Preferences submitted.', reqs: '57, 58, 62, 70, 71' }),
  student('nadaSamy', 'Nada Samy', 'nada.samy@student.guc.edu.eg', 'advising_student', 'CSEN', 5, 'transcriptMakeups', { id: '6af638096d0ee773ff95ffc7', was: 'req55.student@student.guc.edu.eg', advisor: 'omarKhalil', formerAdvisor: 'heshamWahba',
    notes: 'Transcripts with first and second makeups in two academic years; did not attend SM 101 (passed it the following Summer). Reassigned from the removed advisor.', reqs: '14, 55, 56' }),
  student('adhamWael', 'Adham Wael', 'adham.wael@student.guc.edu.eg', 'advising_student', 'DMET', 1, 'noRecords', { id: '6af638096d0ee773ff95ffca', was: 'req55.empty@student.guc.edu.eg', advisor: 'ziadMaged', formerAdvisor: 'heshamWahba',
    notes: 'Transfer student starting fresh in semester 1: nothing credited and no academic records (empty history and transcript), no allowance tier.', reqs: '54, 55, 59' }),
  student('ranaMagdy', 'Rana Magdy', 'rana.magdy@student.guc.edu.eg', 'advising_student', 'DMET', 9, 'planSubmitted', { id: '6af6f8ba4560aa43a74a5059', was: 'gradplan.demo@student.guc.edu.eg', advisor: 'karim',
    notes: 'Graduation plan submitted and awaiting the coordinator. Transfer student: semesters 1–4 credited, so transcripts start in 2024-2025.', reqs: '107, 110–113, 120' }),
  student('tarekSobhy', 'Tarek Sobhy', 'tarek.sobhy@student.guc.edu.eg', 'advising_student', 'CSEN', 9, 'planRejectedExitPending', { id: '6af6fc64b55758bb05bb0c2f', was: 'examexit.gradplan.demo@student.guc.edu.eg', advisor: 'karim',
    notes: 'One remaining failed course (CSEN 704) with an exit-exam request pending; graduation plan rejected and returned as a draft. Did not attend COMM 401 (passed it the following Summer).', reqs: '104, 108, 109, 113, 120' }),
  student('faridaNabil', 'Farida Nabil', 'farida.nabil@student.guc.edu.eg', 'advising_student', 'DMET', 9, 'planDraftExitRejected', { id: '6af6ee4c212cd3010e7a06a1', was: 'exitexam.demo@student.guc.edu.eg', advisor: 'ahmedHassan',
    notes: 'Exit exam for DMET 703 rejected (it fits Winter); private graduation-plan draft by Dr. Ahmed Hassan. Failed three semester 6 courses in one term and passed them the following Summer.', reqs: '104–106, 109, 115' }),
  student('ahmedZaki', 'Ahmed Zaki', 'ahmed.zaki@student.guc.edu.eg', 'advising_student', 'CSEN', 9, 'bachelorEligible', { advisor: 'karim',
    notes: 'Bachelor-project eligible with two failed semester 1–6 courses (English and RPW passed). Transfer student: semester 1 credited. Not Started.', reqs: '59, 60, 61, 63' }),
  student('linaHesham', 'Lina Hesham', 'lina.hesham@student.guc.edu.eg', 'advising_student', 'DMET', 7, 'bachelorIneligible', { advisor: 'mariamElSayed',
    notes: 'Not bachelor-project eligible: RPW 401 never taken and three failed semester 1–6 courses.', reqs: '59' }),
  student('mostafaKamal', 'Mostafa Kamal', 'mostafa.kamal@student.guc.edu.eg', 'advising_student', 'DMET', 5, 'failedSeason', { advisor: 'mariamElSayed',
    notes: 'Failed three courses in Winter 2025. Removal requests: pending (first makeup), rejected and approved. Draft with mandatory courses selected.', reqs: '61, 63–69, 120' }),
  student('janaWalid', 'Jana Walid', 'jana.walid@student.guc.edu.eg', 'advising_student', 'CSEN', 3, 'unattended', { advisor: 'salmaNaguib',
    notes: 'Unattended courses; removal request pending (restricted course pair). Preferences submitted.', reqs: '57, 61, 64–68' }),
  student('ziadHany', 'Ziad Hany', 'ziad.hany@student.guc.edu.eg', 'advising_student', 'DMET', 3, 'undeclared', { advisor: 'mariamElSayed',
    notes: 'Advising reason: undeclared major (DMET declared this term).', reqs: '52, 59' }),
  student('marwanSherif', 'Marwan Sherif', 'marwan.sherif@student.guc.edu.eg', 'advising_student', 'CSEN', 5, 'noAdvisor', { advisor: null,
    notes: 'No advisor assigned yet. Transfer student: semesters 1–2 credited.', reqs: '14, 15, 52' }),
  student('salmaHatem', 'Salma Hatem', 'salma.hatem@student.guc.edu.eg', 'advising_student', 'DMET', 5, 'inactive', { advisor: 'omarKhalil', isActive: false,
    notes: 'Inactive account (history kept, login refused). Transfer student: semesters 1–2 credited.', reqs: '8, 10' }),
];

export const ALL_PEOPLE = [...STAFF, ...NORMAL_STUDENTS, ...ADVISING_STUDENTS];
export const personByKey = new Map(ALL_PEOPLE.map((entry) => [entry.key, entry]));

// GUC student IDs encode the intake: 58- for 2022, 61- for 2023, ... 70- for 2026
// (Winter 2026 students in semester s started in Winter 2026 - (s-1)/2 years). A transfer
// student whose first `creditedSemesters` were credited joined that much later.
export function studentIdFor(entry, index, creditedSemesters = 0) {
  const intakeYear = 2026 - Math.floor((entry.semester - 1 - creditedSemesters) / 2);
  const prefix = String(58 + (intakeYear - 2022) * 3).padStart(2, '0');
  return `${prefix}-${String(10000 + ((index * 7919 + 1237) % 89999))}`;
}
