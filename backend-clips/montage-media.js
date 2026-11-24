import crypto from "node:crypto";
import path from "node:path";
import { createWriteStream } from "node:fs";
import { promises as fs } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const SEARCH_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_PREVIEW_BYTES = 30 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const VISION_THRESHOLD = 0.65;
const MAX_VISION_CANDIDATES = 8;
const VISION_FRAME_SAMPLES = [0.25, 0.5, 0.75];

export function montageCreditForAsset(asset) {
  const providerName = asset?.provider === "coverr"
    ? "Coverr"
    : asset?.provider === "pexels"
      ? "Pexels"
      : "Pixabay";
  return {
    provider: asset?.provider,
    author: cleanText(asset?.author, 120),
    page_url: isHttps(asset?.page_url) ? String(asset.page_url) : "",
    author_profile_url: isHttps(asset?.author_profile_url) ? String(asset.author_profile_url) : "",
    credit_text: `Video by ${cleanText(asset?.author, 120) || providerName} on ${providerName}`,
  };
}

function cleanText(value, max = 500) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function isHttps(value) {
  return /^https:\/\//i.test(String(value || ""));
}

function sourceSlug(value) {
  try {
    const url = new URL(String(value || ""));
    return decodeURIComponent(url.pathname.split("/").filter(Boolean).at(-1) || "").replace(/[-_]+/g, " ");
  } catch {
    return "";
  }
}

function searchCacheKey(provider, query) {
  const digest = crypto.createHash("sha256").update(cleanText(query).toLowerCase()).digest("hex");
  return `montage/v1/search/${provider}/${digest}.json`;
}

function pexelsCandidate(video, insertDuration) {
  const files = Array.isArray(video?.video_files)
    ? video.video_files.filter((file) => (
      Number(file?.height) >= 1080 &&
      Number(file?.height) >= Number(file?.width) &&
      Number(file?.width) > 0 &&
      isHttps(file?.link)
    ))
    : [];
  const duration = Number(video?.duration) || 0;
  if (!files.length || duration < insertDuration) return null;
  const finalFile = [...files].sort((a, b) => (
    Number(b.height) * Number(b.width) - Number(a.height) * Number(a.width)
  ))[0];
  const previewFile = [...files].sort((a, b) => (
    Number(a.height) * Number(a.width) - Number(b.height) * Number(b.width)
  ))[0];
  const pageUrl = isHttps(video?.url) ? String(video.url) : "";
  const author = cleanText(video?.user?.name, 120);
  const authorProfileUrl = isHttps(video?.user?.url) ? String(video.user.url) : "";
  if (!pageUrl || !author || !authorProfileUrl) return null;
  return {
    provider: "pexels",
    id: String(video?.id || ""),
    kind: "video",
    width: Number(finalFile.width) || 0,
    height: Number(finalFile.height) || 0,
    duration,
    download_url: String(finalFile.link),
    preview_url: String(previewFile.link),
    page_url: pageUrl,
    author,
    author_profile_url: authorProfileUrl,
    title: cleanText(video?.title || sourceSlug(pageUrl), 180),
    tags: Array.isArray(video?.tags) ? video.tags.map((tag) => cleanText(tag, 80)).filter(Boolean) : [],
  };
}

function pixabayProfileUrl(hit) {
  const user = cleanText(hit?.user, 100);
  const id = String(hit?.user_id || "").trim();
  if (!user || !/^\d+$/.test(id)) return "";
  const slug = user.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return slug ? `https://pixabay.com/users/${slug}-${id}/` : "";
}

