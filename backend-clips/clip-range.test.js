import assert from "node:assert/strict";
import test from "node:test";
import { extendSegmentRangeToMeetDuration } from "./clip-range.js";

test("oversize span without a sentence end still returns a shorter range", { timeout: 1000 }, () => {
  const texts = [
    "in the last 30 years. It",
    " to connect. And And I'm",
    " on to unpack there. Um,",
    "e modern technology. So,",
    " whenever you're talking",
    " to replace the physical",
    " is that no, No, because",
    "hey would have otherwise",
    " three. And there's just",
  ];
  let cursor = 1270;
  const segments = texts.map((text, index) => {
    const dur = index === 0 ? 12 : 10;
    const start = cursor;
    cursor += dur;
    return { start, end: cursor, text };
  });
  const before = segments[8].end - segments[0].start;
  assert.equal(before, 92);

  const out = extendSegmentRangeToMeetDuration(segments, 0, 8, 30, 60, new Set(), 5);
  const after = segments[out.iEnd].end - segments[out.iStart].start;

  assert.ok(after < before);
  assert.ok(after <= 60);
  assert.ok(after >= 30);
});
