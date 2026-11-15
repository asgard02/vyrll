"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Play } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { formatCreditCount } from "@/lib/plan";
import type { JobEtapeMoment } from "@/lib/clips/job-etape";
import {
  canCheckMoment,
  choiceCountdownMs,
  choiceCountdownUrgent,
  choiceLaunchKind,
  defaultMomentIndexes,
  formatChoiceRemain,
  momentCheckCap,
  momentScore100,
  nextCheckedMoments,
  pauseRenderStarted,
  pauseTimestampFromResponse,
} from "@/lib/clips/moments-choice";
import { InfoHint } from "@/components/ui/InfoHint";
import { youtubeMomentEmbedUrl } from "@/lib/youtube";
import { renderStartLine } from "@/lib/clips/render-start";
import {
  DEFAULT_MONTAGE_AUTO,
  type MontageAutoIntensity,
} from "@/lib/clips/montage-auto";

type SortMode = "score" | "order";

type MomentsChoiceProps = {
  jobId: string;
  videoUrl: string;
  moments: JobEtapeMoment[];
  clipsDemandes: number | null;
  plan: string | null;
  readyAt: string | null;
  pausedAt: string | null;
  billedMinutes: number | null;
  creditsLimit: number | null;
  creditsUsed: number | null;
  onArm?: () => void;
  onFail?: () => void;
};

const PILL =
  "inline-flex h-10 items-center justify-center rounded-full px-4 text-[14px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50";

function formatSpan(debut: number, fin: number): string {
  const sec = Math.max(0, Math.round(fin - debut));
  const mins = Math.floor(sec / 60);
  const rest = sec % 60;
  if (mins <= 0) return `${rest}s`;
  return `${mins}:${String(rest).padStart(2, "0")}`;
}

function LaunchLine({
  remaining,
  paused,
}: {
  remaining: number | null;
  paused: boolean;
}) {
  const t = useTranslations("clipProject.moments");
  const kind = choiceLaunchKind(remaining, paused);
  if (kind == null) return null;
  const urgent = choiceCountdownUrgent(remaining, paused);
  const className = `text-[15px] font-medium leading-snug tabular-nums ${
    urgent ? "text-[#c2410c]" : "text-foreground"
  }`;
  switch (kind) {
    case "choosing":
      return <p className={className}>{t("countdownPaused")}</p>;
    case "due":
      return <p className={className}>{t("launching")}</p>;
    case "countdown":
      return (
        <p className={className}>
          {t("autoLaunchIn", { time: formatChoiceRemain(remaining ?? 0) })}
        </p>
      );
    default: {
      const unreachable: never = kind;
      return unreachable;
    }
  }
}

