import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import vm from "node:vm";
import { buildYoutubeFormatSelector, sourceResolutionMeetsPolicy, youtubeSourceQualityPolicy } from "./youtube-source-quality.js";

test("all offers accept native 1080p and 720p and reject lower sources", () => {
  for (const tier of ["free", "paid"]) {
    const policy = youtubeSourceQualityPolicy(tier, { YT_DLP_MIN_SOURCE_HEIGHT: "0", YT_DLP_PAID_MIN_SOURCE_HEIGHT: "360" });
    assert.equal(policy.floor, 720);
    for (const height of [1080, 1012, 720]) assert.equal(sourceResolutionMeetsPolicy(height, policy), true);
    for (const height of [719, 480, 360, NaN]) assert.equal(sourceResolutionMeetsPolicy(height, policy), false);
  }
});

test("format selection tries 1080p, including separate streams, before 720p", () => {
  const alternatives = buildYoutubeFormatSelector().split("/");
  const first720 = alternatives.findIndex((s) => s.includes("[height>=720]"));
  assert.ok(first720 > 0);
  assert.ok(alternatives.slice(0, first720).some((s) => s.includes("bestvideo") && s.includes("+bestaudio")));
  assert.ok(alternatives.slice(0, first720).every((s) => s.includes("[height>=1000]")));
});

test("a paid 720p source uses the existing 1080p export dimensions", () => {
  const source = fs.readFileSync(new URL("./server.js", import.meta.url), "utf8");
  const start = source.indexOf("function resolveRenderQuality(");
  const end = source.indexOf("\nconst jobs =", start);
  assert.ok(start >= 0 && end > start);
  const resolve = vm.runInNewContext(`(${source.slice(start, end).trim()})`, { process: { env: {} } });
  assert.equal(sourceResolutionMeetsPolicy(720, youtubeSourceQualityPolicy("paid")), true);
  assert.equal(resolve("paid").outW, 1080);
  assert.equal(resolve("paid").outH, 1920);
  assert.equal(resolve("free").outW, 720);
  assert.equal(resolve("free").outH, 1280);
});
