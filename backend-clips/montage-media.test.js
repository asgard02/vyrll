import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";

import {
  createPrimaryMontageMediaService,
  montageCreditForAsset,
} from "./montage-media.js";

function pexelsPayload() {
  return {
    videos: [{
      id: 42,
      duration: 6,
      url: "https://www.pexels.com/video/team-working-42/",
      user: { name: "Ada", url: "https://www.pexels.com/@ada" },
      video_files: [
        { width: 1080, height: 1920, link: "https://cdn.example/final.mp4" },
      ],
    }],
  };
}

function memoryCache() {
  const values = new Map();
  return {
    get: async (key) => values.get(key) || null,
    put: async (key, value) => { values.set(key, value); },
  };
}

test("primary vision selects a vertical video and removes every temporary frame", async () => {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "montage-media-"));
  const cache = memoryCache();
  const service = createPrimaryMontageMediaService({
    env: { PEXELS_API_KEY: "test", GROQ_VISION_MODEL: "vision-test" },
    cacheGet: cache.get,
    cachePut: cache.put,
    fetchImpl: async (url) => String(url).includes("api.pexels.com")
      ? new Response(JSON.stringify(pexelsPayload()), { status: 200, headers: { "content-type": "application/json" } })
      : new Response(Buffer.from("preview"), { status: 200 }),
    runCommand: async (_command, args) => {
      await fs.writeFile(args.at(-1), Buffer.from("jpeg"));
    },
    createVisionCompletion: async () => ({
      choices: [{ message: { content: JSON.stringify({ candidates: [{
        index: 0,
        accepted: true,
        narrative_score: 0.9,
        action_score: 0.9,
        intent_score: 0.9,
        quality_score: 0.9,
        portrait_score: 1,
        has_logo_or_brand: false,
        has_identifiable_people: true,
      }] }) } }],
    }),
  });
  try {
    const result = await service.choose({
      query: "team working",
      intent: "future of work",
      sensitive: false,
      insertDuration: 3,
      workDir,
      slotId: "0-0",
    });
    assert.equal(result.asset?.provider, "pexels");
    assert.equal(result.asset?.kind, "video");
    assert.deepEqual(await fs.readdir(workDir), []);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
});

test("vision failure forbids every insert, including provider fallback", async () => {
  const service = createPrimaryMontageMediaService({ env: {} });
  const result = await service.choose({
    query: "city night", intent: "growth", sensitive: false,
    insertDuration: 3, workDir: os.tmpdir(), slotId: "x",
  });
  assert.equal(result.asset, null);
  assert.equal(result.allowCoverr, false);
  assert.equal(result.reason, "vision_unavailable");
});

test("sensitive chapters reject an otherwise relevant identifiable person", async () => {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "montage-sensitive-"));
  const cache = memoryCache();
  const service = createPrimaryMontageMediaService({
    env: { PEXELS_API_KEY: "test", GROQ_VISION_MODEL: "vision-test" },
    cacheGet: cache.get,
    cachePut: cache.put,
    fetchImpl: async (url) => String(url).includes("api.pexels.com")
      ? new Response(JSON.stringify(pexelsPayload()), { status: 200 })
      : new Response(Buffer.from("preview"), { status: 200 }),
    runCommand: async (_command, args) => fs.writeFile(args.at(-1), Buffer.from("jpeg")),
    createVisionCompletion: async () => ({
      choices: [{ message: { content: JSON.stringify({ candidates: [{
        index: 0, accepted: true, narrative_score: 1, action_score: 1, intent_score: 1,
        quality_score: 1, portrait_score: 1,
        has_logo_or_brand: false, has_identifiable_people: true,
      }] }) } }],
    }),
  });
  try {
    const result = await service.choose({
      query: "office worker", intent: "political scam", sensitive: true,
      insertDuration: 2, workDir, slotId: "sensitive",
    });
    assert.equal(result.asset, null);
    assert.equal(result.allowCoverr, true);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
});

test("vision rejects a branded frame even when every relevance score is high", async () => {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), "montage-logo-"));
  const cache = memoryCache();
  const service = createPrimaryMontageMediaService({
    env: { PEXELS_API_KEY: "test", GROQ_VISION_MODEL: "vision-test" },
    cacheGet: cache.get,
    cachePut: cache.put,
    fetchImpl: async (url) => String(url).includes("api.pexels.com")
      ? new Response(JSON.stringify(pexelsPayload()), { status: 200 })
      : new Response(Buffer.from("preview"), { status: 200 }),
    runCommand: async (_command, args) => fs.writeFile(args.at(-1), Buffer.from("jpeg")),
    createVisionCompletion: async () => ({
      choices: [{ message: { content: JSON.stringify({ candidates: [{
        index: 0, accepted: true, narrative_score: 1, action_score: 1, intent_score: 1,
        quality_score: 1, portrait_score: 1,
        has_logo_or_brand: true, has_identifiable_people: false,
      }] }) } }],
    }),
  });
  try {
    const result = await service.choose({
      query: "team working", intent: "future of work", sensitive: false,
      insertDuration: 2, workDir, slotId: "logo",
    });
    assert.equal(result.asset, null);
    assert.equal(result.allowCoverr, true);
  } finally {
    await fs.rm(workDir, { recursive: true, force: true });
  }
});

test("credit metadata contains public provenance and no media URL", () => {
  const credit = montageCreditForAsset({
    provider: "coverr",
    author: "Ada",
    page_url: "https://coverr.co/videos/example",
    author_profile_url: "https://coverr.co/creators/ada",
    download_url: "https://signed.example/private",
  });
  assert.equal(credit.credit_text, "Video by Ada on Coverr");
  assert.equal(Object.hasOwn(credit, "download_url"), false);
});
