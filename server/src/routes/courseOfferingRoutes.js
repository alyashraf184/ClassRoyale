import express from 'express';
import mongoose from 'mongoose';
const router = express.Router();
import CourseOffering from '../models/CourseOffering.js';
import Course, { COURSE_FACULTIES } from '../models/Course.js';
import Term, { TERM_SEASONS } from '../models/Term.js';
import StandardScheduleTemplate from '../models/StandardScheduleTemplate.js';
import ScheduleDraft from '../models/ScheduleDraft.js';
import SchedulingPreference from '../models/SchedulingPreference.js';
import User from '../models/User.js';
import AdvisorMembership from '../models/AdvisorMembership.js';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { validateOfferingSlots } from '../validation/courseOfferingValidation.js';
import { validateEligibleSemesters, validateOfferingGroups, validateGroupMeetingCounts } from '../validation/courseOfferingGroupValidation.js';
import { validateInstructorEmails } from '../validation/instructorValidation.js';
import { databaseError, errorResponse } from '../utils/userFacingError.js';

function hasValidEligibleMajors(majors) {
    return Array.isArray(majors)
        && majors.length > 0
        && majors.every((major) => COURSE_FACULTIES.includes(major));
}

// A course can only be offered in a season its catalogue entry lists, once per term.
async function offeringPlacementProblem(course, term, ignoreOfferingId = null) {
    if (!course.offeringSeasons?.includes(term.season)) {
        return { status: 400, error: `${course.code} is only offered in ${course.offeringSeasons.join(', ') || 'no season'}, so it can't be offered in ${term.name}.` };
    }
    const duplicate = await CourseOffering.exists({
        course: course._id, term: term._id, ...(ignoreOfferingId ? { _id: { $ne: ignoreOfferingId } } : {}),
    });
    if (duplicate) {
        return { status: 409, error: `${course.code} already has an offering in ${term.name}. Edit that offering instead.` };
    }
    return null;
}

// Helper function to calculate remaining capacity
const addRemainingCapacity = (offering) => {
    const offeringObj = offering.toObject();
    offeringObj.groups = offeringObj.groups.map(group => ({
        ...group,
        remainingCapacity: group.maxCapacity - group.assignedCount
    }));
    return offeringObj;
};

function meetingsForGroup(group) {
    return group.meetings?.length ? group.meetings : [group];
}

function meetingsOverlap(first, second) {
    return first.day === second.day
        && first.startTime < second.endTime
        && second.startTime < first.endTime;
}

function conflictFlagsForOffering(offering, otherOffering) {
    const flags = [];
    for (const group of offering.groups) {
        for (const meeting of meetingsForGroup(group)) {
            for (const otherGroup of otherOffering.groups) {
                for (const otherMeeting of meetingsForGroup(otherGroup)) {
                    if (!meetingsOverlap(meeting, otherMeeting)) continue;
                    if (meeting.room && meeting.room === otherMeeting.room) {
                        flags.push({
                            type: 'room',
                            groupNumber: group.groupNumber,
                            day: meeting.day,
                            message: `Room ${meeting.room} conflicts with group ${otherGroup.groupNumber}.`,
                        });
                    }
                    const sharedInstructor = offering.instructors
                        .map((email) => email.toLowerCase())
                        .find((email) => otherOffering.instructors
                            .some((otherEmail) => otherEmail.toLowerCase() === email));
                    if (sharedInstructor) {
                        flags.push({
                            type: 'instructor',
                            groupNumber: group.groupNumber,
                            day: meeting.day,
                            message: `Instructor ${sharedInstructor} conflicts with group ${otherGroup.groupNumber}.`,
                        });
                    }
                }
            }
        }
    }
    return flags;
}

