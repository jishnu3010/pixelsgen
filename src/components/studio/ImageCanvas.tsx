"use client";

import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";

export type Point = [number, number];
export type Stroke = Point[];

export const BRUSH = 0.045;

/** Renders the brush strokes into a PNG mask (transparent = area to edit), at the image's natural size. */
export function exportMask(strokes: Stroke[], width: number, height: number): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.reject(new Error("Canvas is not available in this browser."));
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = "destination-out";
  ctx.strokeStyle = "#000";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.lineWidth = BRUSH * width;
  for (const stroke of strokes) {
    if (stroke.length === 0) continue;
    ctx.beginPath();
    ctx.moveTo(stroke[0][0] * width, stroke[0][1] * height);
    for (const [x, y] of stroke.slice(1)) ctx.lineTo(x * width, y * height);
    if (stroke.length === 1) ctx.lineTo(stroke[0][0] * width + 0.1, stroke[0][1] * height);
    ctx.stroke();
  }
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Mask export failed."))), "image/png"),
  );
}

export function ImageCanvas({
  src,
  alt = "Uploaded image",
  painting = false,
  strokes = [],
  onStrokesChange,
  onImageSize,
}: {
  src: string;
  alt?: string;
  painting?: boolean;
  strokes?: Stroke[];
  onStrokesChange?: (strokes: Stroke[]) => void;
  onImageSize?: (width: number, height: number) => void;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const current = useRef<Stroke | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const el = imgRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size.w || !size.h) return;
    canvas.width = size.w;
    canvas.height = size.h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, size.w, size.h);
    ctx.strokeStyle = "rgba(255, 92, 122, 0.55)";
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.lineWidth = BRUSH * size.w;
    const all = current.current ? [...strokes, current.current] : strokes;
    for (const stroke of all) {
      if (stroke.length === 0) continue;
      ctx.beginPath();
      ctx.moveTo(stroke[0][0] * size.w, stroke[0][1] * size.h);
      for (const [x, y] of stroke.slice(1)) ctx.lineTo(x * size.w, y * size.h);
      if (stroke.length === 1) ctx.lineTo(stroke[0][0] * size.w + 0.1, stroke[0][1] * size.h);
      ctx.stroke();
    }
  }, [strokes, size, tick]);

  function pos(e: ReactPointerEvent<HTMLCanvasElement>): Point {
    const rect = e.currentTarget.getBoundingClientRect();
    return [
      Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    ];
  }

  return (
    <div className="relative inline-block max-w-full select-none">
      <img
        ref={imgRef}
        src={src}
        alt={alt}
        draggable={false}
        onLoad={(e) => {
          const el = e.currentTarget;
          onImageSize?.(el.naturalWidth, el.naturalHeight);
          setSize({ w: el.clientWidth, h: el.clientHeight });
        }}
        className="block max-h-[62vh] max-w-full rounded-xl object-contain"
      />
      <canvas
        ref={canvasRef}
        className="absolute inset-0 h-full w-full touch-none rounded-xl"
        style={{ cursor: painting ? "crosshair" : "default", pointerEvents: painting ? "auto" : "none" }}
        onPointerDown={(e) => {
          if (!painting) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          current.current = [pos(e)];
          setTick((t) => t + 1);
        }}
        onPointerMove={(e) => {
          if (!current.current) return;
          current.current.push(pos(e));
          setTick((t) => t + 1);
        }}
        onPointerUp={() => {
          if (!current.current) return;
          const finished = current.current;
          current.current = null;
          onStrokesChange?.([...strokes, finished]);
        }}
      />
      {painting && (
        <span className="pointer-events-none absolute left-3 top-3 rounded-lg bg-zinc-950/80 px-2.5 py-1 text-[11px] text-rose-200 backdrop-blur">
          Paint over the area to change
        </span>
      )}
    </div>
  );
}

/** Drag-to-compare slider between an original and a generated image. */
export function BeforeAfterSlider({ beforeSrc, afterSrc }: { beforeSrc: string; afterSrc: string }) {
  const [pct, setPct] = useState(50);
  const [dragging, setDragging] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  function update(clientX: number) {
    const rect = box.current?.getBoundingClientRect();
    if (!rect) return;
    setPct(Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100)));
  }

  return (
    <div
      ref={box}
      className="relative mx-auto w-full max-w-3xl touch-none select-none overflow-hidden rounded-2xl border border-white/10 bg-zinc-950"
      onPointerDown={(e) => {
        setDragging(true);
        e.currentTarget.setPointerCapture(e.pointerId);
        update(e.clientX);
      }}
      onPointerMove={(e) => dragging && update(e.clientX)}
      onPointerUp={() => setDragging(false)}
      onPointerCancel={() => setDragging(false)}
    >
      <img src={afterSrc} alt="Generated result" className="block h-auto w-full object-contain" draggable={false} />
      <img
        src={beforeSrc}
        alt="Original"
        draggable={false}
        className="absolute inset-0 h-full w-full object-contain"
        style={{ clipPath: `inset(0 ${100 - pct}% 0 0)` }}
      />
      <div className="absolute inset-y-0 w-px bg-white/90 shadow-[0_0_12px_rgba(0,0,0,0.5)]" style={{ left: `${pct}%` }}>
        <span className="absolute left-1/2 top-1/2 grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-white text-zinc-900 shadow-lg">
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <path d="M9 6l-6 6 6 6M15 6l6 6-6 6" />
          </svg>
        </span>
      </div>
      <span className="absolute left-3 top-3 rounded-md bg-zinc-950/70 px-2 py-1 text-[11px] text-zinc-200 backdrop-blur">Original</span>
      <span className="absolute right-3 top-3 rounded-md bg-zinc-950/70 px-2 py-1 text-[11px] text-amber-200 backdrop-blur">Result</span>
    </div>
  );
}
