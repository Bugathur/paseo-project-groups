import type { PluginClientContext } from "@getpaseo/plugin/client";
import {
  syncApplyRpc, syncChanged, syncInitializeRpc, syncReadRpc, syncRestoreRpc,
} from "../shared/sync";
import { getSyncCoordinator } from "./sync-coordinator";

/** Runs for every loaded installation, not just the host whose sidebar is selected. */
export function registerSyncInstallation(client: PluginClientContext): () => void {
  const coordinator = getSyncCoordinator();
  const release = coordinator.register({
    read: () => client.rpc(syncReadRpc, {}),
    apply: (input) => client.rpc(syncApplyRpc, input),
    initialize: (input) => client.rpc(syncInitializeRpc, input),
    restore: (input) => client.rpc(syncRestoreRpc, input),
  });
  const subscription = client.subscribe(syncChanged, {}, () => { void coordinator.refresh(); });
  subscription.ready.catch(() => { void coordinator.refresh(); });
  const timer = setInterval(() => { void coordinator.refresh(); }, 30_000);
  return () => {
    clearInterval(timer);
    subscription();
    release();
  };
}