// Every room or instructor clash an offering's meetings would have, within the offering and against
// the other offerings of its term. Messages are stable, so a save can tell new clashes from old ones.
function timetableClashes(candidate, others) {
    const clashes = [];
    const label = (group) => `${group.type} group ${group.groupNumber}`;
    const when = (meeting) => `${meeting.day} ${meeting.startTime}–${meeting.endTime}`;
    const sameRoom = (a, b) => a.room && b.room && a.room.trim().toLowerCase() === b.room.trim().toLowerCase();
    const entries = candidate.groups.flatMap((group) => meetingsForGroup(group).map((meeting) => ({ group, meeting })));
    entries.forEach((first, index) => {
        for (const second of entries.slice(index + 1)) {
            if (first.group === second.group || !meetingsOverlap(first.meeting, second.meeting) || !sameRoom(first.meeting, second.meeting)) continue;
            clashes.push({ type: 'room', groupNumber: first.group.groupNumber, day: first.meeting.day,
                message: `${label(first.group)} and ${label(second.group)} are both in ${first.meeting.room} on ${when(first.meeting)}.` });
        }
    });
    const instructors = (candidate.instructors ?? []).map((email) => email.toLowerCase());
    for (const other of others) {
        const code = other.course?.code ?? 'another course';
        const shared = instructors.find((email) => (other.instructors ?? []).some((item) => item.toLowerCase() === email));
        for (const { group, meeting } of entries) {
            for (const otherGroup of other.groups ?? []) {
                for (const otherMeeting of meetingsForGroup(otherGroup)) {
                    if (!meetingsOverlap(meeting, otherMeeting)) continue;
                    if (sameRoom(meeting, otherMeeting)) {
                        clashes.push({ type: 'room', groupNumber: group.groupNumber, day: meeting.day,
                            message: `${label(group)} is in ${meeting.room} on ${when(meeting)}, when ${code} ${label(otherGroup).toLowerCase()} uses it.` });
                    }
                    if (shared) {
                        clashes.push({ type: 'instructor', groupNumber: group.groupNumber, day: meeting.day,
                            message: `${shared} would teach ${label(group)} on ${when(meeting)} while teaching ${code} ${label(otherGroup).toLowerCase()}.` });
                    }
                }
            }
        }
    }
    return uniqueConflictFlags(clashes);
}

// The clashes a save would add. Clashes the stored offering already had stay allowed (and flagged),
// so older data can still be edited; the returned flags are what the offering keeps.
async function clashCheck(candidate, termId, { previous = null, excludeId = null } = {}) {
    const others = await CourseOffering.find({ term: termId, ...(excludeId ? { _id: { $ne: excludeId } } : {}) })
        .populate('course', 'code').lean();
    const clashes = timetableClashes(candidate, others);
    const existing = new Set(previous ? timetableClashes(previous, others).map((flag) => flag.message) : []);
    return { added: clashes.filter((flag) => !existing.has(flag.message)), kept: clashes.filter((flag) => existing.has(flag.message)) };
}

function clashResponse(res, added) {
    const list = added.slice(0, 5).map((flag) => flag.message);
    return res.status(409).json({
        error: `This timetable clashes with other classes: ${list.join(' ')}${added.length > 5 ? ` (and ${added.length - 5} more)` : ''}`,
        clashes: added,
    });
}

