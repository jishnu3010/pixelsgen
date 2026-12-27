import { notFound } from "next/navigation";
import { StudioApp } from "@/components/studio/StudioApp";
import { STUDIO_MODES } from "@/lib/studio-modes";

export default async function StudioToolPage({ params }: { params: Promise<{ tool: string }> }) {
  const { tool } = await params;
  const mode = STUDIO_MODES.find((m) => m.id === tool);
  if (!mode) notFound();
  return <StudioApp key={mode.id} mode={mode.id} />;
}
