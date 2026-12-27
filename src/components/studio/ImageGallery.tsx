"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Download, Heart, ImageOff, Info, Trash2, Wand2, X } from "lucide-react";
import { useState } from "react";
import { Badge, cx } from "@/components/ui";
import type { Creation } from "@/services/api";

export function ImageGallery({
  items,
  compact = false,
  emptyText = "No images yet.",
  selectedId,
  onSelect,
  onFavorite,
  onDelete,
  onEdit,
}: {
  items: Creation[];
  compact?: boolean;
  emptyText?: string;
  selectedId?: string | null;
  onSelect?: (item: Creation) => void;
  onFavorite?: (item: Creation) => void;
  onDelete?: (item: Creation) => void;
  onEdit?: (item: Creation) => void;
}) {
  const [detail, setDetail] = useState<Creation | null>(null);

  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-white/10 px-6 py-12 text-center">
        <ImageOff className="h-6 w-6 text-zinc-600" />
        <p className="text-sm text-zinc-500">{emptyText}</p>
      </div>
    );
  }

  return (
    <>
      <div className={cx("grid gap-3", compact ? "grid-cols-3 sm:grid-cols-4" : "grid-cols-2 md:grid-cols-3 xl:grid-cols-4")}>
        {items.map((item) => (
          <motion.div
            key={item.id}
            layout
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className={cx(
              "group relative overflow-hidden rounded-xl border bg-zinc-900 transition-all duration-300",
              selectedId === item.id ? "border-amber-300/60" : "border-white/[0.08] hover:border-white/20",
            )}
          >
            <button type="button" onClick={() => (onSelect ? onSelect(item) : setDetail(item))} className="block aspect-square w-full overflow-hidden">
              <img src={item.url} alt={item.title} loading="lazy" className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.04]" />
            </button>
            {item.favorite && (
              <span className="pointer-events-none absolute left-2 top-2 grid h-6 w-6 place-items-center rounded-full bg-zinc-950/70 text-rose-300">
                <Heart className="h-3 w-3 fill-current" />
              </span>
            )}
            <div className="pointer-events-none absolute inset-x-0 bottom-0 flex items-center justify-between gap-1 bg-gradient-to-t from-zinc-950/90 to-transparent p-2 pt-8 opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100">
              <span className="truncate pr-1 text-[11px] text-zinc-200">{item.title}</span>
            </div>
            <div className="absolute right-1.5 top-1.5 flex gap-1 opacity-100 transition-opacity lg:opacity-0 lg:group-hover:opacity-100">
              {onFavorite && <IconBtn label={item.favorite ? "Unfavorite" : "Favorite"} onClick={() => onFavorite(item)}><Heart className={cx("h-3.5 w-3.5", item.favorite && "fill-current text-rose-300")} /></IconBtn>}
              {onEdit && <IconBtn label="Edit" onClick={() => onEdit(item)}><Wand2 className="h-3.5 w-3.5" /></IconBtn>}
              <IconBtn label="Details" onClick={() => setDetail(item)}><Info className="h-3.5 w-3.5" /></IconBtn>
              {onDelete && <IconBtn label="Delete" danger onClick={() => onDelete(item)}><Trash2 className="h-3.5 w-3.5" /></IconBtn>}
            </div>
          </motion.div>
        ))}
      </div>

      <AnimatePresence>
        {detail && (
          <motion.div
            className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setDetail(null)}
          >
            <motion.div
              initial={{ scale: 0.97, y: 8 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.97, y: 8 }}
              onClick={(e) => e.stopPropagation()}
              className="grid max-h-[90vh] w-full max-w-4xl overflow-hidden rounded-2xl border border-white/10 bg-zinc-950 md:grid-cols-[1.4fr_1fr]"
            >
              <div className="flex min-h-[260px] items-center justify-center bg-black/40 p-3">
                <img src={detail.url} alt={detail.title} className="max-h-[78vh] w-auto rounded-lg object-contain" />
              </div>
              <div className="flex flex-col gap-4 overflow-y-auto p-5">
                <div className="flex items-start justify-between gap-3">
                  <h3 className="font-semibold text-zinc-100">{detail.title}</h3>
                  <button type="button" onClick={() => setDetail(null)} className="rounded-lg p-1 text-zinc-400 hover:bg-white/5 hover:text-white" aria-label="Close">
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone="amber">{detail.task}</Badge>
                  {detail.style && <Badge>{detail.style}</Badge>}
                  <Badge>{detail.width}×{detail.height}</Badge>
                  {detail.quality && <Badge>{detail.quality}</Badge>}
                </div>
                <div className="space-y-1">
                  <p className="text-[11px] uppercase tracking-wider text-zinc-500">Prompt</p>
                  <p className="text-sm leading-relaxed text-zinc-300">{detail.prompt}</p>
                </div>
                <div className="space-y-1 text-xs text-zinc-500">
                  <p>Model: <span className="text-zinc-300">{detail.model}</span></p>
                  <p>Created: <span className="text-zinc-300">{new Date(detail.createdAt).toLocaleString()}</span></p>
                </div>
                <div className="mt-auto flex flex-wrap gap-2 pt-2">
                  <a href={detail.downloadUrl} download className="inline-flex h-9 items-center gap-2 rounded-xl bg-amber-400 px-3.5 text-sm font-medium text-zinc-950 hover:bg-amber-300">
                    <Download className="h-4 w-4" /> Download
                  </a>
                  {onEdit && (
                    <button type="button" onClick={() => { onEdit(detail); setDetail(null); }} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.06] px-3.5 text-sm text-zinc-100 hover:bg-white/10">
                      <Wand2 className="h-4 w-4" /> Edit
                    </button>
                  )}
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function IconBtn({ children, label, onClick, danger }: { children: React.ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      className={cx(
        "grid h-7 w-7 place-items-center rounded-lg bg-zinc-950/75 text-zinc-200 backdrop-blur transition hover:bg-zinc-900",
        danger && "hover:text-red-300",
      )}
    >
      {children}
    </button>
  );
}
