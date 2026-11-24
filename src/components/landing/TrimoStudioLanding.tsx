"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Check, Play, Sparkles } from "lucide-react";
import { motion, useInView, useReducedMotion } from "motion/react";
import { useRef } from "react";
import { HeroUrlForm } from "@/components/landing/HeroClient";
import { FaqAccordion } from "@/components/landing/FaqAccordion";
import { LandingPricing } from "@/components/landing/LandingPricing";

const ease = [0.16, 1, 0.3, 1] as const;

const clips = [
  { src: "/hero-clip-1-v1.mp4", poster: "/hero-clip-1-poster.jpg", label: "L’accroche est là", time: "08:42" },
  { src: "/demo-v2.mp4", poster: "/demo-poster.jpg", label: "Le moment qui reste", time: "24:18" },
  { src: "/hero-clip-2-v1.mp4", poster: "/hero-clip-2-poster.jpg", label: "Une réaction, un clip", time: "41:09" },
] as const;

function Reveal({ children, delay = 0, className = "" }: { children: React.ReactNode; delay?: number; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, amount: 0.2 });
  const reduced = useReducedMotion();
  return (
    <motion.div
      ref={ref}
      className={className}
      initial={reduced ? false : { opacity: 0, y: 28 }}
      animate={inView ? { opacity: 1, y: 0 } : undefined}
      transition={{ duration: 0.7, delay: reduced ? 0 : delay, ease }}
    >
      {children}
    </motion.div>
  );
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-[#c9ff3d]">{children}</p>;
}

function ClipCard({ clip, i }: { clip: (typeof clips)[number]; i: number }) {
  const reduced = useReducedMotion();
  return (
    <motion.article
      initial={reduced ? false : { opacity: 0, y: 38, rotate: i === 0 ? -5 : i === 2 ? 5 : 0 }}
      animate={{ opacity: 1, y: 0, rotate: i === 0 ? -5 : i === 2 ? 5 : 0 }}
      transition={{ duration: 0.75, delay: reduced ? 0 : 0.34 + i * 0.12, ease }}
      className={`group relative w-[152px] shrink-0 sm:w-[196px] ${i === 1 ? "z-10 -mt-8 sm:-mt-14" : "opacity-85"}`}
    >
      <div className="overflow-hidden rounded-[20px] border border-white/15 bg-[#151715] p-1.5 shadow-[0_28px_80px_-26px_rgba(0,0,0,0.95)]">
        <div className="relative aspect-[9/16] overflow-hidden rounded-[15px] bg-black">
          <video src={clip.src} poster={clip.poster} muted loop playsInline autoPlay={i === 1} preload="metadata" className="size-full object-cover" />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/25 to-transparent px-3 pb-3 pt-12">
            <span className="inline-block bg-[#c9ff3d] px-1.5 py-1 font-mono text-[8px] font-bold uppercase tracking-[0.08em] text-black">Moment détecté</span>
            <p className="mt-2 text-[13px] font-semibold leading-tight text-white">{clip.label}</p>
          </div>
          <span className="absolute right-2 top-2 rounded-full border border-white/25 bg-black/35 px-2 py-1 font-mono text-[9px] text-white/85">{clip.time}</span>
        </div>
      </div>
    </motion.article>
  );
}

