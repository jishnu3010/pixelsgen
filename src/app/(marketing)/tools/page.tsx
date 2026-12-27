import { HowItWorks, PageHero, ToolsGrid } from "@/components/landing/sections";

export const metadata = { title: "AI Tools — PixelForge AI" };

export default function ToolsPage() {
  return (
    <>
      <PageHero
        eyebrow="AI tools"
        title="Every creative workflow, one place"
        subtitle="Generation, editing, styles, backgrounds, logos, posters and product photography. Each tool routes your request to the model pipeline built for it."
      />
      <ToolsGrid id="all-tools" />
      <HowItWorks />
    </>
  );
}
