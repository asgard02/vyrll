import test from "node:test";
import assert from "node:assert/strict";

import { createCoverrMontageService } from "./montage-coverr.js";

function memoryCache() {
  const values = new Map();
  return {
    get: async (key) => values.get(key) || null,
    put: async (key, value) => { values.set(key, value); },
  };
}

function coverrVideo(id = "abc") {
  return {
    id,
    title: "Remote team working on computers",
    description: "People working together in an office",
    tags: ["remote", "team", "working"],
    is_vertical: true,
    max_width: 1080,
    max_height: 1920,
    duration: 8,
    page_url: `https://coverr.co/videos/${id}`,
    author: { name: "Ada", url: "https://coverr.co/creators/ada" },
    urls: { mp4_download: `https://cdn.coverr.example/${id}.mp4` },
  };
}

test("Coverr is disabled when its key is empty", async () => {
  const service = createCoverrMontageService({ env: {} });
  const result = await service.choose({
    query: "remote team", intent: "future of work", sensitive: false, insertDuration: 3,
  });
  assert.equal(result.asset, null);
  assert.equal(result.reason, "coverr_disabled");
});

test("Coverr uses metadata only and PATCHes only a retained video", async () => {
  const calls = [];
  const cache = memoryCache();
  const service = createCoverrMontageService({
    env: { COVERR_API_KEY: "test" },
    cacheGet: cache.get,
    cachePut: cache.put,
    fetchImpl: async (url, options = {}) => {
      calls.push({ url: String(url), method: options.method || "GET" });
      if (options.method === "PATCH") return new Response(null, { status: 204 });
      return new Response(JSON.stringify({ videos: [coverrVideo()] }), { status: 200 });
    },
  });
  const result = await service.choose({
    query: "remote team working", intent: "future of work", sensitive: false, insertDuration: 3,
  });
  assert.equal(result.asset?.provider, "coverr");
  assert.equal(calls.filter((call) => call.method === "PATCH").length, 0);
  await service.trackSelected(result.asset);
  assert.equal(calls.filter((call) => call.method === "PATCH").length, 1);
});

test("empty Coverr results are cached", async () => {
  let searches = 0;
  const cache = memoryCache();
  const service = createCoverrMontageService({
    env: { COVERR_API_KEY: "test" },
    cacheGet: cache.get,
    cachePut: cache.put,
    fetchImpl: async () => {
      searches += 1;
      return new Response(JSON.stringify({ videos: [] }), { status: 200 });
    },
  });
  const request = { query: "missing scene", intent: "nothing", sensitive: false, insertDuration: 2 };
  await service.choose(request);
  await service.choose(request);
  assert.equal(searches, 1);
});

test("Coverr never exceeds 45 reserved calls in a sliding hour", async () => {
  let searches = 0;
  const cache = memoryCache();
  const service = createCoverrMontageService({
    env: { COVERR_API_KEY: "test" },
    cacheGet: cache.get,
    cachePut: cache.put,
    now: () => 2_000_000_000_000,
    fetchImpl: async (url) => {
      searches += 1;
      const query = new URL(String(url)).searchParams.get("query") || "x";
      return new Response(JSON.stringify({ videos: [coverrVideo(query)] }), { status: 200 });
    },
  });
  for (let index = 0; index < 23; index += 1) {
    await service.choose({
      query: `remote team ${index}`, intent: "remote team working",
      sensitive: false, insertDuration: 2,
    });
  }
  assert.equal(searches, 22);
});
