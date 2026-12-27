import { CreativeGallery, FinalCTA, PageHero } from "@/components/landing/sections";

export const metadata = { title: "Explore — PixelForge AI" };

export default function ExplorePage() {
  return (
    <>
      <PageHero
        eyebrow="Explore"
        title="See what the studio can make"
        subtitle="Browse original examples across portraits, Ghibli-inspired illustration, photography, products, posters and logos. Use any prompt as a starting point."
      />
      <CreativeGallery />
      <FinalCTA />
    </>
  );
}
