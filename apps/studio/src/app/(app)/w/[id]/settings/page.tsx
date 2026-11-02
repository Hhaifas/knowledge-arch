import { SettingsView } from '@/components/settings/settings-view';

export default async function SettingsPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <SettingsView workspaceId={id} />;
}
