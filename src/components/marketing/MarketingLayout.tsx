import { StickyNav } from "@/components/landing/StickyNav";
import { MarketingFooter } from "@/components/marketing/MarketingFooter";

export function MarketingLayout({
  children,
  tone = "light",
}: {
  children: React.ReactNode;
  tone?: "light" | "ink";
}) {
  return (
    <div className={`min-h-screen overflow-x-hidden font-sans ${tone === "ink" ? "bg-[#090a0a] text-[#f5f5ed]" : "bg-[var(--lp-canvas)] text-[var(--lp-ink)]"}`}>
      <StickyNav tone={tone} />
      <main className="relative">{children}</main>
      <MarketingFooter tone={tone} />
    </div>
  );
}
