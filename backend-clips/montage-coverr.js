import crypto from "node:crypto";

const COVER_SEARCH_TTL_MS = 24 * 60 * 60 * 1000;
const COVER_BUDGET_WINDOW_MS = 60 * 60 * 1000;
const COVER_BUDGET_LIMIT = 45;
const BUDGET_CACHE_KEY = "montage/v1/coverr/request-budget.json";

function cleanText(value, max = 500) {
  return String(value || "").replace(/\s+/g, " ").trim().slice(0, max);
}

function isHttps(value) {
  return /^https:\/\//i.test(String(value || ""));
}

function coverrCacheKey(query) {
  const digest = crypto.createHash("sha256").update(cleanText(query).toLowerCase()).digest("hex");
  return `montage/v1/search/coverr/${digest}.json`;
}

function wordSet(value) {
  return new Set(cleanText(value).toLowerCase().match(/[a-z0-9]{3,}/g) || []);
}

function pickUrl(...values) {
  return values.map((value) => String(value || "")).find(isHttps) || "";
}

function mapCoverrVideo(video, insertDuration) {
  if (!video || video.sponsored === true || video.is_sponsored === true) return null;
  const width = Number(video.max_width ?? video.width) || 0;
  const height = Number(video.max_height ?? video.height) || 0;
  const duration = Number(video.duration) || 0;
  const vertical = video.is_vertical === true || (height >= width && width > 0);
  if (!vertical || height < 1080 || duration < insertDuration) return null;
  const authorObject = video.author || video.creator || video.user || {};
  const author = cleanText(
    typeof authorObject === "string" ? authorObject : authorObject.name ?? video.author_name,
    120
  );
  const authorProfileUrl = pickUrl(
    authorObject.profile_url,
    authorObject.url,
    video.author_profile_url,
    video.creator_url
  );
  const pageUrl = pickUrl(video.page_url, video.url, video.permalink);
  const downloadUrl = pickUrl(video?.urls?.mp4_download, video?.urls?.mp4);
  if (!author || !authorProfileUrl || !pageUrl || !downloadUrl) return null;
  return {
    provider: "coverr",
    id: String(video.id || ""),
    kind: "video",
    width,
    height,
    duration,
    download_url: downloadUrl,
    page_url: pageUrl,
    author,
    author_profile_url: authorProfileUrl,
    title: cleanText(video.title, 180),
    description: cleanText(video.description, 400),
    tags: Array.isArray(video.tags) ? video.tags.map((tag) => cleanText(tag, 80)).filter(Boolean) : [],
  };
}

const BRAND_TERMS = ["logo", "brand", "trademark", "watermark", "sponsor", "advertising"];
const PEOPLE_TERMS = ["person", "people", "man", "woman", "face", "portrait", "crowd", "worker", "team"];
const ACTION_TERMS = ["walking", "running", "working", "typing", "driving", "building", "moving", "training", "cooking"];

function deterministicScore(asset, query, intent, sensitive) {
  const text = `${asset.title} ${asset.description} ${(asset.tags || []).join(" ")}`.toLowerCase();
  if (BRAND_TERMS.some((term) => text.includes(term))) return -1;
  if (sensitive && PEOPLE_TERMS.some((term) => text.includes(term))) return -1;
  const wanted = wordSet(`${query} ${intent}`);
  const available = wordSet(text);
  let matches = 0;
  for (const term of wanted) if (available.has(term)) matches += 1;
  const overlap = matches / Math.max(1, wanted.size);
  const action = ACTION_TERMS.some((term) => text.includes(term)) ? 0.15 : 0;
  const portrait = asset.height > asset.width ? 0.1 : 0;
  return Math.min(1, overlap * 0.75 + action + portrait);
}

function createSlidingBudget({ cacheGet, cachePut, now }) {
  let chain = Promise.resolve();

  function serialized(task) {
    const next = chain.catch(() => {}).then(task);
    chain = next.catch(() => {});
    return next;
  }

  async function read() {
    const stored = await cacheGet(BUDGET_CACHE_KEY).catch(() => null);
    const cutoff = now() - COVER_BUDGET_WINDOW_MS;
    return (Array.isArray(stored?.calls) ? stored.calls : [])
      .map(Number)
      .filter((timestamp) => Number.isFinite(timestamp) && timestamp > cutoff);
  }

  async function write(calls) {
    await cachePut(BUDGET_CACHE_KEY, {
      stored_at: new Date(now()).toISOString(),
      calls,
    }).catch(() => {});
  }

  async function reserve(count) {
    return serialized(async () => {
      const calls = await read();
      if (calls.length + count > COVER_BUDGET_LIMIT) return null;
      const reservation = Array.from({ length: count }, (_, index) => now() + index / 1000);
      await write([...calls, ...reservation]);
      return reservation;
    });
  }

  async function release(timestamp) {
    if (!Number.isFinite(Number(timestamp))) return;
    await serialized(async () => {
      const calls = await read();
      const index = calls.findIndex((value) => value === Number(timestamp));
      if (index >= 0) calls.splice(index, 1);
      await write(calls);
    });
  }

  return { reserve, release };
}

