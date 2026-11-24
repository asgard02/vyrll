"use client";

import Image from "next/image";
import { useRef } from "react";
import { motion, useInView, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { SiInstagram, SiTiktok, SiYoutube } from "react-icons/si";
import { HomeTitle } from "@/components/landing/HomeHeading";

const OUTPUT_ICONS = [SiTiktok, SiInstagram, SiYoutube] as const;
const OUTPUT_POSTER = "/hero-clip-1-poster.jpg";
const MARK_AT = [22, 51, 78] as const;
const EASE = [0.22, 1, 0.36, 1] as const;

export function HomeTransform() {
  const t = useTranslations("landing.home.transform");
  const outputs = t.raw("outputs") as { name: string }[];
  const moments = t.raw("moments") as string[];
  const reduce = useReducedMotion();
  const skip = reduce === true;
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.35 });

  return (
    <section className="border-t border-[#e5e5e7] bg-[#f5f5f7]/60 px-6 py-24">
      <div className="mx-auto max-w-[980px]">
        <div className="mx-auto max-w-2xl text-center">
          <HomeTitle>{t("title")}</HomeTitle>
          <p className="mx-auto mt-4 max-w-lg text-[15px] leading-relaxed text-[#1d1d1f]/60">
            {t("subtitle")}
          </p>
        </div>

        <div ref={ref} className="mx-auto mt-14 max-w-[720px]">
          <figure>
            <div className="overflow-hidden rounded-[20px] border border-[#e5e5e7] bg-white shadow-[0_1px_2px_-1px_rgba(28,28,30,0.1),0_8px_24px_-12px_rgba(28,28,30,0.18)]">
              <Image
                src="/yt-bunker-thumb.jpg"
                alt={t("sourceAlt")}
                width={960}
                height={540}
                className="aspect-video w-full object-cover"
              />
            </div>
            <figcaption className="mt-3 text-center text-[13px] font-medium text-[#1d1d1f]/70">
              {t("sourceLabel")}
            </figcaption>
          </figure>

          <div className="relative mt-8 h-14">
            <div className="absolute left-0 right-0 top-3 h-1 rounded-full bg-[#1d1d1f]/10" />
            <motion.div
              className="lp-motion absolute left-0 right-0 top-3 h-1 origin-left rounded-full bg-[#6d28d9]"
              initial={skip ? false : { scaleX: 0 }}
              animate={inView ? { scaleX: 1 } : undefined}
              transition={{ duration: 0.85, ease: EASE }}
              aria-hidden
            />
            {moments.map((label, index) => (
              <motion.div
                key={label}
                className="lp-motion absolute top-0 -translate-x-1/2 text-center"
                style={{ left: `${MARK_AT[index] ?? 50}%` }}
                initial={skip ? false : { opacity: 0, y: 6 }}
                animate={inView ? { opacity: 1, y: 0 } : undefined}
                transition={{ duration: 0.3, delay: skip ? 0 : 0.35 + index * 0.16, ease: EASE }}
              >
                <span className="mx-auto block size-2.5 rounded-full bg-[#6d28d9] ring-4 ring-[#f5f5f7]" />
                <span className="mt-2 block whitespace-nowrap text-[11px] font-semibold text-[#1d1d1f]/70">
                  {label}
                </span>
              </motion.div>
            ))}
          </div>

          <div className="mt-6 flex items-end justify-center gap-3 sm:gap-5">
            {outputs.map((output, index) => {
              const Icon = OUTPUT_ICONS[index];
              return (
                <motion.figure
                  key={output.name}
                  className="lp-motion w-[92px] sm:w-[112px]"
                  initial={skip ? false : { opacity: 0, y: -18 }}
                  animate={inView ? { opacity: 1, y: 0 } : undefined}
                  transition={{ duration: 0.4, delay: skip ? 0 : 0.85 + index * 0.1, ease: EASE }}
                >
                  <div className="overflow-hidden rounded-[16px] border border-[#d2d2d7] bg-[#1d1d1f] shadow-[0_16px_40px_-24px_rgba(28,28,30,0.5)]">
                    <Image
                      src={OUTPUT_POSTER}
                      alt={t("outputAlt")}
                      width={224}
                      height={398}
                      className="aspect-[9/16] w-full object-cover"
                    />
                  </div>
                  <figcaption className="mt-2.5 flex items-center justify-center gap-1.5 text-[12px] font-semibold text-[#1d1d1f]/75">
                    {Icon ? <Icon className="size-3.5" aria-hidden /> : null}
                    {output.name}
                  </figcaption>
                </motion.figure>
              );
            })}
          </div>
        </div>

        <p className="mt-10 text-center text-sm text-[#1d1d1f]/50">{t("ready")}</p>
      </div>
    </section>
  );
}
