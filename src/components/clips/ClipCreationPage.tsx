"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Clapperboard,
  FileVideo,
  Loader2,
  Play,
  Sparkles,
  X,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { ClipLookFields, SUBTITLE_PREVIEW_WORD_COUNT, type DurationRangeOption, type LookTab } from "@/components/clips/ClipLookFields";
import { APP_PLANS_HREF } from "@/lib/app-hrefs";
import { creditsForAutoMode, creditsForLongAuto } from "@/lib/clip-credits";
import { AUTO_HARD_MAX_SOURCE_SEC } from "@/lib/clip-manual-range";
import { getCreditsStatus, creditsLimitForPlan, formatBillingDuration } from "@/lib/plan";
import { useProfile } from "@/lib/profile-context";
import { DEFAULT_TITLE_STYLE, type TitleStyleId } from "@/lib/title-styles";
import {
  canonicalizeVideoUrlForClips,
  extractVideoId,
  getYouTubeThumbnailUrl,
  isValidVideoUrl,
} from "@/lib/youtube";
import { setPendingClipUpload, setPendingClipUrl } from "@/lib/pending-clip-url";
import { isWholeUploadDuration, UPLOAD_CLIP_RANGE } from "@/lib/clips/upload";
import { cn } from "@/lib/utils";

const DURATION_RANGES: DurationRangeOption[] = [
  { value: "15-30", min: 15, max: 30 },
  { value: "30-60", min: 30, max: 60 },
  { value: "60-90", min: 60, max: 90 },
  { value: "90-120", min: 90, max: 120 },
];

type CreationSource =
  | { kind: "url"; url: string }
  | { kind: "upload"; uploadId: string; filename: string; durationSeconds: number };

export function parseCreationSource(params: URLSearchParams): CreationSource | null {
  const url = params.get("url")?.trim();
  if (url && isValidVideoUrl(url)) return { kind: "url", url };
  const uploadId = params.get("upload_id")?.trim();
  if (!uploadId) return null;
  return {
    kind: "upload",
    uploadId,
    filename: params.get("filename")?.trim() || "video.mp4",
    durationSeconds: Number(params.get("duration")) || 0,
  };
}