export function TrimoStudioLanding() {
  const reduced = useReducedMotion();
  const analysisRef = useRef<HTMLDivElement>(null);
  const analysisInView = useInView(analysisRef, { once: true, amount: 0.3 });

  return (
    <div className="relative overflow-hidden bg-[#090a0a] text-[#f5f5ed] selection:bg-[#c9ff3d] selection:text-black">
      <section className="relative isolate overflow-hidden px-5 pb-16 pt-24 sm:px-8 sm:pb-24 sm:pt-32">
        <div className="pointer-events-none absolute inset-0 -z-10 opacity-50 [background-image:linear-gradient(rgba(255,255,255,.06)_1px,transparent_1px),linear-gradient(90deg,rgba(255,255,255,.06)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:linear-gradient(to_bottom,black,transparent_75%)]" />
        <div className="pointer-events-none absolute left-1/2 top-[-28rem] -z-10 size-[66rem] -translate-x-1/2 rounded-full bg-[#c9ff3d]/[0.07] blur-[110px]" />
        <div className="mx-auto max-w-[1180px]">
          <div className="max-w-[820px]">
            <motion.div initial={reduced ? false : { opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.55, ease }}>
              <Eyebrow>Le monteur IA pour vidéos longues</Eyebrow>
            </motion.div>
            <motion.h1 initial={reduced ? false : { opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.75, delay: reduced ? 0 : 0.08, ease }} className="mt-6 text-[clamp(3.25rem,8vw,7.5rem)] font-semibold leading-[.88] tracking-[-0.075em]">
              Tes meilleurs clips<br />
              <span className="text-[#c9ff3d]">sont déjà là.</span>
            </motion.h1>
            <motion.p initial={reduced ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.65, delay: reduced ? 0 : 0.18, ease }} className="mt-8 max-w-[540px] text-[17px] leading-relaxed text-white/63 sm:text-[20px]">
              Colle une vidéo YouTube ou Twitch. TrimoAI repère les passages qui comptent et les transforme en clips prêts à publier.
            </motion.p>
            <motion.div initial={reduced ? false : { opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.65, delay: reduced ? 0 : 0.28, ease }} className="mt-9 max-w-[590px]">
              <HeroUrlForm variant="dark" size="large" placeholderOverride="Colle un lien YouTube ou Twitch…" buttonLabelOverride="Trouver mes clips" />
              <p className="mt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-white/38">Gratuit pour commencer · Aucune carte bancaire</p>
            </motion.div>
          </div>

          <div className="relative mt-20 flex justify-center sm:mt-24">
            <div className="pointer-events-none absolute bottom-4 h-20 w-[76%] rounded-[100%] bg-[#c9ff3d]/15 blur-3xl" />
            <div className="relative flex items-end justify-center gap-[-16px] sm:gap-5">
              {clips.map((clip, i) => <ClipCard key={clip.src} clip={clip} i={i} />)}
            </div>
          </div>
          <div className="mx-auto mt-8 flex max-w-[592px] items-center gap-3 border-t border-white/12 pt-4 font-mono text-[10px] uppercase tracking-[0.14em] text-white/45">
            <span className="size-2 rounded-full bg-[#c9ff3d] shadow-[0_0_0_5px_rgba(201,255,61,.1)]" /> Analyse des moments forts en cours
            <span className="ml-auto text-white/30">03 clips retenus</span>
          </div>
        </div>
      </section>

      <section id="exemples" className="border-y border-white/10 bg-[#0f110f] px-5 py-20 sm:px-8 sm:py-32">
        <Reveal className="mx-auto grid max-w-[1180px] gap-12 lg:grid-cols-[.85fr_1.15fr] lg:items-end">
          <div>
            <Eyebrow>Ce que TrimoAI regarde</Eyebrow>
            <h2 className="mt-5 max-w-[520px] text-[clamp(2.7rem,5vw,5rem)] font-semibold leading-[.94] tracking-[-0.065em]">Une longue vidéo n’est pas un seul contenu.</h2>
            <p className="mt-7 max-w-[420px] text-[17px] leading-relaxed text-white/58">C’est une réserve de réactions, de phrases et de séquences que ton audience n’a pas encore vues.</p>
          </div>
          <div ref={analysisRef} className="rounded-[28px] border border-white/12 bg-[#151815] p-4 shadow-[0_40px_80px_-42px_rgba(0,0,0,.9)] sm:p-6">
            <div className="flex items-center justify-between border-b border-white/10 pb-4 font-mono text-[10px] uppercase tracking-[0.16em] text-white/42"><span>Vidéo source · 58:22</span><span className="text-[#c9ff3d]">Analyse terminée</span></div>
            <div className="mt-5 grid gap-5 sm:grid-cols-[1.35fr_.65fr]">
              <div>
                <div className="relative overflow-hidden rounded-xl border border-white/10 bg-black"><Image src="/yt-bunker-thumb.jpg" alt="Aperçu d'une vidéo source" width={960} height={540} className="aspect-video w-full object-cover opacity-80" /><span className="absolute bottom-3 left-3 flex size-9 items-center justify-center rounded-full bg-[#c9ff3d] text-black"><Play className="ml-0.5 size-4 fill-current" /></span></div>
                <div className="relative mt-7 h-11">
                  <div className="absolute inset-x-0 top-4 h-px bg-white/15" />
                  <motion.div className="absolute left-0 top-4 h-px origin-left bg-[#c9ff3d]" style={{ width: "84%" }} initial={reduced ? false : { scaleX: 0 }} animate={analysisInView ? { scaleX: 1 } : undefined} transition={{ duration: 1.1, ease }} />
                  {[18, 44, 72].map((position, i) => <motion.div key={position} className="absolute top-2" style={{ left: `${position}%` }} initial={reduced ? false : { opacity: 0, scale: .5 }} animate={analysisInView ? { opacity: 1, scale: 1 } : undefined} transition={{ delay: reduced ? 0 : .55 + i * .18, ease }}><span className="block size-4 -translate-x-1/2 rounded-full border-[3px] border-[#151815] bg-[#c9ff3d]" /><span className="mt-2 block -translate-x-1/2 whitespace-nowrap font-mono text-[8px] uppercase tracking-[.1em] text-white/50">{["Hook", "Réaction", "Punchline"][i]}</span></motion.div>)}
                </div>
              </div>
              <div className="space-y-2.5">
                {["Un début qui accroche", "Le meilleur passage", "Une phrase à retenir"].map((line, i) => <div key={line} className="border border-white/10 bg-white/[.035] p-3"><div className="flex justify-between font-mono text-[9px] text-white/38"><span>CLIP 0{i + 1}</span><span className="text-[#c9ff3d]">PRÊT</span></div><p className="mt-4 text-[13px] font-medium leading-snug">{line}</p></div>)}
              </div>
            </div>
          </div>
        </Reveal>
      </section>

      <section id="comment-ca-marche" className="px-5 py-20 sm:px-8 sm:py-32">
        <div className="mx-auto max-w-[1180px]">
          <Reveal><Eyebrow>De la vidéo au clip</Eyebrow><h2 className="mt-5 max-w-[730px] text-[clamp(2.7rem,5.5vw,5.5rem)] font-semibold leading-[.91] tracking-[-0.07em]">Tu ne montes plus.<br /><span className="text-white/38">Tu choisis.</span></h2></Reveal>
          <div className="mt-16 grid border-t border-white/14 md:grid-cols-3">
            {[{ n: "01", title: "Colle le lien", text: "Une vidéo YouTube, une VOD Twitch ou ton propre fichier." }, { n: "02", title: "Explore les moments", text: "TrimoAI te propose les extraits qui méritent une seconde vie." }, { n: "03", title: "Garde ce qui compte", text: "Tes clips sont recadrés, sous-titrés et prêts à télécharger." }].map((step, i) => <Reveal key={step.n} delay={i * .09} className="border-b border-white/14 py-8 md:border-b-0 md:border-r md:px-8 md:first:pl-0 md:last:border-r-0"><span className="font-mono text-[11px] tracking-[.15em] text-[#c9ff3d]">{step.n}</span><h3 className="mt-12 text-2xl font-medium tracking-[-.045em]">{step.title}</h3><p className="mt-4 max-w-[28ch] text-[15px] leading-relaxed text-white/53">{step.text}</p><div className="mt-9 h-px bg-gradient-to-r from-[#c9ff3d]/70 to-transparent" /></Reveal>)}
          </div>
        </div>
      </section>

      <section className="border-y border-white/10 bg-[#c9ff3d] px-5 py-16 text-black sm:px-8 sm:py-20">
        <Reveal className="mx-auto grid max-w-[1180px] gap-10 md:grid-cols-[1fr_auto] md:items-end"><div><Eyebrow>Ton contenu, ton rendu</Eyebrow><h2 className="mt-5 max-w-[710px] text-[clamp(2.6rem,5vw,5.2rem)] font-semibold leading-[.9] tracking-[-.07em]">Le bon moment.<br />Ton style.</h2></div><p className="max-w-[320px] text-[16px] leading-relaxed text-black/62">Tu gardes la main sur l’apparence. TrimoAI enlève seulement le travail répétitif.</p></Reveal>
        <Reveal delay={.1} className="mx-auto mt-14 grid max-w-[1180px] gap-3 sm:grid-cols-3">{["Impact", "Éditorial", "Minimal"].map((style, i) => <div key={style} className="relative aspect-[16/9] overflow-hidden border border-black/15 bg-black p-4 text-white"><Image src="/hero-clip-1-poster.jpg" alt="Aperçu de style de sous-titres" fill className="object-cover opacity-55" /><div className="relative flex size-full flex-col justify-end"><span className="mb-auto font-mono text-[10px] uppercase tracking-[.15em] text-white/55">0{i + 1} · {style}</span><p className={i === 0 ? "text-2xl font-black uppercase leading-none" : i === 1 ? "font-serif text-[28px] italic leading-none" : "max-w-[17ch] bg-white px-3 py-2 text-sm font-semibold text-black"}>Ce passage mérite d’être vu.</p></div></div>)}</Reveal>
      </section>

      <section id="tarifs" className="px-5 py-20 sm:px-8 sm:py-32"><Reveal className="mx-auto max-w-[1180px]"><Eyebrow>Le résultat, sans la timeline</Eyebrow><div className="mt-6 grid gap-6 border-t border-white/14 pt-7 md:grid-cols-3">{[["Pas de timeline", "Tu ne cherches plus pendant des heures le bon passage."], ["Pas de recadrage manuel", "Le contenu est pensé pour le format vertical."], ["Pas de sous-titres à retaper", "Le texte est déjà intégré à tes exports."]].map(([title, text]) => <div key={title}><Check className="size-5 text-[#c9ff3d]" /><h3 className="mt-8 text-2xl font-medium tracking-[-.04em]">{title}</h3><p className="mt-3 max-w-[28ch] text-[15px] leading-relaxed text-white/53">{text}</p></div>)}</div></Reveal></section>

      <LandingPricing tone="ink" />

      <section id="faq" className="border-t border-white/10 px-5 py-20 sm:px-8 sm:py-28">
        <Reveal className="mx-auto grid max-w-[1180px] gap-10 lg:grid-cols-[.7fr_1fr]">
          <div><Eyebrow>Questions fréquentes</Eyebrow><h2 className="mt-5 max-w-[440px] text-[clamp(2.5rem,4vw,4.5rem)] font-semibold leading-[.93] tracking-[-.065em]">Tout ce qu’il faut savoir avant de clipper.</h2></div>
          <FaqAccordion tone="ink" />
        </Reveal>
      </section>

      <section className="border-t border-white/10 bg-[#0f110f] px-5 py-20 sm:px-8 sm:py-28"><Reveal className="mx-auto max-w-[1180px] rounded-[32px] border border-white/12 bg-[radial-gradient(circle_at_75%_20%,rgba(201,255,61,.16),transparent_28%),#151815] px-6 py-14 text-center sm:px-12 sm:py-20"><Sparkles className="mx-auto size-5 text-[#c9ff3d]" /><h2 className="mx-auto mt-6 max-w-[800px] text-[clamp(2.7rem,6vw,6rem)] font-semibold leading-[.9] tracking-[-.075em]">Ta prochaine vidéo contient probablement ton prochain clip.</h2><p className="mx-auto mt-7 max-w-[520px] text-[17px] leading-relaxed text-white/57">Colle un lien et laisse TrimoAI retrouver les passages qui comptent.</p><div className="mx-auto mt-10 max-w-[590px]"><HeroUrlForm variant="dark" size="large" placeholderOverride="Colle un lien YouTube ou Twitch…" buttonLabelOverride="Créer mes clips" /></div><Link href="/register" className="mt-7 inline-flex items-center gap-2 text-sm text-white/55 transition-colors hover:text-[#c9ff3d]">Ou commencer sans lien <ArrowUpRight className="size-4" /></Link></Reveal></section>
    </div>
  );
}
