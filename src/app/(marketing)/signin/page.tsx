import { Info } from "lucide-react";
import { Button, LinkButton, Logo } from "@/components/ui";

export const metadata = { title: "Sign in — PixelForge AI" };

export default function SignInPage() {
  return (
    <section className="mx-auto flex max-w-md flex-col items-center px-5 py-20">
      <div className="w-full rounded-3xl border border-white/[0.08] bg-zinc-900/60 p-8 shadow-2xl shadow-black/40">
        <div className="flex justify-center">
          <Logo />
        </div>
        <h1 className="mt-6 text-center text-xl font-semibold text-zinc-50">Sign in to PixelForge</h1>
        <p className="mt-2 text-center text-sm text-zinc-500">Accounts are on the roadmap. For now the studio runs as a guest with a shared library on this server.</p>

        <form className="mt-7 space-y-3">
          <label className="block text-xs font-medium text-zinc-400">
            Email
            <input disabled type="email" placeholder="you@example.com" className="mt-1.5 h-10 w-full rounded-xl border border-white/[0.09] bg-zinc-950/60 px-3 text-sm text-zinc-300 placeholder:text-zinc-600 disabled:opacity-60" />
          </label>
          <label className="block text-xs font-medium text-zinc-400">
            Password
            <input disabled type="password" placeholder="••••••••" className="mt-1.5 h-10 w-full rounded-xl border border-white/[0.09] bg-zinc-950/60 px-3 text-sm text-zinc-300 placeholder:text-zinc-600 disabled:opacity-60" />
          </label>
          <Button type="submit" disabled className="w-full">
            Sign in (coming soon)
          </Button>
        </form>

        <div className="mt-6 flex gap-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-xs leading-relaxed text-zinc-500">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400" />
          Authentication is not implemented in this build. No credentials are collected.
        </div>

        <LinkButton href="/studio/create" variant="primary" className="mt-6 w-full">
          Continue as guest
        </LinkButton>
      </div>
    </section>
  );
}
