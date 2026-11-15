import crypto from "node:crypto";
import path from "node:path";
import { createWriteStream } from "node:fs";
import { promises as fs } from "node:fs";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const SEARCH_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_PREVIEW_BYTES = 30 * 1024 * 1024;
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const VISION_THRESHOLD = 0.72;
const MAX_VISION_CANDIDATES = 8;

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
    author: cleanText(video?.user?.name, 120),
    author_profile_url: isHttps(video?.user?.url) ? String(video.user.url) : "",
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
    author: cleanText(hit?.user, 120),
    author_profile_url: pixabayProfileUrl(hit),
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

async function makeVisionSheet(runCommand, videoPath, destination, duration) {
  const at = [0.25, 0.5, 0.75].map((part) => Math.max(0, duration * part));
  await runCommand("ffmpeg", [
    "-y", "-nostdin", "-hide_banner", "-loglevel", "error",
    "-ss", at[0].toFixed(3), "-i", videoPath,
    "-ss", at[1].toFixed(3), "-i", videoPath,
    "-ss", at[2].toFixed(3), "-i", videoPath,
    "-filter_complex",
    "[0:v]scale=240:426:force_original_aspect_ratio=increase,crop=240:426[a];" +
      "[1:v]scale=240:426:force_original_aspect_ratio=increase,crop=240:426[b];" +
      "[2:v]scale=240:426:force_original_aspect_ratio=increase,crop=240:426[c];" +
      "[a][b][c]hstack=inputs=3[sheet]",
    "-map", "[sheet]", "-frames:v", "1", destination,
  ]);
  return destination;
}

function parseVisionPayload(completion) {
  const text = String(completion?.choices?.[0]?.message?.content || "").trim();
  if (!text) throw new Error("MONTAGE_VISION_EMPTY");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  const parsed = JSON.parse(start >= 0 && end > start ? text.slice(start, end + 1) : text);
  return Array.isArray(parsed?.candidates) ? parsed.candidates : [];
}

async function scoreVisionGroup({ group, intent, query, sensitive, model, createVisionCompletion }) {
  const content = [{
    type: "text",
    text:
      `Chapter intention: ${cleanText(intent, 300)}\n` +
      `Requested visible scene: ${cleanText(query, 120)}\n` +
      `Sensitive chapter: ${sensitive ? "yes" : "no"}\n` +
      "Each image is one candidate and contains three chronological frames from that video. " +
      "Return JSON {candidates:[{index,accepted,action_score,intent_score,quality_score,portrait_score,has_logo_or_brand,has_identifiable_people,reason}]}. " +
      "Priorities: visible dynamic action, then connection to the intention, then image quality and vertical framing. " +
      "Reject every candidate with any visible logo, trademark or brand. " +
      (sensitive
        ? "Reject every candidate containing an identifiable person. "
        : "Report whether identifiable people are visible. ") +
      "Use scores from 0 to 1 and be conservative.",
  }];
  for (const item of group) {
    content.push({ type: "text", text: `Candidate ${item.index}: ${cleanText(item.candidate.title, 120)} ${(item.candidate.tags || []).join(", ")}` });
    content.push({ type: "image_url", image_url: { url: item.dataUrl } });
  }
  const completion = await createVisionCompletion({
    model,
    messages: [
      { role: "system", content: "You select legally safer stock B-roll. Output JSON only and never infer relevance from a brand or a person's identity." },
      { role: "user", content },
    ],
    response_format: { type: "json_object" },
    temperature: 0,
    max_completion_tokens: 900,
  });
  return parseVisionPayload(completion);
}

function normalizedVisionScore(row) {
  const action = Math.max(0, Math.min(1, Number(row?.action_score) || 0));
  const intent = Math.max(0, Math.min(1, Number(row?.intent_score) || 0));
  const quality = Math.max(0, Math.min(1, Number(row?.quality_score) || 0));
  const portrait = Math.max(0, Math.min(1, Number(row?.portrait_score) || 0));
  return action * 0.4 + intent * 0.35 + quality * 0.15 + portrait * 0.1;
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
    const model = cleanText(env.GROQ_VISION_MODEL, 160);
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
        const sheetPath = path.join(workDir, `montage-vision-${slotId}-${suffix}.jpg`);
        tempPaths.push(videoPath, sheetPath);
        try {
          await downloadFile(fetchImpl, entry.candidate.preview_url, videoPath, MAX_PREVIEW_BYTES, 20_000);
          await makeVisionSheet(runCommand, videoPath, sheetPath, entry.candidate.duration);
          const data = await fs.readFile(sheetPath);
          prepared.push({
            ...entry,
            index,
            dataUrl: `data:image/jpeg;base64,${data.toString("base64")}`,
          });
        } catch {
          // A broken preview is not silently replaced by an unevaluated asset.
        }
      }
      if (!prepared.length) return { asset: null, allowCoverr: false, reason: "vision_failed" };
      const rows = [];
      try {
        for (let offset = 0; offset < prepared.length; offset += 3) {
          rows.push(...await scoreVisionGroup({
            group: prepared.slice(offset, offset + 3), intent, query, sensitive,
            model, createVisionCompletion,
          }));
        }
      } catch {
        return { asset: null, allowCoverr: false, reason: "vision_failed" };
      }
      const accepted = [];
      for (const row of rows) {
        const item = prepared.find((candidate) => candidate.index === Number(row?.index));
        if (!item || row?.accepted !== true || row?.has_logo_or_brand === true) continue;
        if (sensitive && row?.has_identifiable_people === true) continue;
        const visionScore = normalizedVisionScore(row);
        if (visionScore < VISION_THRESHOLD) continue;
        accepted.push({ ...item, vision_score: visionScore });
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

