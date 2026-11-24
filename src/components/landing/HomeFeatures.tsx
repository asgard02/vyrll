import { RectangleVertical, ScanSearch, Sparkles, Upload } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { SiTwitch, SiYoutube } from "react-icons/si";
import { HomeCaptionStyles } from "@/components/landing/HomeCaptionStyles";
import { HomeEyebrow, HomeTitle } from "@/components/landing/HomeHeading";

const cardClass =
  "lp-card h-full rounded-[24px] border border-[#e5e5e7] bg-white p-6 shadow-[0_1px_2px_-1px_rgba(28,28,30,0.1),0_4px_14px_-6px_rgba(28,28,30,0.08)]";

export async function HomeFeatures() {
  const t = await getTranslations("landing.home.features");
  const tPlatforms = await getTranslations("landing.platforms");

  return (
    <section className="border-t border-[#e5e5e7] px-6 py-24">
      <div className="mx-auto max-w-[980px]">
        <div className="mx-auto max-w-2xl text-center">
          <HomeEyebrow>{t("eyebrow")}</HomeEyebrow>
          <HomeTitle>{t("title")}</HomeTitle>
          <p className="mx-auto mt-4 max-w-md text-[15px] leading-relaxed text-[#1d1d1f]/60">
            {t("subtitle")}
          </p>
        </div>

        <div className="mt-12 grid gap-4 lg:grid-cols-6">
          <article className={`${cardClass} lg:col-span-4`}>
            <div className="mb-4 flex size-11 items-center justify-center rounded-2xl bg-[#f3eefc]">
              <ScanSearch className="size-5 text-[#6d28d9]" aria-hidden />
            </div>
            <h3 className="font-[family-name:var(--font-syne)] text-lg font-semibold">{t("detectTitle")}</h3>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-[#1d1d1f]/60">{t("detectDesc")}</p>
          </article>

          <article className={`${cardClass} lg:col-span-2`}>
            <div className="mb-4 flex size-11 items-center justify-center rounded-2xl bg-[#f3eefc]">
              <Sparkles className="size-5 text-[#6d28d9]" aria-hidden />
            </div>
            <h3 className="font-[family-name:var(--font-syne)] text-lg font-semibold">{t("scoreTitle")}</h3>
            <p className="mt-2 text-sm leading-relaxed text-[#1d1d1f]/60">{t("scoreDesc")}</p>
          </article>

          <article className={`${cardClass} lg:col-span-4`}>
            <h3 className="font-[family-name:var(--font-syne)] text-lg font-semibold">{t("captionsTitle")}</h3>
            <p className="mt-2 max-w-md text-sm leading-relaxed text-[#1d1d1f]/60">{t("captionsDesc")}</p>
            <HomeCaptionStyles />
          </article>

          <article className={`${cardClass} flex flex-col lg:col-span-2`}>
            <div className="mb-4 flex size-11 items-center justify-center rounded-2xl bg-[#f3eefc]">
              <RectangleVertical className="size-5 text-[#6d28d9]" aria-hidden />
            </div>
            <h3 className="font-[family-name:var(--font-syne)] text-lg font-semibold">{t("reframeTitle")}</h3>
            <p className="mt-2 text-sm leading-relaxed text-[#1d1d1f]/60">{t("reframeDesc")}</p>
          </article>

          <article className={`${cardClass} lg:col-span-6`}>
            <h3 className="font-[family-name:var(--font-syne)] text-lg font-semibold">{t("sourcesTitle")}</h3>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[#1d1d1f]/60">{t("sourcesDesc")}</p>
            <ul className="mt-5 flex flex-wrap gap-2">
              <li className="inline-flex items-center gap-2 rounded-full border border-[#e5e5e7] bg-[#f5f5f7] px-3.5 py-2 text-[13px] font-semibold text-[#1d1d1f]/75">
                <SiYoutube className="size-3.5 text-[#FF0000]" aria-hidden />
                {tPlatforms("youtubeSource")}
              </li>
              <li className="inline-flex items-center gap-2 rounded-full border border-[#e5e5e7] bg-[#f5f5f7] px-3.5 py-2 text-[13px] font-semibold text-[#1d1d1f]/75">
                <SiTwitch className="size-3.5 text-[#9146FF]" aria-hidden />
                {tPlatforms("twitch")}
              </li>
              <li className="inline-flex items-center gap-2 rounded-full border border-[#e5e5e7] bg-[#f5f5f7] px-3.5 py-2 text-[13px] font-semibold text-[#1d1d1f]/75">
                <Upload className="size-3.5" aria-hidden />
                {t("fileLabel")}
              </li>
            </ul>
          </article>
        </div>
      </div>
    </section>
  );
}
