export function isYoutubeBotOrAuthFailure(text) {
  return /Sign in to confirm|not a bot|confirm you.?re not a bot|page needs to be reloaded/i.test(String(text || ""));
}

export function youtubeDownloadFailure({ bestFallback, floor = 720, lastError, sawAuthFailure = false } = {}) {
  const cause = String(lastError?.message || lastError || "download_failed").split("\n")[0].slice(0, 500);
  if (bestFallback && Number(bestFallback.height) < floor) {
    return new Error(`LOW_SOURCE_QUALITY best=${bestFallback.width}x${bestFallback.height} floor=${floor}px`);
  }
  if (/YOUTUBE_RATE_LIMITED|HTTP Error 429|Too Many Requests/i.test(cause)) return new Error(`YOUTUBE_RATE_LIMITED: ${cause}`);
  if (sawAuthFailure || isYoutubeBotOrAuthFailure(cause)) return new Error(`YOUTUBE_AUTH_REQUIRED: ${cause}`);
  return new Error(`DOWNLOAD_FAILED: ${cause}`);
}

/** Preserve the failing stage and the actionable reason when a long job ends. */
export function longAutoFailureCode(error, stage) {
  if (stage !== "download") return "PROCESSING_FAILED";
  const message = String(error?.message || error || "");
  if (/LOW_SOURCE_QUALITY|LOW_SOURCE_HEIGHT/i.test(message)) return "LOW_SOURCE_QUALITY";
  if (/YOUTUBE_RATE_LIMITED|HTTP Error 429|Too Many Requests/i.test(message)) return "YOUTUBE_RATE_LIMITED";
  if (/YOUTUBE_AUTH_REQUIRED|YOUTUBE_COOKIES_EXPIRED/i.test(message) || isYoutubeBotOrAuthFailure(message)) return "YOUTUBE_COOKIES_EXPIRED";
  if (/WINDOW_WALL_TIMEOUT|JOB_WALL_TIMEOUT/i.test(message)) return "BACKEND_TIMEOUT";
  return "DOWNLOAD_FAILED";
}
