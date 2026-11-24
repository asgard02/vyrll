"use client";

import { motion, useReducedMotion } from "motion/react";
import { useState } from "react";
import { useTranslations } from "next-intl";

const STYLES = ["impact", "bubble", "editorial", "neon"] as const;
type CaptionStyle = (typeof STYLES)[number];

const EASE = [0.22, 1, 0.36, 1] as const;

function lineClass(style: CaptionStyle): string {
  switch (style) {
    case "impact":
      return "font-black uppercase tracking-tight text-white";
    case "bubble":
      return "rounded-full bg-white px-4 py-2 font-semibold text-[#1d1d1f]";
    case "editorial":
      return "font-serif text-[20px] italic text-white/90";
    case "neon":
      return "font-bold tracking-tight text-white";
    default: {
      const exhaustive: never = style;
      return exhaustive;
    }
  }
}

function keyClass(style: CaptionStyle): string {
  switch (style) {
    case "impact":
      return "text-[#d6ff3f]";
    case "bubble":
      return "text-[#5b21b6]";
    case "editorial":
      return "not-italic font-medium text-white";
    case "neon":
      return "text-[#d6ff3f] [text-shadow:0_0_12px_rgba(214,255,63,0.45)]";
    default: {
      const exhaustive: never = style;
      return exhaustive;
    }
  }
}

export function HomeCaptionStyles() {
  const t = useTranslations("landing.home.features");
  const reduce = useReducedMotion();
  const [style, setStyle] = useState<CaptionStyle>("impact");

  const focusStyle = (next: CaptionStyle) => {
    setStyle(next);
    document.getElementById(`caption-style-${next}`)?.focus();
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const index = STYLES.indexOf(style);
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      focusStyle(STYLES[(index + 1) % STYLES.length] ?? "impact");
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      focusStyle(STYLES[(index - 1 + STYLES.length) % STYLES.length] ?? "impact");
    } else if (event.key === "Home") {
      event.preventDefault();
      focusStyle(STYLES[0]);
    } else if (event.key === "End") {
      event.preventDefault();
      focusStyle(STYLES[STYLES.length - 1] ?? "impact");
    }
  };

  return (
    <div className="mt-5">
      <div className="flex min-h-[132px] items-center justify-center rounded-2xl bg-[#141416] px-5 py-6">
        <motion.p
          layout={reduce !== true}
          className={`max-w-full text-center text-[22px] leading-tight sm:text-[26px] ${lineClass(style)}`}
          transition={{ layout: { duration: 0.28, ease: EASE } }}
        >
          {t("styleExcerptBefore")}
          <span className={keyClass(style)}>{t("styleExcerptKey")}</span>
          {t("styleExcerptAfter")}
        </motion.p>
      </div>
      <div
        role="radiogroup"
        aria-label={t("styleGroup")}
        className="mt-3 flex flex-wrap gap-2"
        onKeyDown={onKeyDown}
      >
        {STYLES.map((id) => {
          const selected = id === style;
          return (
            <button
              key={id}
              id={`caption-style-${id}`}
              type="button"
              role="radio"
              aria-checked={selected}
              tabIndex={selected ? 0 : -1}
              onClick={() => setStyle(id)}
              className={`relative rounded-full px-3.5 py-1.5 text-[13px] font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6d28d9] ${
                selected ? "text-white" : "text-[#1d1d1f]/70"
              }`}
            >
              {selected ? (
                <motion.span
                  layoutId="caption-style-pill"
                  className="absolute inset-0 rounded-full bg-[#1d1d1f]"
                  transition={{ duration: reduce === true ? 0 : 0.28, ease: EASE }}
                />
              ) : null}
              <span className="relative">{t(`styles.${id}`)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
