import mongoose from 'mongoose';

const calendarEventSchema = new mongoose.Schema({
  key: { type: String, required: true },
  eventId: { type: String, required: true },
}, { _id: false });

const schema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  provider: { type: String, enum: ['google'], default: 'google' },
  providerAccountId: { type: String, required: true },
  accessToken: { type: String, required: true },
  refreshToken: { type: String, required: true },
  accessTokenExpiresAt: { type: Date, required: true },
  calendarId: { type: String, default: null },
  events: { type: [calendarEventSchema], default: [] },
  lastSyncedAt: { type: Date, default: null },
  lastError: { type: String, default: null },
}, { timestamps: true, collection: 'calendar_connections' });

export default mongoose.model('CalendarConnection', schema);
