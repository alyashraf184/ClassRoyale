// Readable errors for every request in the app. Installed once in main.jsx, so the many places that
// show `error.message` never show raw browser text such as "Failed to fetch" (server unreachable) or
// "Unexpected token '<' … is not valid JSON" (the server answered with an error page).
const UNREACHABLE = 'Can’t reach the ClassRoyale server. Check your internet connection (or that the server is running) and try again.';

export function installApiErrorMessages() {
  if (window.__classRoyaleApiErrors) return;
  window.__classRoyaleApiErrors = true;

  const nativeFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    try {
      return await nativeFetch(...args);
    } catch (error) {
      if (error?.name === 'AbortError') throw error; // cancelled on purpose (e.g. leaving a page)
      throw new Error(UNREACHABLE, { cause: error });
    }
  };

  const nativeJson = Response.prototype.json;
  Response.prototype.json = async function json() {
    try {
      return await nativeJson.call(this);
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      const status = `HTTP ${this.status}${this.statusText ? ` ${this.statusText}` : ''}`;
      throw new Error(this.status >= 500 || this.status === 0
        ? `The server couldn’t answer (${status}); it may be down or restarting. Please try again in a moment.`
        : `The server sent a response the app couldn’t read (${status}). Please try again.`, { cause: error });
    }
  };
}

// "<what failed>: <why>", e.g. "Courses could not be loaded: Can’t reach the ClassRoyale server…".
export function withReason(what, failure) {
  const reason = String(failure?.message ?? '').trim();
  return reason ? `${what}: ${reason}` : `${what}.`;
}

// The server's own explanation, or the HTTP status when it didn't send one.
export function responseErrorMessage(response, result) {
  return result?.error || `The server answered ${response.status}${response.statusText ? ` ${response.statusText}` : ''} without an explanation.`;
}
