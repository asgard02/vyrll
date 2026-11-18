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

