import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "PixelForge AI — Your Imagination, Powered by AI",
  description:
    "Create stunning images, transform photographs, and bring your ideas to life with one creative AI studio.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#0a0a0c] text-zinc-100 antialiased selection:bg-amber-300/30">{children}</body>
    </html>
  );
}