function pixabayCandidate(hit, insertDuration) {
  const files = hit?.videos && typeof hit.videos === "object"
    ? Object.values(hit.videos).filter((file) => (
      Number(file?.height) >= 1080 &&
      Number(file?.height) >= Number(file?.width) &&
      Number(file?.width) > 0 &&
      isHttps(file?.url)
    ))
    : [];
  const duration = Number(hit?.duration) || 0;
  if (!files.length || duration < insertDuration) return null;
  const finalFile = [...files].sort((a, b) => (
    Number(b.height) * Number(b.width) - Number(a.height) * Number(a.width)
  ))[0];
  const previewFile = [...files].sort((a, b) => (
    Number(a.height) * Number(a.width) - Number(b.height) * Number(b.width)
  ))[0];
  const pageUrl = isHttps(hit?.pageURL) ? String(hit.pageURL) : "";
  const author = cleanText(hit?.user, 120);
  const authorProfileUrl = pixabayProfileUrl(hit);
  if (!pageUrl || !author || !authorProfileUrl) return null;
  return {
    provider: "pixabay",
    id: String(hit?.id || ""),
    kind: "video",
    width: Number(finalFile.width) || 0,
    height: Number(finalFile.height) || 0,
    duration,
    download_url: String(finalFile.url),
    preview_url: String(previewFile.url),
    page_url: pageUrl,
    author,
    author_profile_url: authorProfileUrl,
    title: cleanText(sourceSlug(pageUrl), 180),
    tags: cleanText(hit?.tags, 500).split(",").map((tag) => tag.trim()).filter(Boolean),
  };
}

async function cachedSearch({ provider, query, cacheGet, cachePut, search, now }) {
  const key = searchCacheKey(provider, query);
  try {
    const cached = await cacheGet(key);
    const storedAt = Date.parse(String(cached?.stored_at || ""));
    if (Number.isFinite(storedAt) && now() - storedAt < SEARCH_TTL_MS) {
      return Array.isArray(cached.assets) ? cached.assets : [];
    }
  } catch {
    // A cache outage must not fail the clip; the provider call remains bounded.
  }
  let assets = [];
  try {
    assets = await search();
  } catch {
    assets = [];
  }
  await cachePut(key, {
    stored_at: new Date(now()).toISOString(),
    provider,
    query: cleanText(query, 100),
    assets,
  }).catch(() => {});
  return assets;
}

function terms(value) {
  return new Set(
    cleanText(value).toLowerCase().match(/[a-z0-9]{3,}/g) || []
  );
}

function metadataScore(candidate, query, intent) {
  const wanted = terms(`${query} ${intent}`);
  const available = terms(`${candidate.title} ${(candidate.tags || []).join(" ")}`);
  let overlap = 0;
  for (const term of wanted) if (available.has(term)) overlap += 1;
  const ratio = overlap / Math.max(1, wanted.size);
  const portrait = candidate.height > candidate.width ? 0.12 : 0;
  const quality = candidate.height >= 1920 ? 0.08 : 0.04;
  return Math.min(1, ratio * 0.8 + portrait + quality);
}

async function downloadFile(fetchImpl, url, destination, maxBytes, timeoutMs) {
  const response = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!response.ok || !response.body) throw new Error(`MONTAGE_MEDIA_HTTP_${response.status}`);
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > maxBytes) throw new Error("MONTAGE_MEDIA_TOO_LARGE");
  await fs.mkdir(path.dirname(destination), { recursive: true });
  await pipeline(Readable.fromWeb(response.body), createWriteStream(destination));
  const stat = await fs.stat(destination);
  if (!stat.size || stat.size > maxBytes) throw new Error("MONTAGE_MEDIA_INVALID_SIZE");
  return destination;
}

async function makeVisionFrames(runCommand, videoPath, destinationBase, duration) {
  const framePaths = [];
  for (const sample of VISION_FRAME_SAMPLES) {
    const destination = `${destinationBase}-${Math.round(sample * 100)}.jpg`;
    const at = Math.max(0, duration * sample);
    await runCommand("ffmpeg", [
      "-y", "-nostdin", "-hide_banner", "-loglevel", "error",
      "-ss", at.toFixed(3), "-i", videoPath,
      "-vf", "scale=360:640:force_original_aspect_ratio=increase,crop=360:640",
      "-frames:v", "1", destination,
    ]);
    framePaths.push(destination);
  }
  return framePaths;
}