function uniqueConflictFlags(flags) {
    const seen = new Set();
    return flags.filter((flag) => {
        const key = `${flag.type}|${flag.groupNumber}|${flag.day}|${flag.message}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

function cloneOfferingData(offering, targetTermId) {
    return {
        course: offering.course._id ?? offering.course,
        term: targetTermId,
        lectureSlots: offering.lectureSlots,
        tutorialSlots: offering.tutorialSlots,
        labSlots: offering.labSlots,
        instructors: [...offering.instructors],
        eligibleMajors: [...offering.eligibleMajors],
        eligibleSemesters: [...offering.eligibleSemesters],
        isPublished: false,
        conflictFlags: [],
        groups: offering.groups.map((group) => ({
            type: group.type,
            groupNumber: group.groupNumber,
            day: group.day,
            startTime: group.startTime,
            endTime: group.endTime,
            room: group.room,
            maxCapacity: group.maxCapacity,
            assignedCount: 0,
            ...(group.meetings?.length ? {
                meetings: group.meetings.map((meeting) => ({
                    day: meeting.day,
                    startTime: meeting.startTime,
                    endTime: meeting.endTime,
                    room: meeting.room,
                })),
            } : {}),
        })),
    };
}

router.post('/duplicate', requireAuth, requireRole('administrator'), async (req, res) => {
    const { sourceYear, sourceSeason, targetTermId } = req.body;
    if (!Number.isInteger(sourceYear) || !TERM_SEASONS.includes(sourceSeason)
        || !mongoose.isValidObjectId(targetTermId)) {
        return res.status(400).json({ error: 'Select a valid source term and target term.' });
    }
    const session = await mongoose.startSession();
    try {
        let result;
        await session.withTransaction(async () => {
            const [sourceTerm, targetTerm] = await Promise.all([
                Term.findOne({ year: sourceYear, season: sourceSeason }).session(session),
                Term.findById(targetTermId).session(session),
            ]);
            if (!sourceTerm || !targetTerm) {
                result = { status: 400, body: { error: 'The selected source or target term does not exist.' } };
                return;
            }
            if (sourceTerm._id.equals(targetTerm._id)) {
                result = { status: 400, body: { error: 'The source and target terms must be different.' } };
                return;
            }
            if (sourceTerm.termStart >= targetTerm.termStart) {
                result = { status: 400, body: { error: 'The source term must be earlier than the target term.' } };
                return;
            }
            const [sourceOfferings, targetOfferings] = await Promise.all([
                CourseOffering.find({ term: sourceTerm._id }).populate('course', 'code offeringSeasons').session(session).lean(),
                CourseOffering.find({ term: targetTerm._id }).session(session).lean(),
            ]);
            const existingCourseIds = new Set(targetOfferings.map((offering) => String(offering.course)));
            const outOfSeason = (offering) => Boolean(offering.course?.offeringSeasons)
                && !offering.course.offeringSeasons.includes(targetTerm.season);
            const skippable = (offering) => existingCourseIds.has(String(offering.course._id ?? offering.course)) || outOfSeason(offering);
            const skipped = sourceOfferings
                .filter(skippable)
                .map((offering) => offering.course.code || String(offering.course));
            const skippedOutOfSeason = sourceOfferings.filter(outOfSeason).map((offering) => offering.course.code);
            const copied = sourceOfferings
                .filter((offering) => !skippable(offering))
                .map((offering) => cloneOfferingData(offering, targetTerm._id));
            const comparisonOfferings = [...targetOfferings, ...copied];
            for (let index = 0; index < copied.length; index += 1) {
                for (let otherIndex = 0; otherIndex < comparisonOfferings.length; otherIndex += 1) {
                    if (otherIndex === targetOfferings.length + index) continue;
                    copied[index].conflictFlags.push(...conflictFlagsForOffering(copied[index], comparisonOfferings[otherIndex]));
                }
                copied[index].conflictFlags = uniqueConflictFlags(copied[index].conflictFlags);
            }
            const created = await CourseOffering.create(copied, { session, ordered: true });
            const populatedCreated = await CourseOffering.find({ _id: { $in: created.map((offering) => offering._id) } })
                .populate('course', 'code name creditHours')
                .populate('term', 'name season year')
                .session(session);
            result = {
                status: 201,
                body: {
                    created: populatedCreated.map(addRemainingCapacity),
                    skipped,
                    skippedOutOfSeason,
                    sourceTerm: { season: sourceTerm.season, year: sourceTerm.year },
                    targetTerm: { season: targetTerm.season, year: targetTerm.year },
                },
            };
        });
        return res.status(result.status).json(result.body);
    } catch (error) {
        if (error.name === 'ValidationError') return res.status(400).json({ error: errorResponse(error, 'saving the offering').message });
        return res.status(errorResponse(error, 'working with course offerings', 500).status).json({ error: errorResponse(error, 'working with course offerings', 500).message });
    } finally {
        await session.endSession();
    }
});

// --- REQUIREMENT 22: Create a course offering ---
router.post('/', requireAuth, requireRole('administrator'), async (req, res) => {
    try {
        const { course, term, eligibleMajors, eligibleSemesters, groups } = req.body;

        if (!hasValidEligibleMajors(eligibleMajors)) {
            return res.status(400).json({ error: 'Eligible majors must include CSEN, DMET, or both.' });
        }
        
        // Validate that the course and term exist
        const courseExists = await Course.findById(course);
        const termExists = await Term.findById(term);
        if (!courseExists || !termExists) {
            return res.status(400).json({ error: 'Invalid Course or Term ID' });
        }
        const instructorCheck = await validateInstructorEmails(req.body.instructors);
        if (Object.keys(instructorCheck.fieldErrors).length) {
            return res.status(400).json({ error: instructorCheck.fieldErrors.instructors, fieldErrors: instructorCheck.fieldErrors });
        }
        const { fieldErrors } = validateOfferingSlots(req.body, courseExists.creditHours);
        if (Object.keys(fieldErrors).length) {
            return res.status(400).json({ error: 'Please correct the offering slot counts.', fieldErrors });
        }
        const groupCheck = validateOfferingGroups(groups);
        if (groupCheck.error) return res.status(400).json({ error: groupCheck.error });
        const meetingError = validateGroupMeetingCounts(groupCheck.groups, req.body);
        if (meetingError) return res.status(400).json({ error: meetingError });
        const semesterCheck = validateEligibleSemesters(eligibleSemesters);
        if (semesterCheck.error) return res.status(400).json({ error: semesterCheck.error });
        const placement = await offeringPlacementProblem(courseExists, termExists);
        if (placement) return res.status(placement.status).json({ error: placement.error });

        const { added } = await clashCheck({ instructors: instructorCheck.instructors, groups: groupCheck.groups }, term);
        if (added.length) return clashResponse(res, added);

        const newOffering = new CourseOffering({
            course, term, instructors: instructorCheck.instructors, eligibleMajors,
            eligibleSemesters: semesterCheck.semesters, groups: groupCheck.groups, conflictFlags: [],
            lectureSlots: req.body.lectureSlots,
            tutorialSlots: req.body.tutorialSlots,
            labSlots: req.body.labSlots,
        });

        await newOffering.save();
        res.status(201).json(addRemainingCapacity(newOffering));
    } catch (error) {
        if (error.name === 'ValidationError') {
            return res.status(400).json({ error: errorResponse(error, 'saving the offering').message });
        }
        res.status(errorResponse(error, 'working with course offerings', 500).status).json({ error: errorResponse(error, 'working with course offerings', 500).message });
    }
});

// --- REQUIREMENT 23: View course offerings for a term ---
// Administrators manage offerings; coordinators read them to build standard schedule templates.
router.get('/', requireAuth, requireRole('administrator', 'coordinator'), async (req, res) => {
    try {
        const { termId } = req.query;
        const filter = termId ? { term: termId } : {};
        
        const offerings = await CourseOffering.find(filter)
            .populate('course', 'code name creditHours') // Get course code, name and credits
            .populate('term', 'name season year');       // Include the academic year and term

        // Add calculated remaining capacity to the response
        const offeringsWithCapacity = offerings.map(addRemainingCapacity);
        res.status(200).json(offeringsWithCapacity);
    } catch (error) {
        res.status(errorResponse(error, 'working with course offerings', 500).status).json({ error: errorResponse(error, 'working with course offerings', 500).message });
    }
});

// --- REQUIREMENT 25: Update a course offering or its slots ---
router.put('/:id', requireAuth, requireRole('administrator'), async (req, res) => {
    try {
        const offering = await CourseOffering.findById(req.params.id);

        if (!offering) return res.status(404).json({ error: 'Offering not found' });
        const { course, term, eligibleMajors, eligibleSemesters, groups } = req.body;
        if (!mongoose.isValidObjectId(course) || !mongoose.isValidObjectId(term)) {
            return res.status(400).json({ error: 'Select a valid course and academic term.' });
        }
        if (!hasValidEligibleMajors(eligibleMajors)) {
            return res.status(400).json({ error: 'Eligible majors must include CSEN, DMET, or both.' });
        }
        const [courseExists, termExists] = await Promise.all([
            Course.findById(course),
            Term.findById(term),
        ]);
        if (!courseExists || !termExists) return res.status(400).json({ error: 'Invalid Course or Term ID' });

        const instructorCheck = await validateInstructorEmails(req.body.instructors);
        if (Object.keys(instructorCheck.fieldErrors).length) {
            return res.status(400).json({ error: instructorCheck.fieldErrors.instructors, fieldErrors: instructorCheck.fieldErrors });
        }
        const { fieldErrors } = validateOfferingSlots(req.body, courseExists.creditHours);
        if (Object.keys(fieldErrors).length) {
            return res.status(400).json({ error: 'Please correct the offering slot counts.', fieldErrors });
        }
        const groupCheck = validateOfferingGroups(groups);
        if (groupCheck.error) return res.status(400).json({ error: groupCheck.error });
        const meetingError = validateGroupMeetingCounts(groupCheck.groups, req.body);
        if (meetingError) return res.status(400).json({ error: meetingError });
        const semesterCheck = validateEligibleSemesters(eligibleSemesters);
        if (semesterCheck.error) return res.status(400).json({ error: semesterCheck.error });

        const placement = await offeringPlacementProblem(courseExists, termExists, offering._id);
        if (placement) return res.status(placement.status).json({ error: placement.error });

        const hasAssignedStudents = offering.groups.some(group => group.assignedCount > 0);
        if (hasAssignedStudents && (String(offering.course) !== String(course)
            || String(offering.term) !== String(term))) {
            return res.status(400).json({
                error: 'Course and term cannot be changed while students are assigned to offering groups.',
            });
        }

        for (const updatedGroup of groupCheck.groups) {
            const existingGroup = offering.groups.find(group => group.type === updatedGroup.type
                && group.groupNumber.toLowerCase() === updatedGroup.groupNumber.toLowerCase());
            if (existingGroup && updatedGroup.maxCapacity < existingGroup.assignedCount) {
                return res.status(400).json({
                    error: `Cannot reduce capacity of group ${updatedGroup.groupNumber} below its assigned student count (${existingGroup.assignedCount}).`,
                });
            }
            if (existingGroup) updatedGroup.assignedCount = existingGroup.assignedCount;
        }
        const retainedGroups = new Set(groupCheck.groups.map(group => `${group.type}|${group.groupNumber.toLowerCase()}`));
        const omittedAssignedGroup = offering.groups.find(group => group.assignedCount > 0
            && !retainedGroups.has(`${group.type}|${group.groupNumber.toLowerCase()}`));
        if (omittedAssignedGroup) {
            return res.status(400).json({
                error: `Cannot remove ${omittedAssignedGroup.type} group ${omittedAssignedGroup.groupNumber} while students are assigned to it.`,
            });
        }

        const sameTerm = String(offering.term) === String(term);
        const { added, kept } = await clashCheck({ instructors: instructorCheck.instructors, groups: groupCheck.groups }, term, {
            previous: sameTerm ? offering.toObject() : null, excludeId: offering._id,
        });
        if (added.length) return clashResponse(res, added);

        offering.course = course;
        offering.term = term;
        offering.conflictFlags = kept;
        offering.instructors = instructorCheck.instructors;
        offering.eligibleMajors = eligibleMajors;
        offering.eligibleSemesters = semesterCheck.semesters;
        offering.groups = groupCheck.groups;
        offering.lectureSlots = req.body.lectureSlots;
        offering.tutorialSlots = req.body.tutorialSlots;
        offering.labSlots = req.body.labSlots;
        await offering.save();
        
        res.status(200).json(addRemainingCapacity(offering));
    } catch (error) {
        if (error.name === 'ValidationError') {
            return res.status(400).json({ error: errorResponse(error, 'saving the offering').message });
        }
        res.status(errorResponse(error, 'working with course offerings', 500).status).json({ error: errorResponse(error, 'working with course offerings', 500).message });
    }
});

// The staff who can teach an offering: active Teaching Assistants and active advisors (the same rule
// validateInstructorEmails applies), for the instructor picker.
router.get('/instructors', requireAuth, requireRole('administrator'), async (_req, res) => {
    try {
        const users = await User.find({ isActive: true, role: { $in: ['teaching_assistant', 'advisor'] } })
            .select('fullName email role').sort({ fullName: 1 }).lean();
        const advisorIds = users.filter((user) => user.role === 'advisor').map((user) => user._id);
        const active = new Set((await AdvisorMembership.find({ advisor: { $in: advisorIds }, status: 'active' }).select('advisor').lean())
            .map((membership) => String(membership.advisor)));
        res.json({
            instructors: users.filter((user) => user.role === 'teaching_assistant' || active.has(String(user._id)))
                .map((user) => ({ fullName: user.fullName, email: user.email, role: user.role === 'advisor' ? 'Advisor' : 'Teaching Assistant' })),
        });
    } catch (error) {
        res.status(errorResponse(error, 'working with course offerings', 500).status).json({ error: errorResponse(error, 'working with course offerings', 500).message });
    }
});

// Requirement 27: publish or unpublish every offering of a term at once. Unpublishing skips offerings
// in use (as the single route refuses them); publishing skips drafts still flagged with clashes.
router.post('/publish-term', requireAuth, requireRole('administrator'), async (req, res) => {
    const { termId, isPublished } = req.body ?? {};
    if (!mongoose.isValidObjectId(termId) || typeof isPublished !== 'boolean') {
        return res.status(400).json({ error: 'Choose a term and whether to publish or unpublish.' });
    }
    try {
        const term = await Term.findById(termId).select('name').lean();
        if (!term) return res.status(404).json({ error: 'Term not found.' });
        const offerings = await CourseOffering.find({ term: termId, isPublished: !isPublished }).populate('course', 'code');
        const changed = [];
        const skipped = [];
        for (const offering of offerings) {
            const code = offering.course?.code ?? String(offering.course);
            if (isPublished && offering.conflictFlags?.length) {
                skipped.push({ code, reason: 'has timetable clashes to review' });
                continue;
            }
            if (!isPublished) {
                const inUse = offering.groups.some((group) => group.assignedCount > 0)
                    || await User.exists({
                        'studentProfile.processedSchedule.term': offering.term,
                        'studentProfile.processedSchedule.courses': { $elemMatch: { $or: [{ course: offering.course._id }, { courseCode: code }] } },
                    })
                    || await ScheduleDraft.exists({ term: offering.term, $or: [{ 'courses.course': offering.course._id }, { 'courses.courseCode': code }] })
                    || await StandardScheduleTemplate.exists({ term: offering.term, isPublished: true, 'courses.courseOffering': offering._id });
                if (inUse) {
                    skipped.push({ code, reason: 'is used by a schedule or published template' });
                    continue;
                }
            }
            offering.isPublished = isPublished;
            await offering.save();
            changed.push(code);
        }
        return res.json({ term: term.name, isPublished, changed, skipped });
    } catch (error) {
        return res.status(errorResponse(error, 'working with course offerings', 500).status).json({ error: errorResponse(error, 'working with course offerings', 500).message });
    }
});

router.patch('/:id/publish', requireAuth, requireRole('administrator'), async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(404).json({ error: 'Offering not found' });
    }
    if (typeof req.body.isPublished !== 'boolean') {
        return res.status(400).json({ error: 'isPublished must be a boolean.' });
    }

    const session = await mongoose.startSession();
    try {
        let offering;
        let conflict;
        await session.withTransaction(async () => {
            offering = await CourseOffering.findById(req.params.id).session(session);
            if (!offering) return;
            if (req.body.isPublished && !offering.isPublished) {
                offering.isPublished = true;
                await offering.save({ session });
                return;
            }
            if (!req.body.isPublished && offering.isPublished) {
                const course = await Course.findById(offering.course).select('code').session(session);
                if (!course) throw new Error('The offering course could not be found.');

                const assignedGroup = offering.groups.some((group) => group.assignedCount > 0);
                const processedSchedule = await User.exists({
                    role: { $in: ['normal_student', 'advising_student'] },
                    'studentProfile.processedSchedule.term': offering.term,
                    'studentProfile.processedSchedule.courses': {
                        $elemMatch: { $or: [{ course: offering.course }, { courseCode: course.code }] },
                    },
                }).session(session);
                const activeDraft = await ScheduleDraft.exists({
                    term: offering.term,
                    $or: [{ 'courses.course': offering.course }, { 'courses.courseCode': course.code }],
                }).session(session);
                const publishedTemplate = await StandardScheduleTemplate.exists({
                    term: offering.term,
                    isPublished: true,
                    'courses.courseOffering': offering._id,
                }).session(session);

                if (assignedGroup || processedSchedule || activeDraft || publishedTemplate) {
                    conflict = 'This offering cannot be unpublished while it is used by an active or processed schedule.';
                    return;
                }
                offering.isPublished = false;
                await offering.save({ session });
            }
        });
        if (!offering) return res.status(404).json({ error: 'Offering not found' });
        if (conflict) return res.status(409).json({ error: conflict });
        return res.status(200).json({
            message: `Offering ${offering.isPublished ? 'published' : 'unpublished'} successfully`,
            offering: addRemainingCapacity(offering),
        });
    } catch (error) {
        return res.status(errorResponse(error, 'working with course offerings', 500).status).json({ error: errorResponse(error, 'working with course offerings', 500).message });
    } finally {
        await session.endSession();
    }
});

// --- REQUIREMENT 26: Delete a course offering or a specific slot ---
router.delete('/:id', requireAuth, requireRole('administrator'), async (req, res) => {
    if (!mongoose.isValidObjectId(req.params.id)) {
        return res.status(404).json({ error: 'Offering not found' });
    }

    const session = await mongoose.startSession();
    try {
        let deletedOffering;
        let blocked = '';
        await session.withTransaction(async () => {
            const offering = await CourseOffering.findById(req.params.id).session(session);
            if (!offering) return;
            const course = await Course.findById(offering.course).select('code').session(session);
            if (!course) throw new Error('The offering course could not be found.');

            const assignedSeats = offering.groups.reduce((sum, group) => sum + (group.assignedCount || 0), 0);
            const courseMatch = { $or: [{ course: offering.course }, { courseCode: course.code }] };
            const [processed, drafts] = await Promise.all([
                User.countDocuments({
                    role: { $in: ['normal_student', 'advising_student'] },
                    'studentProfile.processedSchedule.term': offering.term,
                    'studentProfile.processedSchedule.courses': { $elemMatch: courseMatch },
                }).session(session),
                ScheduleDraft.countDocuments({ term: offering.term, courses: { $elemMatch: courseMatch } }).session(session),
            ]);
            if (assignedSeats || processed || drafts) {
                blocked = `${course.code} can't be deleted while students are assigned to it (${[
                    assignedSeats && `${assignedSeats} assigned seat${assignedSeats === 1 ? '' : 's'}`,
                    processed && `${processed} processed schedule${processed === 1 ? '' : 's'}`,
                    drafts && `${drafts} draft${drafts === 1 ? '' : 's'}`,
                ].filter(Boolean).join(', ')}). Move or remove those assignments first.`;
                return;
            }

            await StandardScheduleTemplate.updateMany(
                { 'courses.courseOffering': offering._id },
                { $pull: { courses: { courseOffering: offering._id } } },
                { session },
            );
            await ScheduleDraft.updateMany(
                { term: offering.term, requiredCourses: offering.course },
                { $pull: { requiredCourses: offering.course } },
                { session },
            );
            await SchedulingPreference.updateMany(
                { term: offering.term, 'items.courseOffering': offering._id },
                { $pull: { items: { courseOffering: offering._id } } },
                { session },
            );
            await CourseOffering.deleteOne({ _id: offering._id }, { session });
            deletedOffering = { _id: offering._id, courseCode: course.code };
        });
        if (blocked) return res.status(409).json({ error: blocked });
        if (!deletedOffering) return res.status(404).json({ error: 'Offering not found' });
        return res.status(200).json({ message: 'Offering deleted successfully', deleted: deletedOffering });
    } catch (error) {
        return res.status(errorResponse(error, 'working with course offerings', 500).status).json({ error: errorResponse(error, 'working with course offerings', 500).message });
    } finally {
        await session.endSession();
    }
});

export default router;
