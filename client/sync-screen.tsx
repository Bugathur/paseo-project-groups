import { useHosts, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { SettingsAction, SettingsCard, SettingsSection } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Text, View } from "react-native";
import { getSyncCoordinator } from "./sync-coordinator";
import { SyncCache, useSyncStatus } from "./sync-settings";

export function SyncSettings({ theme }: PluginSurfaceProps) {
  const state = useSyncStatus();
  const hosts = useHosts();
  const coordinator = getSyncCoordinator();
  const [selected, setSelected] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [restore, setRestore] = useState<string | null>(null);
  const label = (id: string) => hosts.find((host) => host.serverId === id)?.label || id;
  async function run(work: () => Promise<unknown>) {
    setProblem(null);
    try { await work(); }
    catch (error) { setProblem(error instanceof Error ? error.message : String(error)); }
  }
  return (
    <View style={{ gap: 16 }}>
      <SyncCache />
      <SettingsSection title="Configuration synchronization">
        <Text style={{ color: theme.colors.foregroundMuted }}>
          Groups, project placement and colors synchronize through this open Paseo client.
          Appearance and folding stay on each device. Install a sync-capable plugin on every server.
        </Text>
        <SettingsCard>
          <SettingsAction
            label={state.conflict ? "Conflicting configurations — automatic delivery paused" :
              state.retained.length ? "Configuration synchronization enabled" : "Choose the initial source server"}
            hint={state.busy ? "Synchronizing…" : "Disconnected servers receive updates when a client can reach them."}
            actionLabel="Refresh"
            onPress={() => void run(() => coordinator.refresh())}
          />
        </SettingsCard>
        {problem || state.error ? <Text style={{ color: theme.colors.statusDanger }}>{problem || state.error}</Text> : null}
      </SettingsSection>
      <SettingsSection title="Plugin installations">
        {state.peers.map((peer) => {
          const current = peer.state;
          const id = current?.serverId;
          return (
            <SettingsCard key={peer.key}>
              <SettingsAction
                label={id ? label(id) : "Connecting to plugin installation…"}
                hint={peer.error ?? (current ?
                  `Plugin ${current.pluginVersion} · ${current.snapshot ? `revision ${current.snapshot.id.slice(0, 8)} · ${current.snapshot.config.groups.groups.length} groups` : "not initialized"} · ${current.backupCount} backups` : "Reading server status")}
                actionLabel={id && !peer.error ? "Use as source…" : "Retry"}
                onPress={() => { if (id && !peer.error) setSelected(id); else void coordinator.refresh(); }}
              />
              {id && current && current.backupCount > 0 ? <SettingsAction
                label="Recovery"
                hint="Restore the latest configuration saved before a change on this server."
                actionLabel="Restore…"
                onPress={() => setRestore(id)}
              /> : null}
            </SettingsCard>
          );
        })}
        {hosts.filter((host) => !state.peers.some((peer) => peer.state?.serverId === host.serverId)).map((host) => (
          <Text key={host.serverId} style={{ color: theme.colors.foregroundMuted }}>
            {host.label}: {host.status !== "online" ? "not connected" : "no sync-capable installation registered"}
          </Text>
        ))}
      </SettingsSection>
      {selected ? <SettingsSection title="Confirm source selection">
        <SettingsCard>
          <SettingsAction
            label={`Use configuration from ${label(selected)}?`}
            hint="Its groups and colors will replace the configuration on all currently reachable participating servers. Previous contents are backed up. This also resolves observed conflicts."
            actionLabel="Confirm source"
            onPress={() => { const id = selected; setSelected(null); void run(() => coordinator.useSource(id)); }}
          />
          <SettingsAction label="Keep current configuration" actionLabel="Cancel" onPress={() => setSelected(null)} />
        </SettingsCard>
      </SettingsSection> : null}
      {restore ? <SettingsSection title="Confirm recovery">
        <SettingsCard>
          <SettingsAction
            label={`Restore the latest backup on ${label(restore)}?`}
            hint="Creates a new revision. It synchronizes normally; concurrent branches are preserved as conflicts."
            actionLabel="Restore backup"
            onPress={() => { const id = restore; setRestore(null); void run(() => coordinator.restore(id)); }}
          />
          <SettingsAction label="Keep current configuration" actionLabel="Cancel" onPress={() => setRestore(null)} />
        </SettingsCard>
      </SettingsSection> : null}
    </View>
  );
}
