"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { X } from "lucide-react";
import { motion, useInView, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { HomeEyebrow, HomeTitle } from "@/components/landing/HomeHeading";

const CLIPS = [
  { id: "bunker", src: "/hero-clip-1-v1.mp4", poster: "/hero-clip-1-poster.jpg" },
  { id: "road", src: "/demo-v2.mp4", poster: "/demo-poster.jpg" },
  { id: "crowd", src: "/hero-clip-2-v1.mp4", poster: "/hero-clip-2-poster.jpg" },
] as const;

const MARKS = [18, 42, 67, 86] as const;
const EASE = [0.22, 1, 0.36, 1] as const;

type ExampleItem = { caption: string; alt: string };

export function HomeExamples() {
  const t = useTranslations("landing.home.examples");
  const tHero = useTranslations("landing.home.hero");
  const tLanding = useTranslations("landing");
  const items = t.raw("items") as ExampleItem[];
  const reduce = useReducedMotion();
  const skip = reduce === true;
  const rootRef = useRef<HTMLDivElement>(null);
  const timelineRef = useRef<HTMLDivElement>(null);
  const centerRef = useRef<HTMLDivElement>(null);
  const timelineInView = useInView(timelineRef, { once: true, amount: 0.6 });
  const clipsInView = useInView(rootRef, { once: true, amount: 0.2 });
  const centerOnScreen = useInView(centerRef, { amount: 0.35 });
  const [lightboxSrc, setLightboxSrc] = useState<string | null>(null);
  const [centerSettled, setCenterSettled] = useState(false);

  useEffect(() => {
    if (skip) setCenterSettled(true);
  }, [skip]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const videos = Array.from(root.querySelectorAll("video"));
    const io = new IntersectionObserver(
      ([entry]) => {
        videos.forEach((video) => {
          if (entry?.isIntersecting && !document.hidden && !lightboxSrc && !skip) {
            void video.play().catch(() => {});
          } else {
            video.pause();
          }
        });
      },
      { threshold: 0.35 },
    );
    io.observe(root);
    const onVisibility = () => {
      if (document.hidden) videos.forEach((video) => video.pause());
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [lightboxSrc, skip]);

  useEffect(() => {
    if (!lightboxSrc) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setLightboxSrc(null);
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [lightboxSrc]);

  return (
    <section id="exemples" className="scroll-mt-28 px-6 pb-20 pt-2">
      <div className="mx-auto max-w-[760px]">
        <div ref={timelineRef} className="mx-auto max-w-[440px]">
          <p className="text-center font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-[#1d1d1f]/40">
            {tHero("analysisLabel")}
          </p>
          <div className="relative mt-3 h-8">
            <div className="absolute left-0 right-0 top-1/2 h-px -translate-y-1/2 bg-[#1d1d1f]/10" />
            <motion.div
              className="lp-motion absolute left-0 right-0 top-1/2 h-px origin-left -translate-y-1/2 bg-[#6d28d9]"
              initial={skip ? false : { scaleX: 0 }}
              animate={timelineInView ? { scaleX: 1 } : undefined}
              transition={{ duration: 1.05, ease: EASE }}
              aria-hidden
            />
            {MARKS.map((at, index) => (
              <motion.span
                key={at}
                className="lp-motion absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#6d28d9]"
                style={{ left: `${at}%` }}
                initial={skip ? false : { opacity: 0, scale: 0.4 }}
                animate={timelineInView ? { opacity: 1, scale: 1 } : undefined}
                transition={{ duration: 0.28, delay: skip ? 0 : 0.28 + index * 0.16, ease: EASE }}
                aria-hidden
              />
            ))}
          </div>
        </div>

        <div className="mx-auto mt-14 max-w-2xl text-center">
          <HomeEyebrow>{t("eyebrow")}</HomeEyebrow>
          <HomeTitle>{t("title")}</HomeTitle>
          <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-[#1d1d1f]/60">
            {t("subtitle")}
          </p>
        </div>

        <div
          ref={rootRef}
          className="mx-auto mt-10 grid max-w-[760px] grid-cols-3 justify-items-center gap-3 sm:gap-6"
        >
          {CLIPS.map((clip, index) => {
            const item = items[index];
            const center = index === 1;
            return (
              <motion.figure
                key={clip.id}
                className="lp-motion w-full max-w-[210px]"
                initial={skip ? false : { opacity: 0, y: 16 }}
                animate={clipsInView || skip ? { opacity: 1, y: 0 } : undefined}
                transition={{ duration: 0.48, delay: skip ? 0 : 0.12 + index * 0.08, ease: EASE }}
                onAnimationComplete={center ? () => setCenterSettled(true) : undefined}
              >
                <div
                  ref={center ? centerRef : undefined}
                  className={center && centerSettled && centerOnScreen && !skip ? "lp-float" : undefined}
                >
                  <button
                    type="button"
                    onClick={() => setLightboxSrc(clip.src)}
                    aria-label={item?.alt ?? tLanding("phoneClipAria")}
                    className="block w-full cursor-pointer border-0 bg-transparent p-0 text-left"
                  >
                    <div className="rounded-[22px] border border-[#d2d2d7] bg-white p-1.5 shadow-[0_24px_60px_-28px_rgba(28,28,30,0.45)] transition-[transform,border-color] duration-150 ease-out hover:-translate-y-1 hover:border-[#6d28d9]/25 sm:rounded-[28px] sm:p-2 motion-reduce:hover:translate-y-0">
                      <div className="relative overflow-hidden rounded-[16px] bg-[#1d1d1f] sm:rounded-[22px]" style={{ aspectRatio: "9/16" }}>
                        {center ? (
                          <video
                            src={clip.src}
                            poster={clip.poster}
                            muted
                            loop
                            playsInline
                            preload="none"
                            controls={false}
                            className="absolute inset-0 size-full object-cover"
                          />
                        ) : (
                          <Image
                            src={clip.poster}
                            alt=""
                            fill
                            sizes="210px"
                            className="object-cover"
                          />
                        )}
                      </div>
                    </div>
                  </button>
                </div>
                {item ? (
                  <figcaption className="mt-3 text-center text-[12px] leading-snug text-[#1d1d1f]/55 sm:text-[13px]">
                    {item.caption}
                  </figcaption>
                ) : null}
              </motion.figure>
            );
          })}
        </div>
      </div>

      {lightboxSrc ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label={tLanding("phoneClipAria")}
          onClick={() => setLightboxSrc(null)}
        >
          <button
            type="button"
            onClick={() => setLightboxSrc(null)}
            className="absolute right-4 top-4 rounded-full bg-white/10 p-2 text-white transition-colors hover:bg-white/20"
            aria-label={tLanding("lightboxClose")}
          >
            <X className="size-5" />
          </button>
          <div
            className="relative w-full max-w-[360px] overflow-hidden rounded-[28px] border border-white/15 bg-black shadow-2xl"
            style={{ aspectRatio: "9/16" }}
            onClick={(event) => event.stopPropagation()}
          >
            <video
              src={lightboxSrc}
              poster={CLIPS.find((clip) => clip.src === lightboxSrc)?.poster}
              className="absolute inset-0 size-full object-cover"
              autoPlay
              controls
              playsInline
              loop
            />
          </div>
        </div>
      ) : null}
    </section>
  );
}
