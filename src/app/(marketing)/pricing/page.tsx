import { Check } from "lucide-react";
import { Badge, LinkButton, cx } from "@/components/ui";
import { PageHero } from "@/components/landing/sections";

export const metadata = { title: "Pricing — PixelForge AI" };

const PLANS = [
  {
    name: "Starter",
    price: "Free",
    text: "Explore the studio and create with the models available on this server.",
    features: ["Text-to-image and editing", "Ghibli & style transforms", "Library and downloads", "Standard quality"],
    cta: "Start free",
    highlight: false,
  },
  {
    name: "Creator",
    price: "Coming soon",
    text: "For freelancers and small teams producing content every week.",
    features: ["Everything in Starter", "Ultra-detail quality", "Four variations per request", "Logo & poster studios at full resolution"],
    cta: "Open studio",
    highlight: true,
  },
  {
    name: "Studio",
    price: "Custom",
    text: "Self-hosted deployments with your own GPU checkpoints and private model workers.",
    features: ["Local Diffusers checkpoints", "Upscaling & segmentation workers", "Team library", "Priority support"],
    cta: "Open studio",
    highlight: false,
  },
];

export default function PricingPage() {
  return (
    <>
      <PageHero
        eyebrow="Pricing"
        title="Simple plans as you grow"
        subtitle="Start exploring for free. Billing is not enabled in this build, so the paid plans are shown for planning only."
      />
      <section className="mx-auto grid max-w-6xl gap-5 px-5 pb-24 md:grid-cols-3 lg:px-8">
        {PLANS.map((p) => (
          <div
            key={p.name}
            className={cx(
              "flex flex-col rounded-2xl border p-7",
              p.highlight ? "border-amber-300/40 bg-zinc-900/80 shadow-xl shadow-black/40" : "border-white/[0.08] bg-zinc-900/40",
            )}
          >
            <div className="flex items-center justify-between">
              <h2 className="font-medium text-zinc-100">{p.name}</h2>
              {p.highlight && <Badge tone="amber">Popular</Badge>}
            </div>
            <p className="mt-4 text-3xl font-semibold tracking-tight text-zinc-50">{p.price}</p>
            <p className="mt-3 text-sm leading-relaxed text-zinc-400">{p.text}</p>
            <ul className="mt-6 flex-1 space-y-3">
              {p.features.map((f) => (
                <li key={f} className="flex gap-2.5 text-sm text-zinc-300">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  {f}
                </li>
              ))}
            </ul>
            <LinkButton href="/studio/create" variant={p.highlight ? "primary" : "secondary"} className="mt-8 w-full">
              {p.cta}
            </LinkButton>
          </div>
        ))}
      </section>
    </>
  );
}
