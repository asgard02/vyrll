"use client";

import { motion, useReducedMotion } from "motion/react";

const EASE = [0.22, 1, 0.36, 1] as const;

function Key({ children }: { children: React.ReactNode }) {
  return (
    <span className="lp-key">
      {children}
      <svg viewBox="0 0 120 12" preserveAspectRatio="none" aria-hidden>
        <path d="M10,9 C32,5 58,11 88,7 C98,5.5 108,8 114,6" vectorEffect="non-scaling-stroke" />
      </svg>
    </span>
  );
}

export function HomeHeroTitle({
  line1,
  line2Before,
  line2Key,
}: {
  line1: string;
  line2Before: string;
  line2Key: string;
}) {
  const reduce = useReducedMotion();
  const skip = reduce === true;

  return (
    <h1 className="mx-auto max-w-[820px] font-[family-name:var(--font-syne)] text-[clamp(36px,5.4vw,64px)] font-extrabold leading-[1.04] tracking-[-0.03em]">
      <motion.span
        className="lp-motion block"
        initial={skip ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: EASE }}
      >
        {line1}
      </motion.span>
      <motion.span
        className="lp-motion lp-key-text block"
        initial={skip ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, delay: skip ? 0 : 0.08, ease: EASE }}
      >
        {line2Before}
        <Key>{line2Key}</Key>
      </motion.span>
    </h1>
  );
}
