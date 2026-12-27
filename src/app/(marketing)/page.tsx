import { CreativeGallery, FinalCTA, Features, Hero, HowItWorks, ToolsGrid } from "@/components/landing/sections";

export default function HomePage() {
  return (
    <>
      <Hero />
      <CreativeGallery />
      <ToolsGrid />
      <HowItWorks />
      <Features />
      <FinalCTA />
    </>
  );
}