function formatVideoDurationLabel(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return "—";
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h} h ${String(m).padStart(2, "0")}`;
  if (m > 0) return s > 0 ? `${m} min ${s} s` : `${m} min`;
  return `${s} s`;
}

function CameraArtwork({ single = false }: { single?: boolean }) {
  return (
    <div className="relative h-full w-full overflow-hidden bg-[linear-gradient(135deg,#2d2434,#8f7189_48%,#211b26)]" aria-hidden>
      <span className={cn("absolute bottom-0 h-[70%] w-[36%] rounded-t-[48%] bg-[linear-gradient(#dab79f_0_28%,#38313c_29%)]", single ? "left-[32%]" : "left-[8%]")} />
      {!single ? <span className="absolute right-[8%] bottom-0 h-[61%] w-[36%] rounded-t-[48%] bg-[linear-gradient(#ce9b81_0_25%,#4b3745_26%)]" /> : null}
    </div>
  );
}

function CameraExampleDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useTranslations("dashboard.creation.camera");
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-foreground/45 p-4 backdrop-blur-sm"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section role="dialog" aria-modal="true" aria-labelledby="camera-example-title" className="w-full max-w-2xl rounded-3xl border border-border bg-card p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="camera-example-title" className="text-lg font-semibold tracking-tight text-foreground">{t("exampleTitle")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">{t("exampleIntro")}</p>
          </div>
          <button type="button" onClick={onClose} aria-label={t("close")} className="rounded-full p-2 text-muted-foreground hover:bg-muted hover:text-foreground"><X className="size-5" /></button>
        </div>
        <div className="mt-5 grid grid-cols-2 gap-3">
          {(["before", "after"] as const).map((kind) => (
            <div key={kind}>
              <div className="relative aspect-[9/12] overflow-hidden rounded-xl sm:aspect-video">
                <CameraArtwork single={kind === "before"} />
                <span className="absolute top-2 left-2 rounded-md bg-black/65 px-2 py-1 text-[10px] font-medium text-white">{t(kind)}</span>
                <span className="absolute right-[8%] bottom-[12%] left-[8%] text-center text-xs font-black text-white [text-shadow:1px_1px_0_#000,-1px_-1px_0_#000]">{t("sampleQuote")}</span>
              </div>
              <p className="mt-2 text-xs text-muted-foreground">{t(`${kind}Description`)}</p>
            </div>
          ))}
        </div>
        <div className="mt-5">
          <div className="mb-2 flex justify-between text-xs"><strong className="text-foreground">{t("timelineTitle")}</strong><span className="text-muted-foreground">{t("timelineDuration")}</span></div>
          <div className="flex h-8 overflow-hidden rounded-lg text-center text-[10px] font-medium text-white">
            <span className="flex w-[25%] items-center justify-center bg-violet-600">{t("wide")}</span>
            <span className="flex w-[19%] items-center justify-center bg-rose-500">{t("guest")}</span>
            <span className="flex w-[28%] items-center justify-center bg-violet-600">{t("host")}</span>
            <span className="flex flex-1 items-center justify-center bg-rose-500">{t("guest")}</span>
          </div>
        </div>
        <p className="mt-4 rounded-xl bg-muted px-3 py-2.5 text-xs leading-relaxed text-muted-foreground"><strong className="text-foreground">{t("importantLabel")}</strong> {t("important")}</p>
      </section>
    </div>
  );
}

export function ClipCreationPage({ source }: { source: CreationSource }) {
  const router = useRouter();
  const t = useTranslations("dashboard");
  const tc = useTranslations("dashboard.creation");
  const { profile } = useProfile();
  const [durationRange, setDurationRange] = useState("60-90");
  const [format, setFormat] = useState<"9:16" | "1:1">("9:16");
  const [streamGaming, setStreamGaming] = useState(false);
  const [subtitleStyle, setSubtitleStyle] = useState("impact");
  const [titleStyle, setTitleStyle] = useState<TitleStyleId>(DEFAULT_TITLE_STYLE);
  const [lookTab, setLookTab] = useState<LookTab>("subtitles");
  const [subtitlePreviewWordIdx, setSubtitlePreviewWordIdx] = useState(0);
  const [cameraEnabled, setCameraEnabled] = useState(true);
  const [exampleOpen, setExampleOpen] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<"idle" | "loading" | "error">("idle");
  const [submitError, setSubmitError] = useState("");
  const [estimatedDurationSec, setEstimatedDurationSec] = useState<number | null>(source.kind === "upload" ? source.durationSeconds : null);
  const [estimatedLongAuto, setEstimatedLongAuto] = useState(false);
  const [estimatedTooLong, setEstimatedTooLong] = useState(false);
  const [estimatedLoading, setEstimatedLoading] = useState(source.kind === "url");
  const [estimatedError, setEstimatedError] = useState("");
  const [sourceTitle, setSourceTitle] = useState<string | null>(null);
  const [remoteSourceThumb, setRemoteSourceThumb] = useState<string | null>(null);
  const [sourceTitleLoading, setSourceTitleLoading] = useState(source.kind === "url");

  const availableWindowSec = estimatedDurationSec ?? 0;
  const isDurationDisabled = (range: DurationRangeOption) => availableWindowSec > 0 && range.min >= availableWindowSec;
  const wholeUpload = source.kind === "upload" && isWholeUploadDuration(source.durationSeconds);
  const currentRange = source.kind === "upload"
    ? UPLOAD_CLIP_RANGE
    : DURATION_RANGES.find((range) => range.value === durationRange) ?? DURATION_RANGES[1];
  const sourceTooLong = source.kind === "url" && (estimatedTooLong || (estimatedDurationSec != null && estimatedDurationSec > AUTO_HARD_MAX_SOURCE_SEC));
  const estimatedCredits = useMemo(() => {
    if (!estimatedDurationSec || estimatedDurationSec <= 0) return null;
    return estimatedLongAuto
      ? creditsForLongAuto({ sourceDurationSec: estimatedDurationSec, durationMaxSec: currentRange.max, plan: profile?.plan })
      : creditsForAutoMode(estimatedDurationSec);
  }, [currentRange.max, estimatedDurationSec, estimatedLongAuto, profile?.plan]);
  const limit = profile?.credits_limit ?? creditsLimitForPlan(profile?.plan);
  const used = profile?.credits_used ?? 0;
  const quotaExhausted = getCreditsStatus(used, limit) === "exhausted";
  const insufficientCredits = limit > 0 && limit !== -1 && (estimatedCredits ?? 0) > 0 && used + (estimatedCredits ?? 0) > limit;
  const sourceMissing = source.kind === "url" && !estimatedLoading && !sourceTitleLoading && !sourceTitle?.trim() && (!!estimatedError || !estimatedDurationSec || estimatedDurationSec <= 0);
  const submitDisabled = quotaExhausted || insufficientCredits || estimatedLoading || sourceTooLong || sourceMissing;

  useEffect(() => {
    if (lookTab !== "subtitles") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => setSubtitlePreviewWordIdx((index) => (index + 1) % SUBTITLE_PREVIEW_WORD_COUNT), 700);
    return () => window.clearInterval(timer);
  }, [lookTab]);

  useEffect(() => {
    if (source.kind !== "url") return;
    const canonical = canonicalizeVideoUrlForClips(source.url) ?? source.url;
    const abort = new AbortController();
    const timeout = window.setTimeout(() => abort.abort(), 15_000);
    const params = new URLSearchParams({ url: canonical });
    fetch(`/api/clips/estimate-duration?${params}`, { signal: abort.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok) throw new Error(typeof data?.error === "string" ? data.error : "duration");
        const duration = typeof data?.duration === "number" ? data.duration : 0;
        setEstimatedDurationSec(Math.round(duration));
        setEstimatedLongAuto(Boolean(data?.long_auto));
        setEstimatedTooLong(Boolean(data?.too_long));
      })
      .catch(() => setEstimatedError(t("errors.durationUnavailable")))
      .finally(() => { window.clearTimeout(timeout); setEstimatedLoading(false); });
    return () => { window.clearTimeout(timeout); abort.abort(); };
  }, [source, t]);

  useEffect(() => {
    if (source.kind !== "url") return;
    const canonical = canonicalizeVideoUrlForClips(source.url) ?? source.url;
    const videoId = extractVideoId(canonical);
    const abort = new AbortController();
    const params = new URLSearchParams({ url: canonical });
    fetch(`/api/clips/video-meta?${params}`, { signal: abort.signal })
      .then(async (response) => {
        const data = await response.json().catch(() => null);
        if (!response.ok) return;
        if (typeof data?.video_title === "string" && data.video_title.trim()) setSourceTitle(data.video_title.trim());
        if (!videoId && typeof data?.channel_thumbnail_url === "string" && data.channel_thumbnail_url.startsWith("http")) setRemoteSourceThumb(data.channel_thumbnail_url);
      })
      .catch(() => undefined)
      .finally(() => setSourceTitleLoading(false));
    return () => abort.abort();
  }, [source]);

  const changeSource = () => {
    if (source.kind === "url") setPendingClipUrl(source.url);
    else setPendingClipUpload({ upload_id: source.uploadId, duration_seconds: source.durationSeconds, filename: source.filename });
    router.push("/dashboard?edit=1");
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (submitDisabled) return;
    setSubmitError("");
    setSubmitStatus("loading");
    try {
      const payload: Record<string, unknown> = {
        duration_min: currentRange.min,
        duration_max: currentRange.max,
        format,
        style: subtitleStyle,
        hook_style: titleStyle,
        mode: "auto",
        ...(streamGaming && format === "9:16" ? { content_family: "stream" } : {}),
      };
      if (source.kind === "url") payload.url = source.url;
      else { payload.upload_id = source.uploadId; payload.filename = source.filename; }
      const response = await fetch("/api/clips/start", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || t("errors.generic"));
      router.push(`/clips/projet/${data.jobId}`);
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : t("errors.network"));
      setSubmitStatus("error");
    }
  };

  const title = source.kind === "upload" ? source.filename : sourceTitle;
  const submitLabel = wholeUpload
    ? t("actions.generateWholeVideo")
    : source.kind === "upload" ? t("actions.findUploadMoments") : tc("findMoments");
  const sourceLabel = source.kind === "upload" ? tc("sourceUpload") : `YouTube · ${estimatedDurationSec ? formatVideoDurationLabel(estimatedDurationSec) : tc("sourceLoading")}`;
  const sourceThumb = source.kind === "url"
    ? (() => {
        const videoId = extractVideoId(canonicalizeVideoUrlForClips(source.url) ?? source.url);
        return videoId ? getYouTubeThumbnailUrl(videoId, "hqdefault") : remoteSourceThumb;
      })()
    : null;

  return (
    <form onSubmit={handleSubmit} className="mx-auto w-full max-w-6xl px-4 py-6 pb-12 sm:px-7 sm:py-9 lg:px-10">
      <button type="button" onClick={changeSource} className="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground"><ArrowLeft className="size-4" />{tc("back")}</button>
      <div className="mt-7 flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-3xl font-semibold tracking-[-0.035em] text-foreground sm:text-4xl">{tc(wholeUpload ? "wholeTitle" : "title")}</h1>
          <p className="mt-2 text-sm text-muted-foreground sm:text-base">{tc(wholeUpload ? "wholeSubtitle" : "subtitle")}</p>
        </div>
        <ol className="flex items-center gap-2 text-xs text-muted-foreground" aria-label={tc("stepsAria")}>
          <li className="font-semibold text-foreground">{tc("stepSettings")}</li>
          <ChevronRight className="size-3" />
          {wholeUpload ? <li>{tc("stepWholeVideo")}</li> : <>
            <li>{tc("stepMoments")}</li>
            <ChevronRight className="size-3" />
            <li>{tc("stepClips")}</li>
          </>}
        </ol>
      </div>

      <section className="mt-6 flex items-center gap-3 rounded-2xl border border-border bg-card p-3 sm:p-4">
        {sourceThumb ? <img src={sourceThumb} alt="" className="h-12 w-20 rounded-lg object-cover ring-1 ring-border" /> : <span className="flex h-12 w-20 items-center justify-center rounded-lg bg-muted text-muted-foreground"><FileVideo className="size-5" /></span>}
        <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-foreground">{sourceTitleLoading ? tc("sourceLoading") : title || tc("sourceUntitled")}</p><p className="mt-1 text-xs text-muted-foreground">{sourceLabel}</p></div>
        <button type="button" onClick={changeSource} className="shrink-0 rounded-lg border border-border px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">{tc("changeSource")}</button>
      </section>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,360px)]">
        <div className="space-y-5">
          <section className="rounded-2xl border border-border bg-card p-4 sm:p-5"><ClipLookFields lookTab={lookTab} onLookTabChange={setLookTab} subtitleStyle={subtitleStyle} onSubtitleStyleChange={setSubtitleStyle} subtitlePreviewWordIdx={subtitlePreviewWordIdx} titleStyle={titleStyle} onTitleStyleChange={setTitleStyle} showDuration={source.kind === "url"} durationRanges={DURATION_RANGES} durationRange={durationRange} onDurationRangeChange={setDurationRange} isDurationDisabled={isDurationDisabled} format={format} onFormatChange={(next) => { setFormat(next); if (next !== "9:16") setStreamGaming(false); }} streamGaming={streamGaming} onStreamGamingChange={setStreamGaming} quotaExhausted={quotaExhausted} /></section>

          <section className="overflow-hidden rounded-2xl border border-violet-500/25 bg-card">
            <div className="flex gap-3 bg-violet-500/8 p-4 sm:p-5"><span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-card text-violet-600 shadow-sm dark:text-violet-300"><Sparkles className="size-4" /></span><div className="min-w-0 flex-1"><h2 className="font-semibold tracking-tight text-foreground">{tc("camera.title")}</h2><p className="mt-1 text-sm leading-snug text-muted-foreground">{tc("camera.lead")}</p></div><label className="relative mt-1 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center"><input type="checkbox" checked={cameraEnabled} onChange={(event) => setCameraEnabled(event.target.checked)} className="peer sr-only" aria-label={tc("camera.toggleAria")} /><span className="absolute inset-0 rounded-full bg-muted transition-colors peer-checked:bg-violet-600" /><span className="absolute left-1 size-4 rounded-full bg-white transition-transform peer-checked:translate-x-5" /></label></div>
            <div className="px-4 pb-4 sm:px-5 sm:pb-5"><p className="text-sm leading-relaxed text-muted-foreground">{tc("camera.explainer")}</p><button type="button" onClick={() => setExampleOpen(true)} className="mt-3 inline-flex items-center gap-2 text-sm font-semibold text-primary hover:opacity-80"><Play className="size-3.5 fill-current" />{tc("camera.example")}</button><div className="mt-4 grid grid-cols-[1fr_auto_1fr_auto_1fr] items-center gap-2" aria-hidden><div className="relative h-12 overflow-hidden rounded-lg"><CameraArtwork /><span className="absolute top-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[9px] text-white">{tc("camera.wide")}</span></div><ArrowRight className="size-3 text-muted-foreground" /><div className="relative h-12 overflow-hidden rounded-lg"><CameraArtwork /><span className="absolute top-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[9px] text-white">{tc("camera.guest")}</span></div><ArrowRight className="size-3 text-muted-foreground" /><div className="relative h-12 overflow-hidden rounded-lg"><CameraArtwork /><span className="absolute top-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[9px] text-white">{tc("camera.host")}</span></div></div><p className="mt-3 text-xs leading-relaxed text-muted-foreground">{tc("camera.notConnected")}</p></div>
          </section>
        </div>

        <aside className="lg:sticky lg:top-5 lg:self-start"><section className="rounded-2xl border border-border bg-card p-4 sm:p-5"><div className="flex items-center justify-between"><h2 className="font-semibold tracking-tight text-foreground">{tc("preview.title")}</h2><span className="rounded-full bg-muted px-2 py-1 text-[10px] font-medium text-muted-foreground">{tc("preview.mock")}</span></div><div className={cn("relative mt-4 aspect-[9/12] overflow-hidden rounded-xl bg-muted sm:aspect-video lg:aspect-[9/12]", format === "1:1" && "aspect-square sm:aspect-square lg:aspect-square")}><CameraArtwork single={!cameraEnabled} /><span className="absolute top-3 left-3 rounded-md bg-black/60 px-2 py-1 text-[10px] text-white">{format}</span><span className="absolute right-[9%] bottom-[16%] left-[9%] text-center text-base font-black leading-tight text-white [text-shadow:2px_2px_0_#000,-1px_-1px_0_#000]">{lookTab === "titles" ? tc("preview.titleText") : tc("preview.captionText")}</span></div><div className="mt-4 flex gap-2 text-xs leading-relaxed text-muted-foreground"><span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Check className="size-3" /></span><p>{tc("preview.description")}</p></div></section>
          <div className="mt-4 rounded-2xl border border-border bg-card p-4">{!wholeUpload && <p className="text-xs leading-relaxed text-muted-foreground">{tc("nextHint")}</p>}{(sourceTooLong || sourceMissing || insufficientCredits || quotaExhausted || submitError) && <div className="mt-3 flex gap-2 rounded-xl bg-destructive/10 p-3 text-xs leading-relaxed text-destructive" role="alert"><AlertTriangle className="mt-0.5 size-4 shrink-0" /><span>{submitError || (sourceTooLong ? t("clipMode.twitchTooLongBannerBody") : sourceMissing ? t("source.notFound") : quotaExhausted ? t("errors.quotaExhausted") : t("errors.insufficientCredits", { needed: formatBillingDuration(estimatedCredits ?? 0), remaining: formatBillingDuration(Math.max(0, limit - used)) }))}</span></div>}{insufficientCredits && <Link href={APP_PLANS_HREF} className="mt-2 inline-block text-xs font-semibold text-primary hover:underline">{t("errors.insufficientCreditsUpgrade")}</Link>}<button type="submit" disabled={submitDisabled || submitStatus === "loading"} className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50">{submitStatus === "loading" ? <Loader2 className="size-4 animate-spin" /> : <Clapperboard className="size-4" />}{submitStatus === "loading" ? t("submit.generating") : submitLabel}<ArrowRight className="size-4" /></button>{source.kind === "url" && <p className="mt-3 text-center text-[11px] leading-relaxed text-muted-foreground">{tc("noRenderYet")}</p>}</div>
        </aside>
      </div>
      <CameraExampleDialog open={exampleOpen} onClose={() => setExampleOpen(false)} />
    </form>
  );
}
