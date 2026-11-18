import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("./server.js", import.meta.url), "utf8");
function isolated(start, end, context) {
  const a = source.indexOf(start);
  const b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a);
  return vm.runInNewContext(`(${source.slice(a, b).trim()})`, context);
}

test("full frame requires stable three-person evidence and a podcast", async () => {
  let evidence;
  const decide = isolated("async function determineRenderModeForClip(", "function fullFrameFilter(", {
    existsSync: () => false,
    looksLikeDialogue: () => false,
    analyzeFaceCountForClip: async () => ({ median_positions: [], full_frame_evidence: evidence }),
    console: { log() {}, warn() {} },
  });
  const clip = { start: 0, end: 10, iStart: 0, iEnd: 1 };
  const mode = (talk) => decide("source.mp4", clip, [], "/tmp", 0, "9:16", talk);
  evidence = { stable: true, reason: "stable_three_faces", sample_count: 3, face_counts: [3, 3, 3] };
  assert.equal((await mode("interview_podcast")).render_mode, "full_frame");
  assert.equal((await mode("other")).render_mode, "normal");
  evidence = { stable: false, reason: "fewer_than_three_faces", sample_count: 3, face_counts: [2, 2, 2] };
  assert.equal((await mode("interview_podcast")).render_mode, "normal");
  evidence = { stable: false, reason: "positions_unstable", sample_count: 3, face_counts: [3, 3, 3] };
  assert.equal((await mode("interview_podcast")).render_mode, "normal");
});

test("piecewise recut retains a full frame and honors a manual crop", async () => {
  let chosen;
  const fullFrameFilter = isolated("function fullFrameFilter(", "function getScaleFilter(", {});
  const cut = isolated("async function cutLayoutPiece(", "function concatFileLine(", {
    fullFrameFilter,
    isStackedEditorLayout: () => false,
    cutCroppedWindow: async (_src, _start, _end, _out, vf) => { chosen = vf; },
    cropFilterFromNorm: () => "manual-crop",
  });
  const dims = { outW: 1080, outH: 1920 };
  await cut("source", 0, 3, "out", { mode: "full_frame" }, dims, "paid");
  assert.match(chosen, /pad=1080:1920:.*:black/);
  await cut("source", 0, 3, "out", { mode: "talk_crop", crop: { x: 0, y: 0, w: 1, h: 1 } }, dims, "paid");
  assert.equal(chosen, "manual-crop");
});
