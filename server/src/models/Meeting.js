import mongoose from 'mongoose';
export const meetingSchema = new mongoose.Schema({
  day: { type: String, enum: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], required: true },
  startTime: { type: String, required: true }, endTime: { type: String, required: true },
  room: { type: String, required: true, trim: true },
}, { _id: false });
