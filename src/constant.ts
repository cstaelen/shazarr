/** Shazam needs a few seconds of audio to match; the E2E suite shortens it. */
export const RECORD_DURATION = Number(import.meta.env.VITE_RECORD_DURATION) || 6000;
export const SEARCH_TIMEOUT = 30000;
export const SHAZARR_STORE_KEY = "com.shazarr.config";
export const HISTORY_STORE_KEY = "com.shazarr.history";
