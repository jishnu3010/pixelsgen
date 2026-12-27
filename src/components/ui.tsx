import Link from "next/link";
import type { ButtonHTMLAttributes, ReactNode } from "react";

export function cx(...classes: (string | false | null | undefined)[]) {
  return classes.filter(Boolean).join(" ");
}

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-amber-400 text-zinc-950 hover:bg-amber-300 shadow-sm shadow-black/30",
  secondary: "bg-white/[0.06] text-zinc-100 border border-white/10 hover:bg-white/10 hover:border-white/20",
  ghost: "text-zinc-300 hover:text-white hover:bg-white/[0.06]",
  danger: "bg-red-500/10 text-red-300 border border-red-500/20 hover:bg-red-500/20",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs",
  md: "h-10 px-4 text-sm",
  lg: "h-12 px-6 text-base",
};

export function buttonClass(variant: ButtonVariant = "secondary", size: ButtonSize = "md", extra?: string) {
  return cx(
    "inline-flex items-center justify-center gap-2 rounded-xl font-medium whitespace-nowrap transition-all duration-200 disabled:cursor-not-allowed disabled:opacity-50 active:scale-[0.98]",
    VARIANTS[variant],
    SIZES[size],
    extra,
  );
}

export function Button(
  props: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize },
) {
  const { variant, size, className, ...rest } = props;
  return <button className={buttonClass(variant, size, className)} {...rest} />;
}

export function LinkButton({
  href,
  variant,
  size,
  className,
  children,
}: {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link href={href} className={buttonClass(variant, size, className)}>
      {children}
    </Link>
  );
}

export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "amber" | "green" | "red" }) {
  const tones = {
    neutral: "bg-white/[0.06] text-zinc-300 border-white/10",
    amber: "bg-amber-400/10 text-amber-300 border-amber-400/20",
    green: "bg-emerald-400/10 text-emerald-300 border-emerald-400/20",
    red: "bg-red-500/10 text-red-300 border-red-500/20",
  };
  return (
    <span className={cx("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium", tones[tone])}>
      {children}
    </span>
  );
}

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-2.5">
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-gradient-to-br from-amber-300 to-orange-500 text-zinc-950 shadow-md shadow-orange-950/40">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M5 20 L12 4 L19 20" />
          <path d="M8.5 14.5h7" />
        </svg>
      </span>
      {!compact && (
        <span className="font-semibold tracking-tight text-zinc-50">
          PixelForge <span className="text-amber-300">AI</span>
        </span>
      )}
    </span>
  );
}

export function SectionTitle({
  eyebrow,
  title,
  subtitle,
  align = "center",
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  align?: "center" | "left";
}) {
  return (
    <div className={cx("max-w-2xl", align === "center" && "mx-auto text-center")}>
      {eyebrow && <p className="text-xs font-medium uppercase tracking-[0.16em] text-amber-300/90">{eyebrow}</p>}
      <h2 className="mt-3 text-3xl font-semibold tracking-tight text-zinc-50 sm:text-4xl">{title}</h2>
      {subtitle && <p className="mt-4 text-base leading-relaxed text-zinc-400">{subtitle}</p>}
    </div>
  );
}
