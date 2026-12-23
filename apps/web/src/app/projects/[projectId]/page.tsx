import { ChapterWorkspace } from "@/components/chapter-workspace";

export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return <ChapterWorkspace projectId={projectId} />;
}
