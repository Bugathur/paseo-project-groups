import { useRpc } from "@getpaseo/plugin/client";
import { useEffect, useRef, useState } from "react";
import { projectIdsRpc } from "../../shared/rpc";
import { dropProjects, parseProjectKey } from "../model";
import type { SavePlacement } from "./types";

const PARENT_CHECK_DELAY_MS = 3000;
const PARENT_CHECK_RETRY_MS = 30_000;
export function MissingParentCheck({ missing, order, savePlacement, ready }: {
  missing: readonly string[]; order: readonly string[]; savePlacement: SavePlacement; ready: boolean;
}) {
  const projectIdsCall = useRpc(projectIdsRpc);
  // A parent missing from the list may still be loading or on a reconnecting host. Only the
  // daemon's own answer that it has no such project counts as a removal; any failure keeps the
  // links and tries again later.
  const latest = useRef({ order, savePlacement });
  latest.current = { order, savePlacement };
  const missingParents = missing.join("\n");
  const [parentCheck, setParentCheck] = useState(0);
  useEffect(() => {
    if (!missingParents || !ready) return;
    let cancelled = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const timer = setTimeout(() => {
      projectIdsCall({}).then(
        (daemon) => {
          if (cancelled) return;
          const listed = new Set(daemon.projectIds);
          const gone = missingParents.split("\n").filter((key) => {
            const parsed = parseProjectKey(key);
            return parsed !== null && parsed.hostId === daemon.serverId && !listed.has(parsed.projectId);
          });
          if (!gone.length) return;
          const { order, savePlacement } = latest.current;
          void savePlacement(({ groups, parents }) => dropProjects(groups, parents, gone, order), { quiet: true });
        },
        () => {
          if (!cancelled) retry = setTimeout(() => setParentCheck((count) => count + 1), PARENT_CHECK_RETRY_MS);
        },
      );
    }, PARENT_CHECK_DELAY_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      clearTimeout(retry);
    };
  }, [ready, missingParents, parentCheck, projectIdsCall]);

  return null;
}
