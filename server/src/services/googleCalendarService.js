import CalendarConnection from '../models/CalendarConnection.js';
import User from '../models/User.js';
import CourseOffering from '../models/CourseOffering.js';
import { decryptCalendarToken, encryptCalendarToken } from './calendarCrypto.js';
import { allCourseMeetings } from './scheduleMeetings.js';

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const CALENDAR_API = 'https://www.googleapis.com/calendar/v3';
const scope = [
  'https://www.googleapis.com/auth/calendar',
  'openid',
  'email',
  'profile',
].join(' ');

function config() {
  const { GOOGLE_CALENDAR_CLIENT_ID: clientId, GOOGLE_CALENDAR_CLIENT_SECRET: clientSecret, GOOGLE_CALENDAR_REDIRECT_URI: redirectUri } = process.env;
  if (!clientId || !clientSecret || !redirectUri) throw new Error('Google Calendar OAuth configuration is incomplete.');
  return { clientId, clientSecret, redirectUri };
}

async function googleRequest(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { Accept: 'application/json', ...(options.headers ?? {}) } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const detail = body.error?.message ?? body.error_description ?? body.error ?? 'Unknown Google error';
    throw new Error(`Google request failed (${response.status} ${new URL(url).pathname}): ${detail}`);
  }
  return body;
}

export function googleAuthorizationUrl(state) {
  const { clientId, redirectUri } = config();
  const params = new URLSearchParams({
    client_id: clientId, redirect_uri: redirectUri, response_type: 'code',
    access_type: 'offline', prompt: 'consent', scope, state,
  });
  return `${GOOGLE_AUTH_URL}?${params}`;
}

async function exchangeCode(code) {
  const { clientId, clientSecret, redirectUri } = config();
  return googleRequest(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: 'authorization_code' }),
  });
}

async function accessToken(connection) {
  if (connection.accessTokenExpiresAt > new Date(Date.now() + 60_000)) return decryptCalendarToken(connection.accessToken);
  const { clientId, clientSecret } = config();
  const tokens = await googleRequest(GOOGLE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, refresh_token: decryptCalendarToken(connection.refreshToken), grant_type: 'refresh_token' }),
  });
  connection.accessToken = encryptCalendarToken(tokens.access_token);
  connection.accessTokenExpiresAt = new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000);
  await connection.save();
  return tokens.access_token;
}

async function calendarRequest(connection, path, options = {}) {
  const token = await accessToken(connection);
  return googleRequest(`${CALENDAR_API}${path}`, { ...options, headers: { Authorization: `Bearer ${token}`, ...(options.headers ?? {}) } });
}

function dateOnly(value) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: process.env.UNIVERSITY_TIMEZONE ?? 'Africa/Cairo' }).format(new Date(value));
}

function firstDateForDay(start, day) {
  const date = new Date(`${dateOnly(start)}T12:00:00`);
  const wanted = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].indexOf(day);
  const current = date.getDay();
  date.setDate(date.getDate() + ((wanted - current + 7) % 7));
  return date.toISOString().slice(0, 10);
}

function eventForMeeting(course, meeting, term, instructors = []) {
  const timezone = process.env.UNIVERSITY_TIMEZONE ?? 'Africa/Cairo';
  const key = `${course.courseCode}:${meeting.type}:${meeting.groupNumber}:${meeting.day}:${meeting.startTime}`;
  const startDate = firstDateForDay(term.teachingStart, meeting.day);
  return {
    key,
    resource: {
      summary: `${course.courseCode} - ${course.courseName}`,
      description: `Slot type: ${meeting.type}\nGroup: ${meeting.groupNumber}${instructors.length ? `\nInstructor: ${instructors.join(', ')}` : ''}`,
      location: meeting.room,
      start: { dateTime: `${startDate}T${meeting.startTime}:00`, timeZone: timezone },
      end: { dateTime: `${startDate}T${meeting.endTime}:00`, timeZone: timezone },
      recurrence: [`RRULE:FREQ=WEEKLY;UNTIL=${dateOnly(term.teachingEnd).replaceAll('-', '')}T235959Z`],
    },
  };
}

