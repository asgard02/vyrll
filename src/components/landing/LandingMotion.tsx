"use client";

import { MotionConfig } from "motion/react";

const EASE = [0.22, 1, 0.36, 1] as const;

export function LandingMotion({ children }: { children: React.ReactNode }) {
  return <MotionConfig reducedMotion="user" transition={{ ease: EASE }}>{children}</MotionConfig>;
}

export function LandingNoScript() {
  return (
    <noscript>
      <style>{".lp-motion{opacity:1!important;transform:none!important;filter:none!important}"}</style>
    </noscript>
  );
}
