"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { TrimoaiLogo } from "@/components/brand/TrimoaiLogo";
import { LocaleFlagToggle } from "@/components/i18n/LocaleFlagToggle";

const NAV_LINKS = [
  { id: "exemples", key: "examples" as const },
  { id: "comment-ca-marche", key: "howItWorks" as const },
  { id: "tarifs", key: "pricing" as const },
  { id: "faq", key: "faq" as const },
] as const;

export function StickyNav({
  tone = "light",
  homeHref = "/",
  logo,
}: {
  tone?: "light" | "ink";
  homeHref?: string;
  logo?: React.ReactNode;
} = {}) {
  const t = useTranslations("landing.nav");
  const pathname = usePathname();
  const ink = tone === "ink";
  const onHome = pathname === homeHref;
  const [compact, setCompact] = useState(false);

  useEffect(() => {
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        const next = window.scrollY > 8;
        setCompact((current) => (current === next ? current : next));
      });
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
  }, []);

  const navLinkClass = `text-[13px] font-medium transition-colors ${
    ink ? "text-white/60 hover:text-white" : "text-[var(--lp-ink)]/60 hover:text-[var(--lp-ink)]"
  }`;

  return (
    <div className="sticky top-4 z-50 px-4">
      <header
        className={`mx-auto flex max-w-[1040px] items-center gap-3 rounded-2xl pl-5 pr-2 backdrop-blur-xl transition-[height,background-color] duration-200 ease-out motion-reduce:transition-none ${
          compact ? "h-12" : "h-[54px]"
        } ${
          ink
            ? compact
              ? "border border-white/16 bg-black/92"
              : "border border-white/12 bg-black/80"
            : compact
              ? "border border-[#e5e5e7] bg-white/92 shadow-[0_1px_2px_-1px_rgba(28,28,30,0.12),0_2px_5px_rgba(28,28,30,0.04)]"
              : "border border-[#e5e5e7] bg-white/70 shadow-[0_1px_2px_-1px_rgba(28,28,30,0.12),0_2px_5px_rgba(28,28,30,0.04)]"
        }`}
      >
        <Link href={homeHref} className="flex shrink-0 items-center gap-2">
          {logo ?? (
            <TrimoaiLogo
              markClassName="size-7"
              wordClassName={`text-[17px] ${ink ? "text-white" : "text-[#1d1d1f]"}`}
            />
          )}
        </Link>
        <nav className="ml-4 hidden items-center gap-5 md:flex">
          {NAV_LINKS.map((link) =>
            onHome ? (
              <button
                key={link.id}
                type="button"
                onClick={() =>
                  document.getElementById(link.id)?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
                className={`cursor-pointer ${navLinkClass}`}
              >
                {t(link.key)}
              </button>
            ) : (
              <Link key={link.id} href={`${homeHref}#${link.id}`} className={navLinkClass}>
                {t(link.key)}
              </Link>
            ),
          )}
        </nav>
        <div className="ml-auto flex items-center gap-2">
          <LocaleFlagToggle variant={ink ? "cut" : "landing"} />
          <Link
            href="/login"
            className={`hidden px-3 text-[13px] font-medium transition-colors sm:inline ${
              ink ? "text-white/60 hover:text-white" : "text-[#1d1d1f]/60 hover:text-[#1d1d1f]"
            }`}
          >
            {t("login")}
          </Link>
          <Link
            href="/register"
            className={`inline-flex items-center gap-1.5 rounded-xl py-2 pl-4 pr-3 text-[13.5px] font-semibold transition-colors ${
              ink
                ? "bg-[#c9ff3d] text-black shadow-[0_8px_20px_-10px_rgba(201,255,61,0.4)] hover:bg-[#dcff76]"
                : "bg-[#6d28d9] text-white shadow-[0_8px_20px_-10px_rgba(109,40,217,0.55)] hover:bg-[#5b21b6]"
            }`}
          >
            {t("start")}
            <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </header>
    </div>
  );
}
