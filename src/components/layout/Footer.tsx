import Link from "next/link";
import { Logo } from "@/components/ui";

const COLUMNS = [
  {
    title: "Product",
    links: [
      { href: "/studio/create", label: "Create Image" },
      { href: "/studio/edit", label: "Edit Image" },
      { href: "/studio/styles", label: "Ghibli Studio" },
      { href: "/studio/logo", label: "Logo Studio" },
    ],
  },
  {
    title: "Explore",
    links: [
      { href: "/explore", label: "Gallery" },
      { href: "/tools", label: "AI Tools" },
      { href: "/pricing", label: "Pricing" },
    ],
  },
  {
    title: "Account",
    links: [
      { href: "/signin", label: "Sign In" },
      { href: "/studio/creations", label: "My Creations" },
      { href: "/studio/settings", label: "Settings & models" },
    ],
  },
];

export function Footer() {
  return (
    <footer className="border-t border-white/[0.06] bg-zinc-950">
      <div className="mx-auto grid max-w-7xl gap-10 px-5 py-14 lg:grid-cols-[1.4fr_1fr_1fr_1fr] lg:px-8">
        <div className="space-y-4">
          <Logo />
          <p className="max-w-xs text-sm leading-relaxed text-zinc-500">
            A creative studio for generating, editing and transforming images with AI. Built for designers, marketers and dreamers.
          </p>
        </div>
        {COLUMNS.map((col) => (
          <div key={col.title}>
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-zinc-500">{col.title}</p>
            <ul className="mt-4 space-y-2.5">
              {col.links.map((l) => (
                <li key={l.href}>
                  <Link href={l.href} className="text-sm text-zinc-400 transition hover:text-zinc-100">
                    {l.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/[0.06]">
        <div className="mx-auto flex max-w-7xl flex-col gap-2 px-5 py-6 text-xs text-zinc-600 sm:flex-row sm:justify-between lg:px-8">
          <p>© {new Date().getFullYear()} PixelForge AI. All rights reserved.</p>
          <p>Sample artwork in this site was generated for PixelForge AI. Ghibli-inspired styles are original and not affiliated with any studio.</p>
        </div>
      </div>
    </footer>
  );
}
