"use client";

import { Upload } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { cx } from "@/components/ui";

export const ACCEPTED_TYPES = ["image/png", "image/jpeg", "image/webp"];
export const MAX_BYTES = 10 * 1024 * 1024;

export function validateImageFile(file: File): string | null {
  if (!ACCEPTED_TYPES.includes(file.type)) return "Please choose a PNG, JPEG or WebP image.";
  if (file.size > MAX_BYTES) return "Images must be 10 MB or smaller.";
  return null;
}

/** Reads an image, downscales it and returns a JPEG data URL (used to hand images between pages). */
export function downscaleToDataUrl(file: File, max = 1536): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, max / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(url);
      resolve(canvas.toDataURL("image/jpeg", 0.92));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read that image."));
    };
    img.src = url;
  });
}

export function ImageUploader({
  onFile,
  title = "Drop an image here",
  hint = "PNG, JPEG or WebP · up to 10 MB",
  className,
}: {
  onFile: (file: File) => void;
  title?: string;
  hint?: string;
  className?: string;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function handle(file: File | undefined) {
    if (!file) return;
    const problem = validateImageFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    onFile(file);
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragging(false);
    handle(e.dataTransfer.files?.[0]);
  }

  return (
    <div className={className}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => inputRef.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cx(
          "group flex min-h-[260px] w-full cursor-pointer flex-col items-center justify-center gap-4 rounded-2xl border border-dashed p-8 text-center transition-all duration-300",
          dragging ? "border-amber-300/70 bg-amber-300/[0.06]" : "border-white/15 bg-white/[0.02] hover:border-white/25 hover:bg-white/[0.04]",
        )}
      >
        <span className="grid h-14 w-14 place-items-center rounded-2xl bg-white/[0.06] text-amber-300 transition-transform duration-300 group-hover:scale-105">
          <Upload className="h-6 w-6" />
        </span>
        <div>
          <p className="font-medium text-zinc-100">{title}</p>
          <p className="mt-1 text-sm text-zinc-500">{hint}</p>
        </div>
        <span className="rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs text-zinc-300">Browse files</span>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPTED_TYPES.join(",")}
          className="hidden"
          onChange={(e) => {
            handle(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </div>
      {error && <p className="mt-2 text-sm text-red-300">{error}</p>}
    </div>
  );
}