export async function connectGoogleCalendar(userId, code) {
  const tokens = await exchangeCode(code);
  if (!tokens.refresh_token || !tokens.access_token) throw new Error('Google did not return the required calendar tokens.');
  const profile = await googleRequest('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` } });
  const connection = await CalendarConnection.findOneAndUpdate(
    { user: userId },
    { user: userId, providerAccountId: profile.sub, accessToken: encryptCalendarToken(tokens.access_token), refreshToken: encryptCalendarToken(tokens.refresh_token), accessTokenExpiresAt: new Date(Date.now() + (tokens.expires_in ?? 3600) * 1000), lastError: null },
    { upsert: true, new: true, setDefaultsOnInsert: true },
  );
  await syncGoogleCalendar(userId);
}

export async function syncGoogleCalendar(userId) {
  const user = await User.findOne({ _id: userId, role: { $in: ['normal_student', 'advising_student'] } }).select('studentProfile').populate('studentProfile.processedSchedule.term').lean();
  const schedule = user?.studentProfile?.processedSchedule;
  if (!schedule?.processedAt || !schedule.courses?.length || !schedule.term) throw new Error('A processed schedule is required before connecting a calendar.');
  const connection = await CalendarConnection.findOne({ user: userId });
  if (!connection) throw new Error('Connect Google Calendar before synchronizing.');
  const calendar = connection.calendarId
    ? await calendarRequest(connection, `/calendars/${encodeURIComponent(connection.calendarId)}`).catch(() => null)
    : null;
  if (!calendar) {
    const created = await calendarRequest(connection, '/calendars', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ summary: `University Schedule - ${schedule.term.name}`, description: 'Managed by Batates University Scheduler', timeZone: process.env.UNIVERSITY_TIMEZONE ?? 'Africa/Cairo' }) });
    connection.calendarId = created.id;
  }
  const offerings = await CourseOffering.find({
    term: schedule.term._id,
    course: { $in: schedule.courses.map((course) => course.course) },
  }).select('course groups instructors').lean();
  const offeringsByCourse = new Map(offerings.map((offering) => [String(offering.course), offering]));
  const meetings = allCourseMeetings(schedule.courses);
  const nextEvents = [];
  for (const meeting of meetings) {
    const course = schedule.courses.find((item) => item.courseCode === meeting.courseCode);
    const offering = offeringsByCourse.get(String(course.course));
    const group = offering?.groups?.find((item) => item.type.toLowerCase() === meeting.type && item.groupNumber === meeting.groupNumber);
    const event = eventForMeeting(course, meeting, schedule.term, group ? offering.instructors : []);
    const existing = connection.events.find((item) => item.key === event.key);
    const saved = existing
      ? await calendarRequest(connection, `/calendars/${encodeURIComponent(connection.calendarId)}/events/${encodeURIComponent(existing.eventId)}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(event.resource) }).catch(() => null)
      : await calendarRequest(connection, `/calendars/${encodeURIComponent(connection.calendarId)}/events`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(event.resource) });
    if (saved) nextEvents.push({ key: event.key, eventId: saved.id });
  }
  for (const old of connection.events.filter((item) => !nextEvents.some((event) => event.eventId === item.eventId))) {
    await calendarRequest(connection, `/calendars/${encodeURIComponent(connection.calendarId)}/events/${encodeURIComponent(old.eventId)}`, { method: 'DELETE' }).catch(() => {});
  }
  connection.events = nextEvents;
  connection.lastSyncedAt = new Date();
  connection.lastError = null;
  await connection.save();
  return connection;
}

export async function disconnectGoogleCalendar(userId) {
  const connection = await CalendarConnection.findOne({ user: userId });
  if (connection) {
    const token = await accessToken(connection);
    await googleRequest(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => {});
    await CalendarConnection.deleteOne({ _id: connection._id });
  }
}

export async function calendarConnectionStatus(userId) {
  const connection = await CalendarConnection.findOne({ user: userId }).select('providerAccountId calendarId lastSyncedAt lastError').lean();
  return connection ? { connected: true, provider: 'Google Calendar', account: connection.providerAccountId, lastSyncedAt: connection.lastSyncedAt, lastError: connection.lastError } : { connected: false };
}