export function createCoverrMontageService({
  fetchImpl = fetch,
  cacheGet = async () => null,
  cachePut = async () => null,
  env = process.env,
  now = () => Date.now(),
}) {
  const budget = createSlidingBudget({ cacheGet, cachePut, now });

  async function cachedCandidates(query, insertDuration) {
    const key = coverrCacheKey(query);
    const cached = await cacheGet(key).catch(() => null);
    const storedAt = Date.parse(String(cached?.stored_at || ""));
    if (Number.isFinite(storedAt) && now() - storedAt < COVER_SEARCH_TTL_MS) {
      return {
        assets: (Array.isArray(cached.assets) ? cached.assets : []).filter((asset) => asset.duration >= insertDuration),
        searchReservation: null,
      };
    }

    // Reserve both the search and a possible download tracking PATCH. This
    // guarantees that choosing a result can never push the shared budget >45.
    const reservation = await budget.reserve(2);
    if (!reservation) return { assets: [], searchReservation: null, exhausted: true };
    let assets = [];
    try {
      const url = new URL("https://api.coverr.co/videos");
      url.searchParams.set("query", query);
      url.searchParams.set("page_size", "8");
      url.searchParams.set("urls", "true");
      const response = await fetchImpl(url, {
        headers: { "x-api-key": env.COVERR_API_KEY },
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) throw new Error(`COVERR_${response.status}`);
      const body = await response.json();
      const rows = Array.isArray(body?.videos)
        ? body.videos
        : Array.isArray(body?.hits)
          ? body.hits
          : Array.isArray(body?.data)
            ? body.data
            : [];
      assets = rows.map((video) => mapCoverrVideo(video, insertDuration)).filter(Boolean);
    } catch {
      assets = [];
    }
    await cachePut(key, {
      stored_at: new Date(now()).toISOString(),
      provider: "coverr",
      query: cleanText(query, 100),
      assets,
    }).catch(() => {});
    return { assets, searchReservation: reservation };
  }

  async function choose({ query, intent, sensitive, insertDuration }) {
    if (!cleanText(env.COVERR_API_KEY, 300)) {
      return { asset: null, reason: "coverr_disabled" };
    }
    const result = await cachedCandidates(query, insertDuration);
    if (result.exhausted) return { asset: null, reason: "coverr_budget_exhausted" };

    let patchReservation = result.searchReservation?.[1] ?? null;
    if (!result.searchReservation && result.assets.length) {
      const patchOnly = await budget.reserve(1);
      if (!patchOnly) return { asset: null, reason: "coverr_budget_exhausted" };
      patchReservation = patchOnly[0];
    }
    const ranked = result.assets
      .map((asset) => ({ asset, score: deterministicScore(asset, query, intent, sensitive) }))
      .filter((entry) => entry.score >= 0.42)
      .sort((a, b) => b.score - a.score);
    if (!ranked.length) {
      await budget.release(patchReservation);
      return { asset: null, reason: "coverr_rejected" };
    }
    return {
      asset: {
        ...ranked[0].asset,
        relevance: Number(ranked[0].score.toFixed(3)),
        coverr_patch_reservation: patchReservation,
      },
      reason: "coverr_selected",
    };
  }

  async function trackSelected(asset) {
    const reservation = Number(asset?.coverr_patch_reservation);
    if (!env.COVERR_API_KEY || !asset?.id || !Number.isFinite(reservation)) return false;
    try {
      const url = new URL(`https://api.coverr.co/videos/${encodeURIComponent(asset.id)}/stats/downloads`);
      await fetchImpl(url, {
        method: "PATCH",
        headers: { "x-api-key": env.COVERR_API_KEY },
        signal: AbortSignal.timeout(12_000),
      });
      return true;
    } catch {
      // The request still counts toward the provider budget even if it fails.
      return false;
    }
  }

  async function releaseUnselected(asset) {
    await budget.release(Number(asset?.coverr_patch_reservation));
  }

  return { choose, trackSelected, releaseUnselected };
}

