import assert from "node:assert/strict";
import test from "node:test";
import { longAutoFailureCode, youtubeDownloadFailure } from "./youtube-download-failure.js";

test("measured low source, blocked access and other download failures remain distinct", () => {
  const low = youtubeDownloadFailure({ bestFallback: { width: 640, height: 360 }, floor: 720, lastError: new Error("format unavailable") });
  const blocked = youtubeDownloadFailure({ sawAuthFailure: true, lastError: new Error("format unavailable") });
  const other = youtubeDownloadFailure({ lastError: new Error("network failure") });
  assert.match(low.message, /^LOW_SOURCE_QUALITY /);
  assert.match(blocked.message, /^YOUTUBE_AUTH_REQUIRED/);
  assert.match(other.message, /^DOWNLOAD_FAILED/);
  assert.equal(longAutoFailureCode(low, "download"), "LOW_SOURCE_QUALITY");
  assert.equal(longAutoFailureCode(blocked, "download"), "YOUTUBE_COOKIES_EXPIRED");
  assert.equal(longAutoFailureCode(other, "download"), "DOWNLOAD_FAILED");
});

test("long jobs retain rate limits, timeouts and render failures", () => {
  assert.equal(longAutoFailureCode(new Error("YOUTUBE_RATE_LIMITED"), "download"), "YOUTUBE_RATE_LIMITED");
  assert.equal(longAutoFailureCode(new Error("WINDOW_WALL_TIMEOUT"), "download"), "BACKEND_TIMEOUT");
  assert.equal(longAutoFailureCode(new Error("render failed"), "render"), "PROCESSING_FAILED");
});
