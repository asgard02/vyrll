import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import { TrimoStudioLanding } from "@/components/landing/TrimoStudioLanding";
import { MarketingLayout } from "@/components/marketing/MarketingLayout";
import { JsonLd } from "@/components/seo/JsonLd";
import {
  faqPageJsonLd,
  organizationJsonLd,
  softwareApplicationJsonLd,
} from "@/lib/seo-jsonld";

const HOME_TITLE_FR =
  "TrimoAI : clips et Shorts à partir de tes vidéos YouTube et Twitch";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getLocale();
  if (locale !== "fr") return {};
  return {
    title: { absolute: HOME_TITLE_FR },
    openGraph: {
      title: HOME_TITLE_FR,
      url: "/",
      siteName: "TrimoAI",
      locale: "fr_FR",
      type: "website",
      images: [
        {
          url: "/og-trimoai.png",
          width: 1200,
          height: 630,
          alt: "TrimoAI",
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: HOME_TITLE_FR,
      images: ["/og-trimoai.png"],
    },
  };
}

export default async function LandingPage() {
  const tMeta = await getTranslations("metadata");
  const t = await getTranslations("landing");
  const faqItems = t.raw("faq.items") as { q: string; a: string }[];

  return (
    <MarketingLayout tone="ink">
      <JsonLd data={organizationJsonLd()} />
      <JsonLd data={softwareApplicationJsonLd(tMeta("description"))} />
      <JsonLd data={faqPageJsonLd(faqItems)} />
      <TrimoStudioLanding />
    </MarketingLayout>
  );
}
