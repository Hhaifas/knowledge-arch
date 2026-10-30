import { Suspense } from 'react';
import { WorkspaceView } from '@/components/workspace/workspace-view';

export default async function WorkspacePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <Suspense>
      <WorkspaceView workspaceId={id} />
    </Suspense>
  );
}
