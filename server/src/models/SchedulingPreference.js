import mongoose from 'mongoose';

export const PREFERENCE_TYPES = ['prefer_day', 'avoid_day', 'prefer_time_range', 'avoid_time_range', 'preferred_group', 'day_off'];
// GUC teaching days. Friday is not a teaching day, so it cannot be preferred, avoided or requested off.
export const PREFERENCE_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
export const PREFERENCE_GROUP_TYPES = ['Lecture', 'Tutorial', 'Lab'];
export const MAX_PREFERENCE_ITEMS = 20;
export const MAX_PREFERENCE_NOTE_LENGTH = 500;

// One ranked wish. Which fields are filled depends on `type`; the rest stay null.
const itemSchema = new mongoose.Schema({
  type: { type: String, enum: PREFERENCE_TYPES, required: true },
  rank: { type: Number, required: true, min: 1, max: MAX_PREFERENCE_ITEMS },
  // Day types need a day; for time ranges null means "any day".
  day: { type: String, enum: PREFERENCE_DAYS, default: null },
  startTime: { type: String, default: null },
  endTime: { type: String, default: null },
  courseOffering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering', default: null },
  groupType: { type: String, enum: PREFERENCE_GROUP_TYPES, default: null },
  groupNumber: { type: String, trim: true, default: null },
  // Snapshots resolved on the server when the preference is saved.
  courseCode: { type: String, trim: true, default: null },
  courseName: { type: String, trim: true, default: null },
}, { _id: false });

// Requirement 57: an Advising Student's scheduling wishes for one term. They are stored
// wishes only: saving them never changes schedules, offerings, capacity or workflow status,
// and a scheduling module may apply them only after every mandatory rule is satisfied.
const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
  items: {
    type: [itemSchema],
    default: [],
    validate: {
      validator: (items) => items.length <= MAX_PREFERENCE_ITEMS,
      message: `At most ${MAX_PREFERENCE_ITEMS} preferences can be saved.`,
    },
  },
  note: { type: String, trim: true, maxlength: MAX_PREFERENCE_NOTE_LENGTH, default: '' },
  // Incremented on every save; an update must name the version it was based on.
  version: { type: Number, default: 0 },
  submittedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'scheduling_preferences' });
schema.index({ student: 1, term: 1 }, { unique: true });
export default mongoose.model('SchedulingPreference', schema);