function parseVisionPayload(completion) {
  const text = String(completion?.choices?.[0]?.message?.content || "").trim();
  if (!text) throw new Error("MONTAGE_VISION_EMPTY");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  const parsed = JSON.parse(start >= 0 && end > start ? text.slice(start, end + 1) : text);
  if (!Array.isArray(parsed?.candidates)) throw new Error("MONTAGE_VISION_INVALID_SCHEMA");
  return parsed.candidates;
}

async function scoreVisionGroup({ group, intent, query, sensitive, model, createVisionCompletion }) {
  const content = [{
    type: "text",
    text:
      `Chapter intention: ${cleanText(intent, 300)}\n` +
      `Requested visible scene: ${cleanText(query, 120)}\n` +
      `Sensitive chapter: ${sensitive ? "yes" : "no"}\n` +
      "This B-roll plays full screen for 2-4 seconds while the speaker's voice and subtitles continue. " +
      "For each candidate you receive three frames at about 25%, 50% and 75% of its video, in order. Use them together to judge visible action and whether the shot remains relevant for its full duration. " +
      "Judge only what is visibly present in the frames. Titles and tags are context only, never visual proof. " +
      "Accept a candidate only when a viewer will immediately understand why this exact visual belongs over this chapter: " +
      "it must concretely illustrate the requested scene or a clear, truthful visual metaphor for the chapter's intention. " +
      "Generic stock imagery that only loosely matches an abstract theme must be rejected. " +
      "Do not invent unseen action or meaning from metadata; titles and tags are context only, never visual proof. " +
      "Return JSON {candidates:[{index,accepted,narrative_score,action_score,intent_score,quality_score,portrait_score,has_logo_or_brand,has_identifiable_people,reason}]}. " +
      "narrative_score measures whether the visual has a direct editorial role in this chapter; it is the most important score. " +
      "action_score measures visible action or dynamic composition, not motion you merely assume. intent_score measures factual semantic fit. " +
      "quality_score measures clarity and professional visual quality. portrait_score measures suitability for a 9:16 full-screen crop. " +
      "Reject every candidate with any visible logo, trademark or brand in any frame, and reject uncertain fits. " +
      (sensitive
        ? "Reject every candidate containing an identifiable person in any frame. "
        : "Report whether identifiable people are visible. ") +
      "Use scores from 0 to 1, provide a short factual reason, and be conservative.",
  }];
  for (const item of group) {
    content.push({ type: "text", text: `Candidate ${item.index}: ${cleanText(item.candidate.title, 120)} ${(item.candidate.tags || []).join(", ")}` });
    for (const [frameIndex, dataUrl] of item.dataUrls.entries()) {
      content.push({ type: "text", text: `Candidate ${item.index}, frame ${Math.round(VISION_FRAME_SAMPLES[frameIndex] * 100)}%:` });
      content.push({ type: "image_url", image_url: { url: dataUrl } });
    }
  }
  const completion = await createVisionCompletion({
    model,
    messages: [
      {
        role: "system",
        content:
          "You are the final visual editor for short-form B-roll. Your job is to prevent irrelevant cutaways. " +
          "Rank only what is visibly present in each candidate's frames. Do not use a brand, a person's identity, or metadata as a reason to accept a video. " +
          "When the connection to the narrated chapter is weak, generic, ambiguous, or potentially misleading, reject it. Output valid JSON only.",
      },
      { role: "user", content },
    ],
    response_format: { type: "json_object" },
    temperature: 0,
    max_completion_tokens: 900,
  });
  return parseVisionPayload(completion);
}

function visionScore(value) {
  const score = Number(value);
  return Number.isFinite(score) && score >= 0 && score <= 1 ? score : null;
}

