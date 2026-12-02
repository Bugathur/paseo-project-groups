import { useEffect, useRef } from "react";

/** Reveal native navigation/first-workspace handoff once, without undoing a later manual fold. */
export function useRevealActiveWorkspace(input: {
  workspaceKey: string | null;
  projectKey: string | undefined;
  projectKeys: Iterable<string>;
  ready: boolean;
  reveal(projectKey: string): void;
}) {
  const previous = useRef(input.workspaceKey);
  const pending = useRef<string | null>(null);
  const knownProjects = useRef(new Set(input.projectKeys));
  useEffect(() => {
    if (previous.current !== input.workspaceKey) {
      previous.current = input.workspaceKey;
      pending.current = input.workspaceKey;
    }
    if (!input.ready) return;
    const firstWorkspace = !!input.projectKey && !knownProjects.current.has(input.projectKey);
    if (input.workspaceKey && input.projectKey && (pending.current === input.workspaceKey || firstWorkspace)) {
      pending.current = null;
      input.reveal(input.projectKey);
    }
    for (const key of input.projectKeys) knownProjects.current.add(key);
  }, [input.workspaceKey, input.projectKey, input.projectKeys, input.ready, input.reveal]);
}
