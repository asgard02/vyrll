/**
 * Montage-auto policy is intentionally independent from detectMoments().
 * Everything here uses a clip-relative timeline.
 */
export const MONTAGE_AUTO_VERSION = 1;
export const DEFAULT_MONTAGE_AUTO = Object.freeze({
  enabled: false,
  intensity: "light",
  version: MONTAGE_AUTO_VERSION,
});

export function montageAutoGloballyEnabled(env = process.env) {
  return ["1", "true", "on", "active"].includes(
    String(env.MONTAGE_AUTO || "").trim().toLowerCase()
  );
}

export function normalizeMontageAuto(value, enabled = montageAutoGloballyEnabled()) {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  return {
    enabled: enabled && raw.enabled === true,
    intensity: raw.intensity === "dynamic" ? "dynamic" : "light",
    version: MONTAGE_AUTO_VERSION,
  };
}

function numberOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function wordText(word) {
  return String(word?.word ?? word?.text ?? "").trim();
}

const STRONG_WORDS = new Set([
  "jamais", "aucun", "rien", "impossible", "vraiment", "incroyable", "énorme", "meilleur", "pire",
  "never", "nothing", "impossible", "insane", "huge", "best", "worst", "secret", "warning",
]);

function isStrongWord(text) {
  const normalized = text.toLocaleLowerCase("fr-FR").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}%!?]+$/gu, "");
  return /\d/.test(normalized) || STRONG_WORDS.has(normalized) || /[!?]$/.test(text);
}

function clipWords(transcription, start, end) {
  const words = Array.isArray(transcription?.words) ? transcription.words : [];
  return words
    .map((word) => ({
      text: wordText(word),
      start: numberOr(word?.start, -1) - start,
      end: numberOr(word?.end, -1) - start,
    }))
    .filter((word) => word.text && word.end > 0 && word.start < end - start)
    .map((word) => ({ ...word, start: Math.max(0, word.start), end: Math.min(end - start, word.end) }));
}

function boundedEvent(start, end, duration, type, factor) {
  const a = Math.max(0, Math.min(duration - 0.08, start));
  const b = Math.max(a + 0.08, Math.min(duration, end));
  return { type, start: Number(a.toFixed(3)), end: Number(b.toFixed(3)), factor };
}

/** Deterministic, cheap cue scheduler used even when the optional LLM is unavailable. */
export function buildDeterministicMontagePlan({ transcription, start, end, intensity = "light" }) {
  const duration = Math.max(0, numberOr(end, 0) - numberOr(start, 0));
  const words = clipWords(transcription, start, end);
  const events = [];
  const minGap = 1.5;
  const maxInterval = intensity === "dynamic" ? 3.5 : 4.6;
  let last = -minGap;

  for (let i = 0; i < words.length; i += 1) {
    const word = words[i];
    if (!isStrongWord(word.text) || word.start - last < minGap) continue;
    const factor = /\d/.test(word.text) ? 1.16 : 1.13;
    events.push(boundedEvent(word.start, Math.min(duration, word.end + 0.14), duration, "punch", factor));
    last = word.start;
  }

  // A quiet talking-head clip still changes framing regularly. Avoid first two seconds and final punchline.
  for (let t = 2.2; t < Math.max(2.2, duration - 2.2); t += maxInterval) {
    if (events.some((event) => Math.abs(event.start - t) < minGap)) continue;
    events.push(boundedEvent(t, t + (intensity === "dynamic" ? 2.4 : 3.1), duration, "slow", 1.08));
    last = t;
  }

  events.sort((a, b) => a.start - b.start);
  const deduped = [];
  for (const event of events) {
    if (!deduped.length || event.start - deduped[deduped.length - 1].start >= minGap) deduped.push(event);
  }
  return {
    version: MONTAGE_AUTO_VERSION,
    enabled: true,
    intensity: intensity === "dynamic" ? "dynamic" : "light",
    duration: Number(duration.toFixed(3)),
    zooms: deduped,
    sfx: [],
    broll: [],
    hook: null,
    keywords: [],
  };
}

const SENSITIVE_INTENT_TERMS = [
  "arnaque", "escroquerie", "fraude", "drogue", "maladie", "cancer", "violence",
  "agression", "meurtre", "politique", "election", "guerre", "scam", "fraud", "drug",
  "disease", "illness", "violence", "murder", "politics", "election", "war",
];

export function isSensitiveMontageIntent(value, explicit = false) {
  if (explicit === true) return true;
  const text = String(value || "").toLocaleLowerCase("fr-FR");
  return SENSITIVE_INTENT_TERMS.some((term) => text.includes(term));
}

/** Maximum only: the planner and vision gate may legitimately return fewer or zero. */
export function maxBrollInserts(duration, intensity) {
  const seconds = Math.max(0, numberOr(duration, 0));
  if (seconds < 5.5) return 0;
  const perThirtySeconds = intensity === "dynamic" ? 4 : 2;
  return Math.max(1, Math.ceil((seconds / 30) * perThirtySeconds));
}

export function sanitizeMontageModelPlan(value, duration, intensity) {
  const raw = value && typeof value === "object" && !Array.isArray(value) ? value : {};
  const cleanQuery = (value) => String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
  const keywords = Array.isArray(raw.keywords)
    ? raw.keywords.map(cleanQuery).filter((v) => /^[a-z0-9 -]{2,64}$/.test(v)).slice(0, 4)
    : [];
  const hook = String(raw.hook || "").replace(/\s+/g, " ").trim();
  const hookWords = hook.split(" ").filter(Boolean);
  const safeHook = hook && hookWords.length >= 3 && hookWords.length <= 8 ? hook.slice(0, 90) : null;
  const limit = maxBrollInserts(duration, intensity);
  const candidates = (Array.isArray(raw.broll) ? raw.broll : [])
    .map((item) => {
      const keyword = cleanQuery(item?.scene_query ?? item?.keyword);
      const intent = String(item?.intent || "").replace(/\s+/g, " ").trim().slice(0, 240);
      const chapterStart = Math.max(0, numberOr(item?.chapter_start, 0));
      const chapterEnd = Math.min(duration, numberOr(item?.chapter_end, duration));
      const requestedStart = numberOr(item?.start, -1);
      const requestedEnd = numberOr(item?.end, -1);
      const relevance = numberOr(item?.relevance, 0);
      if (!/^[a-z0-9 -]{2,64}$/.test(keyword) || !(chapterEnd > chapterStart)) return null;
      if (!(requestedEnd > requestedStart) || relevance < 0.75) return null;
      const start = Math.max(2, chapterStart, requestedStart);
      const end = Math.min(duration - 1.5, chapterEnd, start + Math.min(4, requestedEnd - requestedStart));
      if (end - start < 2) return null;
      return {
        keyword,
        scene_query: keyword,
        intent,
        sensitive: isSensitiveMontageIntent(intent, item?.sensitive),
        chapter_start: Number(chapterStart.toFixed(3)),
        chapter_end: Number(chapterEnd.toFixed(3)),
        start: Number(start.toFixed(3)),
        end: Number(end.toFixed(3)),
        relevance: Number(Math.min(1, relevance).toFixed(3)),
        mode: "full",
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.start - b.start);
  const broll = [];
  for (const item of candidates) {
    if (broll.length >= limit) break;
    if (broll.length && item.start < broll[broll.length - 1].end) continue;
    broll.push(item);
  }
  const mergedKeywords = [...new Set([...keywords, ...broll.map((item) => item.keyword)])].slice(0, 4);
  return { hook: safeHook, keywords: mergedKeywords, broll };
}
