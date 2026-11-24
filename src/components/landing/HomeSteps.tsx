import { getTranslations } from "next-intl/server";
import { HomeEyebrow, HomeTitle } from "@/components/landing/HomeHeading";

type Step = { num: string; title: string; desc: string };

export async function HomeSteps() {
  const t = await getTranslations("landing.home.steps");
  const items = t.raw("items") as Step[];

  return (
    <section id="comment-ca-marche" className="scroll-mt-28 border-t border-[#e5e5e7] bg-[#f5f5f7]/60 px-6 py-24">
      <div className="mx-auto max-w-[980px]">
        <div className="mx-auto max-w-2xl text-center">
          <HomeEyebrow>{t("eyebrow")}</HomeEyebrow>
          <HomeTitle>{t("title")}</HomeTitle>
          <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-[#1d1d1f]/60">
            {t("subtitle")}
          </p>
        </div>

        <ol className="mt-12 grid gap-4 md:grid-cols-3">
          {items.map((item) => (
            <li
              key={item.num}
              className="lp-card rounded-[24px] border border-[#e5e5e7] bg-white p-6 shadow-[0_1px_2px_-1px_rgba(28,28,30,0.1),0_4px_14px_-6px_rgba(28,28,30,0.08)]"
            >
              <p className="font-mono text-[12px] font-bold tracking-[0.14em] text-[#6d28d9]">{item.num}</p>
              <h3 className="mt-3 font-[family-name:var(--font-syne)] text-[17px] font-semibold">{item.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-[#1d1d1f]/60">{item.desc}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
