import express from 'express';
const router = express.Router();
import CourseOffering from '../models/CourseOffering.js';
import Course, { COURSE_FACULTIES } from '../models/Course.js';
import Term from '../models/Term.js';
import { validateOfferingSlots } from '../validation/courseOfferingValidation.js';
import { validateInstructorEmails } from '../validation/instructorValidation.js';

function hasValidEligibleMajors(majors) {
    return Array.isArray(majors)
        && majors.length > 0
        && majors.every((major) => COURSE_FACULTIES.includes(major));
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

// --- REQUIREMENT 22: Create a course offering ---
router.post('/', async (req, res) => {
    try {
        const { course, term, eligibleMajors, eligibleSemesters, groups } = req.body;

        if (!hasValidEligibleMajors(eligibleMajors)) {
            return res.status(400).json({ error: 'Eligible majors must include MET, DMET, or both.' });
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

        const newOffering = new CourseOffering({
            course, term, instructors: instructorCheck.instructors, eligibleMajors, eligibleSemesters, groups,
            lectureSlots: req.body.lectureSlots,
            tutorialSlots: req.body.tutorialSlots,
            labSlots: req.body.labSlots,
        });

        await newOffering.save();
        res.status(201).json(newOffering);
    } catch (error) {
        if (error.name === 'ValidationError') {
            return res.status(400).json({ error: error.message });
        }
        res.status(500).json({ error: error.message });
    }
});

// --- REQUIREMENT 23: View course offerings for a term ---
router.get('/', async (req, res) => {
    try {
        const { termId } = req.query;
        const filter = termId ? { term: termId } : {};
        
        const offerings = await CourseOffering.find(filter)
            .populate('course', 'code name creditHours') // Get course code, name and credits
            .populate('term', 'name');       // Get term name

        // Add calculated remaining capacity to the response
        const offeringsWithCapacity = offerings.map(addRemainingCapacity);
        res.status(200).json(offeringsWithCapacity);
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// --- REQUIREMENT 25: Update a course offering or its slots ---
router.put('/:id', async (req, res) => {
    try {
        const { groups, ...otherUpdates } = req.body;
        const offering = await CourseOffering.findById(req.params.id);

        if (!offering) return res.status(404).json({ error: 'Offering not found' });
        if (otherUpdates.eligibleMajors !== undefined && !hasValidEligibleMajors(otherUpdates.eligibleMajors)) {
            return res.status(400).json({ error: 'Eligible majors must include MET, DMET, or both.' });
        }
        if (otherUpdates.instructors !== undefined) {
            const instructorCheck = await validateInstructorEmails(otherUpdates.instructors);
            if (Object.keys(instructorCheck.fieldErrors).length) {
                return res.status(400).json({ error: instructorCheck.fieldErrors.instructors, fieldErrors: instructorCheck.fieldErrors });
            }
            otherUpdates.instructors = instructorCheck.instructors;
        }

        // Handle group updates specifically to check capacity rules
        if (groups) {
            for (let updatedGroup of groups) {
                const existingGroup = offering.groups.find(g => g.groupNumber === updatedGroup.groupNumber);
                
                // Requirement 25 Rule: Cannot reduce capacity below assigned count
                if (existingGroup && updatedGroup.maxCapacity < existingGroup.assignedCount) {
                    return res.status(400).json({ 
                        error: `Cannot reduce capacity of group ${updatedGroup.groupNumber} below its assigned student count (${existingGroup.assignedCount}).` 
                    });
                }
            }
            offering.groups = groups;
        }

        // Apply other updates (instructors, majors, etc.)
        Object.assign(offering, otherUpdates);
        await offering.save();
        
        res.status(200).json(offering);
    } catch (error) {
        if (error.name === 'ValidationError') {
            return res.status(400).json({ error: error.message });
        }
        res.status(500).json({ error: error.message });
    }
});

// --- REQUIREMENT 26: Delete a course offering or a specific slot ---
router.delete('/:id', async (req, res) => {
    try {
        const offering = await CourseOffering.findById(req.params.id);
        if (!offering) return res.status(404).json({ error: 'Offering not found' });

        // Requirement 26 Rule: Cannot delete if students are assigned
        const hasAssignedStudents = offering.groups.some(g => g.assignedCount > 0);
        if (hasAssignedStudents) {
            return res.status(400).json({ error: 'Cannot delete offering. Students are assigned to its slots.' });
        }

        await CourseOffering.findByIdAndDelete(req.params.id);
        res.status(200).json({ message: 'Offering deleted successfully' });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

// --- REQUIREMENT 27: Publish or Unpublish course offerings ---
router.patch('/:id/publish', async (req, res) => {
    try {
        const { isPublished } = req.body;
        const offering = await CourseOffering.findById(req.params.id);
        
        if (!offering) return res.status(404).json({ error: 'Offering not found' });

        // Requirement 27 Rule: Unpublishing is blocked if it would invalidate an active schedule.
        // (For now, we will just apply the toggle. If you add a "Schedule" model later, you'd check it here).
        
        offering.isPublished = isPublished;
        await offering.save();

        res.status(200).json({ message: `Offering ${isPublished ? 'published' : 'unpublished'} successfully`, offering });
    } catch (error) {
        res.status(500).json({ error: error.message });
    }
});

export default router;