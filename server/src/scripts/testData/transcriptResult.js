import AcademicRecord from '../../models/AcademicRecord.js';

export async function ensureTranscriptResult(identity, snapshot) {
  const now = new Date();
  const record = new AcademicRecord({ ...identity, ...snapshot, createdAt: now, updatedAt: now });
  await record.validate();
  const result = await AcademicRecord.updateOne(identity, {
    $setOnInsert: record.toObject(),
  }, { upsert: true, timestamps: false });
  return result.upsertedCount;
}
