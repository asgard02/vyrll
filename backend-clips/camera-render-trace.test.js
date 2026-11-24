import assert from "node:assert/strict";
import test from "node:test";
import { logCameraRenderFallback } from "./camera-render-trace.js";

test("a forced Python failure makes the camera fallback and its cause explicit", () => {
  const lines = [];
  const payload = logCameraRenderFallback(
    {
      job: "job-cesar",
      clip: 2,
      error: new Error("forced renderer failure"),
      requestedMode: "split_vertical",
      hasFacePositions: true,
      fallback: "cut_reburn_subtitles",
    },
    (line) => lines.push(line)
  );

  assert.equal(payload.job, "job-cesar");
  assert.equal(payload.clip, 2);
  assert.equal(payload.exception, "forced renderer failure");
  assert.equal(payload.requested_mode, "split_vertical");
  assert.equal(payload.face_positions, true);
  assert.equal(payload.fallback_used, "cut_reburn_subtitles");
  assert.match(lines[0], /^\[CAMTRACE\] /);
  assert.match(lines[0], /"fallback_used":"cut_reburn_subtitles"/);
});
