import crypto from 'node:crypto';

function key() {
  const value = process.env.CALENDAR_ENCRYPTION_KEY;
  if (!value) throw new Error('CALENDAR_ENCRYPTION_KEY must be configured.');
  const buffer = Buffer.from(value, 'hex');
  if (buffer.length !== 32) throw new Error('CALENDAR_ENCRYPTION_KEY must be a 32-byte hexadecimal key.');
  return buffer;
}

export function encryptCalendarToken(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptCalendarToken(value) {
  const [ivHex, tagHex, encryptedHex] = value.split(':');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([decipher.update(Buffer.from(encryptedHex, 'hex')), decipher.final()]).toString('utf8');
}