export function MomentsChoice({
  jobId,
  videoUrl,
  moments,
  clipsDemandes,
  plan,
  readyAt,
  pausedAt,
  billedMinutes,
  creditsLimit,
  creditsUsed,
  onArm,
  onFail,
}: MomentsChoiceProps) {
  const t = useTranslations("clipProject.moments");
  const locale = useLocale();
  const quota = momentCheckCap(clipsDemandes);
  const [checked, setChecked] = useState<Set<number>>(() => new Set(defaultMomentIndexes(
    moments.map((moment) => moment.score),
    clipsDemandes
  )));
  const [sort, setSort] = useState<SortMode>("score");
  const [preview, setPreview] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [montageAuto, setMontageAuto] = useState(DEFAULT_MONTAGE_AUTO.enabled);
  const [montageIntensity, setMontageIntensity] = useState<MontageAutoIntensity>(
    DEFAULT_MONTAGE_AUTO.intensity
  );
  const [now, setNow] = useState(() => Date.now());
  const [frozenAt, setFrozenAt] = useState<string | null>(pausedAt);
  const pauseSent = useRef(Boolean(pausedAt));

  useEffect(() => {
    if (frozenAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [frozenAt]);

  const order = useMemo(() => {
    const indexes = moments.map((_, index) => index);
    if (sort === "order") {
      indexes.sort((a, b) => moments[a].debut - moments[b].debut || a - b);
      return indexes;
    }
    indexes.sort((a, b) => moments[b].score - moments[a].score || a - b);
    return indexes;
  }, [moments, sort]);
  const recommendedIndexes = useMemo(() => new Set(
    moments
      .map((moment, index) => ({ score: momentScore100(moment.score), index }))
      .sort((a, b) => b.score - a.score || a.index - b.index)
      .slice(0, 3)
      .map(({ index }) => index)
  ), [moments]);
  const hasSections = moments.length >= 4;
  const bestMomentIndexes = order.filter((index) => recommendedIndexes.has(index));
  const otherMomentIndexes = order.filter((index) => !recommendedIndexes.has(index));

  const remaining =
    readyAt == null
      ? null
      : choiceCountdownMs(readyAt, now, frozenAt);
  const maxReached = quota != null && checked.size >= quota;
  const costLabel =
    billedMinutes == null ? null : formatCreditCount(billedMinutes, locale);
  const remainingAfterCost =
    billedMinutes != null && creditsLimit != null && creditsUsed != null
      ? Math.max(0, creditsLimit - creditsUsed - billedMinutes)
      : null;
  const costText = costLabel == null
    ? null
    : remainingAfterCost == null
      ? t("cost", { cost: costLabel })
      : t("costWithRemaining", {
          cost: costLabel,
          remaining: formatCreditCount(remainingAfterCost, locale),
        });
  const selectedDuration = Math.max(0, Math.round(
    [...checked].reduce((total, index) => total + (moments[index].fin - moments[index].debut), 0)
  ));
  const selectionText = t("selectedDuration", {
    count: checked.size,
    duration: selectedDuration,
  });

  const touch = () => {
    if (pauseSent.current) return;
    pauseSent.current = true;
    void (async () => {
      try {
        const res = await fetch(`/api/clips/${jobId}/moments/en-cours`, { method: "POST" });
        const body = await res.json().catch(() => null);
        if (pauseRenderStarted(res.status, body)) {
          setError(t("rendering"));
          pauseSent.current = false;
          return;
        }
        const at = pauseTimestampFromResponse(res.ok, body);
        if (!at) {
          pauseSent.current = false;
          return;
        }
        setFrozenAt(at);
      } catch {
        pauseSent.current = false;
      }
    })();
  };

  const toggle = (index: number) => {
    touch();
    setChecked((prev) => nextCheckedMoments(prev, index, quota));
  };

  const generate = async () => {
    if (submitting || checked.size === 0) return;
    const startedAt = Date.now();
    console.log(renderStartLine(jobId, "click", startedAt, startedAt));
    onArm?.();
    setSubmitting(true);
    setError(null);
    const momentsBody = order
      .filter((index) => checked.has(index))
      .map((index) => ({ debut: moments[index].debut, fin: moments[index].fin }));
    try {
      const res = await fetch(`/api/clips/${jobId}/moments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          moments: momentsBody,
          renderStartedAt: startedAt,
          montage_auto: {
            enabled: montageAuto,
            intensity: montageIntensity,
            version: 1,
          },
        }),
      });
      if (!res.ok) {
        setError(t("error"));
        setSubmitting(false);
        onFail?.();
      }
    } catch {
      setError(t("error"));
      setSubmitting(false);
      onFail?.();
    }
  };

  const renderMoment = (index: number) => {
    const moment = moments[index];
    const score = momentScore100(moment.score);
    const high = score >= 80;
    const embed = youtubeMomentEmbedUrl(videoUrl, moment.debut);
    const on = checked.has(index);
    const open = canCheckMoment(checked.size, on, quota);
    return (
      <li
        key={`${moment.debut}-${moment.fin}-${index}`}
        className={`rounded-2xl border bg-background p-4 transition-colors md:flex md:items-center md:gap-4 md:py-3 ${
          on ? "border-primary bg-primary/5 ring-1 ring-primary/20" : "border-border"
        }`}
      >
        <label className={`flex min-w-0 flex-1 items-start gap-3 md:items-center ${open ? "cursor-pointer" : "cursor-default"}`}>
          <input
            type="checkbox"
            checked={on}
            disabled={!open}
            onChange={() => toggle(index)}
            className="mt-1 size-4 shrink-0 accent-primary disabled:cursor-not-allowed md:mt-0"
          />
          <span className="min-w-0 flex-1">
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate text-[15px] font-medium text-foreground">
                {moment.titre.trim() || t("untitled")}
              </span>
            </span>
            <span className="mt-0.5 block text-[13px] text-muted-foreground">
              {formatSpan(moment.debut, moment.fin)}
              {moment.pourquoi.trim() ? ` · ${moment.pourquoi.trim()}` : ""}
            </span>
          </span>
        </label>
        <div className="mt-3 flex items-center justify-end gap-2 md:mt-0">
          <div className="flex items-center gap-1">
            <span
              className={`inline-flex h-7 min-w-9 items-center justify-center rounded-full px-2 text-[12px] font-medium tabular-nums ${
                high ? "bg-[#6d28d9] text-white" : "bg-muted text-foreground"
              }`}
            >
              {score}
            </span>
            {recommendedIndexes.has(index) ? <span className="text-[12px] font-medium text-primary">{t("scoreTop")}</span> : null}
            {score >= 60 && score < 80 ? <span className="text-[12px] font-medium text-muted-foreground">{t("scorePotential")}</span> : null}
            <InfoHint label={t("scoreTooltip")} className="-ml-0.5">
              {t("scoreTooltip")}
            </InfoHint>
          </div>
          {embed ? (
            <button
              type="button"
              aria-label={t("play")}
              onClick={() => setPreview(embed)}
              className="inline-flex size-9 items-center justify-center rounded-full border border-border text-foreground hover:bg-muted"
            >
              <Play className="size-3.5" />
            </button>
          ) : null}
        </div>
      </li>
    );
  };

  return (
    <div className="pb-48 sm:pb-40">
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h1 className="text-[22px] font-medium tracking-tight text-foreground">{t("title")}</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSort("score")}
            className={`${PILL} border ${sort === "score" ? "border-foreground bg-foreground text-background" : "border-border bg-background text-foreground"}`}
          >
            {t("score")}
          </button>
          <button
            type="button"
            onClick={() => setSort("order")}
            className={`${PILL} border ${sort === "order" ? "border-foreground bg-foreground text-background" : "border-border bg-background text-foreground"}`}
          >
            {t("videoOrder")}
          </button>
          {!maxReached ? (
            <button
              type="button"
              onClick={() => {
                touch();
                setChecked(new Set(defaultMomentIndexes(
                  moments.map((moment) => moment.score),
                  clipsDemandes
                )));
              }}
              className={`${PILL} border border-border bg-background text-foreground`}
            >
              {t("checkAll")}
            </button>
          ) : null}
          <button type="button" onClick={() => { touch(); setChecked(new Set()); }} className={`${PILL} border border-border bg-background text-foreground`}>
            {t("uncheckAll")}
          </button>
        </div>
      </div>

      {maxReached && quota != null ? (
        <p className="-mt-2 mb-5 text-[13px] text-muted-foreground">
          {plan === "free" ? (
            <>
              {t("freeClipLimit", { count: quota })}{" "}
              <Link href="/upgrade" className="font-medium text-primary underline-offset-4 hover:underline">
                {t("upgradeToCreator")}
              </Link>
            </>
          ) : t("videoClipLimit", { count: quota })}
        </p>
      ) : null}

      <section className="mb-5 rounded-2xl border border-border bg-card p-4" aria-labelledby="montage-auto-title">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="montage-auto-title" className="text-[15px] font-medium text-foreground">{t("montageAuto")}</h2>
            <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{t("montageAutoHint")}</p>
          </div>
          <label className="inline-flex shrink-0 cursor-pointer items-center gap-2 text-[13px] font-medium text-foreground">
            <input
              type="checkbox"
              checked={montageAuto}
              onChange={(event) => { touch(); setMontageAuto(event.target.checked); }}
              className="size-4 accent-primary"
            />
            {t("montageAutoEnable")}
          </label>
        </div>
        {montageAuto ? (
          <div className="mt-3 flex gap-2" role="group" aria-label={t("montageAutoIntensity")}>
            {(["light", "dynamic"] as const).map((intensity) => (
              <button
                key={intensity}
                type="button"
                onClick={() => { touch(); setMontageIntensity(intensity); }}
                className={`${PILL} h-9 border ${montageIntensity === intensity ? "border-foreground bg-foreground text-background" : "border-border bg-background text-foreground"}`}
              >
                {intensity === "light" ? t("montageAutoLight") : t("montageAutoDynamic")}
              </button>
            ))}
          </div>
        ) : null}
      </section>

      {preview ? (
        <div className="mb-5 aspect-video overflow-hidden rounded-2xl border border-border bg-black">
          <iframe
            src={preview}
            title={t("preview")}
            className="h-full w-full"
            allow="autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
          />
        </div>
      ) : null}

      {hasSections ? (
        <div className="flex flex-col gap-7">
          <section aria-labelledby="best-moments-heading">
            <h2 id="best-moments-heading" className="mb-3 text-[15px] font-medium text-foreground">{t("bestMoments")}</h2>
            <ul className="flex flex-col gap-3">{bestMomentIndexes.map(renderMoment)}</ul>
          </section>
          <section aria-labelledby="other-moments-heading">
            <h2 id="other-moments-heading" className="mb-3 text-[15px] font-medium text-foreground">{t("otherMoments")}</h2>
            <ul className="flex flex-col gap-3">{otherMomentIndexes.map(renderMoment)}</ul>
          </section>
        </div>
      ) : <ul className="flex flex-col gap-3">{order.map(renderMoment)}</ul>}

      {error ? <p className="mt-4 text-[14px] text-destructive">{error}</p> : null}

      <div className="fixed right-0 bottom-0 left-(--sidebar-width) z-40 border-t border-border bg-background/95 px-4 py-3 backdrop-blur pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-3">
          <LaunchLine remaining={remaining} paused={Boolean(frozenAt)} />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5">
              <p className="text-[14px] text-foreground">{selectionText}</p>
              {costText ? <p className="text-[13px] text-muted-foreground">{costText}</p> : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={checked.size === 0 || submitting}
                onClick={() => { void generate(); }}
                className={`${PILL} bg-primary text-primary-foreground hover:bg-primary/90`}
              >
                {frozenAt ? t("generate") : t("launchNow")}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
