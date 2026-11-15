import test from "node:test";
import assert from "node:assert/strict";

import {
  buildDeterministicMontagePlan,
  isSensitiveMontageIntent,
  maxBrollInserts,
  normalizeMontageAuto,
  sanitizeMontageModelPlan,
} from "./montage-auto.js";

test("montage remains opt-in when the global flag is disabled", () => {
  assert.deepEqual(normalizeMontageAuto({ enabled: true, intensity: "dynamic" }, false), {
    enabled: false,
    intensity: "dynamic",
    version: 1,
  });
});

test("B-roll caps scale by intensity without becoming a target", () => {
  assert.equal(maxBrollInserts(30, "dynamic"), 4);
  assert.equal(maxBrollInserts(30, "light"), 2);
  assert.equal(maxBrollInserts(4, "dynamic"), 0);
});

test("sanitizer keeps only 2-4 second full-screen inserts inside their chapter", () => {
  const raw = {
    hook: "Voici le vrai problème",
    keywords: ["remote work"],
    broll: [
      {
        chapter_start: 3,
        chapter_end: 8,
        intent: "future of remote work",
        scene_query: "team working computers",
        start: 4,
        end: 9,
        relevance: 0.91,
      },
      {
        chapter_start: 8,
        chapter_end: 12,
        intent: "weak illustration",
        scene_query: "random cat",
        start: 9,
        end: 10,
        relevance: 0.95,
      },
    ],
  };
  const plan = sanitizeMontageModelPlan(raw, 15, "dynamic");
  assert.equal(plan.broll.length, 1);
  assert.equal(plan.broll[0].start, 4);
  assert.equal(plan.broll[0].end, 8);
  assert.equal(plan.broll[0].chapter_end, 8);
  assert.equal(plan.broll[0].mode, "full");
});

test("sensitive intent includes the required negative categories", () => {
  assert.equal(isSensitiveMontageIntent("Une arnaque politique"), true);
  assert.equal(isSensitiveMontageIntent("A team building a product"), false);
});

test("deterministic zoom cues keep a 1.5 second cooldown", () => {
  const plan = buildDeterministicMontagePlan({
    transcription: {
      words: [
        { word: "jamais", start: 1, end: 1.2 },
        { word: "100", start: 1.4, end: 1.6 },
        { word: "impossible", start: 2.6, end: 2.9 },
      ],
    },
    start: 0,
    end: 8,
    intensity: "dynamic",
  });
  for (let index = 1; index < plan.zooms.length; index += 1) {
    assert.ok(plan.zooms[index].start - plan.zooms[index - 1].start >= 1.5);
  }
});
