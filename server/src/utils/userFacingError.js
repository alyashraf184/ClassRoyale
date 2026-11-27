// Every error the API sends says what went wrong in words people can act on:
// - the app's own messages (thrown with a message, or carrying a status) pass through unchanged;
// - database errors are translated (duplicates, validation, malformed ids);
// - anything unexpected (a bug, the database or Google being unreachable) becomes
//   "Something went wrong while <action>." plus the first line of the technical reason, and is logged.

// Errors that come from the runtime or the database driver rather than from the app's own checks.
const UNEXPECTED = new Set(['TypeError', 'ReferenceError', 'SyntaxError', 'RangeError', 'EvalError', 'URIError']);
const isUnexpected = (error) => !error || UNEXPECTED.has(error.name) || /^Mongo/.test(error.name ?? '')
  || ['ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'ECONNRESET'].includes(error.code);

export function databaseError(error, duplicateMessage = 'This record already exists.') {
  if (error?.code === 11000) return { status: 409, message: duplicateMessage };
  if (error?.name === 'ValidationError') {
    const details = Object.values(error.errors ?? {}).map((item) => item.message).filter(Boolean);
    return { status: 400, message: details.length ? details.join(' ') : 'Some values are not valid.' };
  }
  if (error?.name === 'CastError') return { status: 400, message: `"${error.value}" is not a valid ${error.path}.` };
  if (/^Mongo(Network|ServerSelection)/.test(error?.name ?? '')) {
    return { status: 503, message: 'The database can’t be reached right now. Please try again in a moment.' };
  }
  return null;
}

const firstLine = (error) => String(error?.message ?? '').split('\n')[0].trim().slice(0, 200);

// { status, message } for any error. `action` finishes the sentence "Something went wrong while …",
// e.g. "saving the offering". `fallbackStatus` is used for the app's own messages without a status.
export function errorResponse(error, action = 'handling the request', fallbackStatus = 400) {
  const database = databaseError(error);
  if (database) return database;
  if (error?.status && error.message) return { status: error.status, message: error.message };
  if (!isUnexpected(error) && error?.message) return { status: fallbackStatus, message: error.message };
  const detail = firstLine(error);
  return { status: 500, message: `Something went wrong while ${action}.${detail ? ` (Details: ${detail})` : ''} Please try again; if it keeps happening, report it.` };
}

export function sendError(res, error, action, fallbackStatus) {
  const { status, message } = errorResponse(error, action, fallbackStatus);
  if (status >= 500) console.error(`[${action}]`, error);
  return res.status(status).json({ error: message });
}
