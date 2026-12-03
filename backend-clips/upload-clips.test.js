import assert from "node:assert/strict";
import { test } from "node:test";
import { isWholeUploadDuration } from "./upload-clips.js";

test("keeps positive uploads through exactly two minutes whole", () => {
  for (const duration of [45, 105, 119.9, 120]) {
    assert.equal(isWholeUploadDuration(duration), true, `${duration}s`);
  }
});

test("sends longer or unknown uploads to moment detection", () => {
  for (const duration of [120.1, 3600, 0, -1, null, undefined, NaN, Infinity]) {
    assert.equal(isWholeUploadDuration(duration), false, `${duration}s`);
  }
});
