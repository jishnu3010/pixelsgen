"use client";

import { FolderOpen, Heart, Home, Layers, LayoutTemplate, Package, Palette, PenTool, Settings, Sparkles, Wand2, X } from "lucide-react";
import Link from "next/link";
import type { ComponentType } from "react";
import { Logo, cx } from "@/components/ui";
import type { StudioModeId } from "@/lib/studio-modes";

type Icon = ComponentType<{ className?: string }>;

const GROUPS: { title: string; items: { id: StudioModeId | "home"; href: string; label: string; icon: Icon }[] }[] = [
  {
    title: "Studio",
    items: [
      { id: "home", href: "/", label: "Home", icon: Home },
      { id: "create", href: "/studio/create", label: "Create Image", icon: Sparkles },
      { id: "edit", href: "/studio/edit", label: "Edit Image", icon: Wand2 },
      { id: "styles", href: "/studio/styles", label: "AI Styles", icon: Palette },
      { id: "background", href: "/studio/background", label: "Background Editor", icon: Layers },
      { id: "logo", href: "/studio/logo", label: "Logo Studio", icon: PenTool },
      { id: "poster", href: "/studio/poster", label: "Poster Studio", icon: LayoutTemplate },
      { id: "product", href: "/studio/product", label: "Product Photography", icon: Package },
    ],
  },
  {
    title: "Library",
    items: [
      { id: "creations", href: "/studio/creations", label: "My Creations", icon: FolderOpen },
      { id: "favorites", href: "/studio/favorites", label: "Favorites", icon: Heart },
      { id: "settings", href: "/studio/settings", label: "Settings", icon: Settings },
    ],
  },
];

export function Sidebar({ active, open, onClose }: { active: StudioModeId; open: boolean; onClose: () => void }) {
  return (
    <>
      {open && <div className="fixed inset-0 z-30 bg-black/60 backdrop-blur-sm lg:hidden" onClick={onClose} aria-hidden />}
      <aside
        className={cx(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-white/[0.07] bg-zinc-950 transition-transform duration-300 lg:static lg:z-auto lg:w-60 lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex h-16 items-center justify-between px-5">
          <Link href="/" aria-label="PixelForge AI home">
            <Logo />
          </Link>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/5 lg:hidden" aria-label="Close menu">
            <X className="h-4 w-4" />
          </button>
        </div>
        <nav className="flex-1 space-y-6 overflow-y-auto px-3 pb-6">
          {GROUPS.map((group) => (
            <div key={group.title}>
              <p className="px-3 pb-2 text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-600">{group.title}</p>
              <ul className="space-y-0.5">
                {group.items.map((item) => {
                  const isActive = item.id === active;
                  const Ico = item.icon;
                  return (
                    <li key={item.id}>
                      <Link
                        href={item.href}
                        onClick={onClose}
                        className={cx(
                          "flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors",
                          isActive ? "bg-white/[0.08] text-white" : "text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-100",
                        )}
                        aria-current={isActive ? "page" : undefined}
                      >
                        <Ico className={cx("h-4 w-4", isActive && "text-amber-300")} />
                        {item.label}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
        <div className="border-t border-white/[0.06] p-4">
          <p className="text-[11px] leading-relaxed text-zinc-500">Accounts are on the roadmap. Your library is stored on this server.</p>
        </div>
      </aside>
    </>
  );
}