function validatedVisionDecision(row, expectedIndex) {
  if (
    Number(row?.index) !== expectedIndex ||
    typeof row?.accepted !== "boolean" ||
    typeof row?.has_logo_or_brand !== "boolean" ||
    typeof row?.has_identifiable_people !== "boolean"
  ) return null;
  const narrative = visionScore(row.narrative_score);
  const intent = visionScore(row.intent_score);
  const action = visionScore(row.action_score);
  const quality = visionScore(row.quality_score);
  const portrait = visionScore(row.portrait_score);
  if ([narrative, intent, action, quality, portrait].some((score) => score === null)) return null;
  return {
    ...row,
    narrative,
    intent,
    action,
    quality,
    portrait,
    score: narrative * 0.35 + intent * 0.25 + action * 0.2 + quality * 0.1 + portrait * 0.1,
  };
}

function visionBatchSize(model) {
  // Groq's configured Qwen fallback accepts at most three images per request.
  // GPT-6 Luna can score three three-frame candidates together.
  return /^qwen\//i.test(String(model || "")) ? 1 : 3;
}

export function createPrimaryMontageMediaService({
  fetchImpl = fetch,
  runCommand,
  createVisionCompletion,
  cacheGet = async () => null,
  cachePut = async () => null,
  env = process.env,
  now = () => Date.now(),
}) {
  async function searchPexels(query, insertDuration) {
    if (!env.PEXELS_API_KEY) return [];
    const assets = await cachedSearch({
      provider: "pexels", query, cacheGet, cachePut, now,
      search: async () => {
        const url = new URL("https://api.pexels.com/v1/videos/search");
        url.searchParams.set("query", query);
        url.searchParams.set("orientation", "portrait");
        url.searchParams.set("size", "large");
        url.searchParams.set("per_page", "12");
        const response = await fetchImpl(url, {
          headers: { Authorization: env.PEXELS_API_KEY },
          signal: AbortSignal.timeout(12_000),
        });
        if (!response.ok) throw new Error(`PEXELS_${response.status}`);
        const body = await response.json();
        return (Array.isArray(body?.videos) ? body.videos : [])
          .map((video) => pexelsCandidate(video, 2))
          .filter(Boolean);
      },
    });
    return assets.filter((asset) => Number(asset?.duration) >= insertDuration);
  }

  async function searchPixabay(query, insertDuration) {
    if (!env.PIXABAY_API_KEY) return [];
    const assets = await cachedSearch({
      provider: "pixabay", query, cacheGet, cachePut, now,
      search: async () => {
        const url = new URL("https://pixabay.com/api/videos/");
        url.searchParams.set("key", env.PIXABAY_API_KEY);
        url.searchParams.set("q", query);
        url.searchParams.set("video_type", "film");
        url.searchParams.set("per_page", "20");
        const response = await fetchImpl(url, { signal: AbortSignal.timeout(12_000) });
        if (!response.ok) throw new Error(`PIXABAY_${response.status}`);
        const body = await response.json();
        return (Array.isArray(body?.hits) ? body.hits : [])
          .map((hit) => pixabayCandidate(hit, 2))
          .filter(Boolean);
      },
    });
    return assets.filter((asset) => Number(asset?.duration) >= insertDuration);
  }

  async function choose({ query, intent, sensitive, insertDuration, workDir, slotId }) {
    // A dedicated OpenAI key takes priority. Groq remains an explicit local
    // fallback for installations that have not configured that key yet.
    const model = cleanText(
      env.OPENAI_VISION_API_KEY
        ? (env.OPENAI_VISION_MODEL || "gpt-6-luna")
        : env.GROQ_VISION_MODEL,
      160
    );
    if (!model || typeof createVisionCompletion !== "function" || typeof runCommand !== "function") {
      return { asset: null, allowCoverr: false, reason: "vision_unavailable" };
    }
    const [pexels, pixabay] = await Promise.all([
      searchPexels(query, insertDuration),
      searchPixabay(query, insertDuration),
    ]);
    const unique = new Map();
    for (const candidate of [...pexels, ...pixabay]) {
      unique.set(`${candidate.provider}:${candidate.id}`, candidate);
    }
    const candidates = [...unique.values()]
      .map((candidate) => ({ candidate, metadata_score: metadataScore(candidate, query, intent) }))
      .sort((a, b) => b.metadata_score - a.metadata_score)
      .slice(0, MAX_VISION_CANDIDATES);
    if (!candidates.length) return { asset: null, allowCoverr: true, reason: "no_primary_candidate" };

    const tempPaths = [];
    try {
      const prepared = [];
      for (let index = 0; index < candidates.length; index += 1) {
        const entry = candidates[index];
        const suffix = crypto.randomBytes(5).toString("hex");
        const videoPath = path.join(workDir, `montage-vision-${slotId}-${suffix}.mp4`);
        const frameBase = path.join(workDir, `montage-vision-${slotId}-${suffix}`);
        const framePaths = VISION_FRAME_SAMPLES.map(
          (sample) => `${frameBase}-${Math.round(sample * 100)}.jpg`
        );
        tempPaths.push(videoPath, ...framePaths);
        try {
          await downloadFile(fetchImpl, entry.candidate.preview_url, videoPath, MAX_PREVIEW_BYTES, 20_000);
          await makeVisionFrames(runCommand, videoPath, frameBase, entry.candidate.duration);
          const dataUrls = await Promise.all(framePaths.map(async (framePath) => {
            const data = await fs.readFile(framePath);
            return `data:image/jpeg;base64,${data.toString("base64")}`;
          }));
          prepared.push({
            ...entry,
            index,
            dataUrls,
          });
        } catch {
          // A broken preview is not silently replaced by an unevaluated asset.
        }
      }
      if (!prepared.length) return { asset: null, allowCoverr: false, reason: "vision_failed" };
      const rows = [];
      try {
        const batchSize = visionBatchSize(model);
        for (let offset = 0; offset < prepared.length; offset += batchSize) {
          const group = prepared.slice(offset, offset + batchSize);
          const decisions = await scoreVisionGroup({
            group, intent, query, sensitive,
            model, createVisionCompletion,
          });
          for (const item of group) {
            const row = decisions.find((candidate) => Number(candidate?.index) === item.index);
            const decision = validatedVisionDecision(row, item.index);
            if (!decision) throw new Error("MONTAGE_VISION_INVALID_DECISION");
            rows.push(decision);
          }
        }
      } catch {
        return { asset: null, allowCoverr: false, reason: "vision_failed" };
      }
      const accepted = [];
      for (const row of rows) {
        const item = prepared.find((candidate) => candidate.index === Number(row?.index));
        if (!item || row?.accepted !== true || row?.has_logo_or_brand === true) continue;
        if (sensitive && row?.has_identifiable_people === true) continue;
        if (row.narrative < 0.6 || row.intent < 0.6 || row.score < VISION_THRESHOLD) continue;
        accepted.push({ ...item, vision_score: row.score });
      }
      accepted.sort((a, b) => (
        b.vision_score - a.vision_score || b.metadata_score - a.metadata_score
      ));
      const best = accepted[0];
      if (!best) return { asset: null, allowCoverr: true, reason: "primary_rejected" };
      return {
        asset: { ...best.candidate, relevance: Number(best.vision_score.toFixed(3)) },
        allowCoverr: false,
        reason: "primary_selected",
      };
    } finally {
      await Promise.all(tempPaths.map((tempPath) => fs.unlink(tempPath).catch(() => {})));
    }
  }

  async function download(asset, destination) {
    return downloadFile(fetchImpl, asset.download_url, destination, MAX_VIDEO_BYTES, 35_000);
  }

  return { choose, download };
}

