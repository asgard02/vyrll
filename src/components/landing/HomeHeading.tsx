export function HomeEyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-full border border-[#6d28d9]/15 bg-[#f3eefc] px-3.5 py-1.5 font-mono text-[10.5px] font-bold uppercase tracking-[0.16em] text-[#5b21b6]">
      {children}
    </span>
  );
}

export function HomeTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mt-4 font-[family-name:var(--font-syne)] text-[clamp(26px,3.4vw,40px)] font-bold leading-tight tracking-[-0.02em]">
      {children}
    </h2>
  );
}
