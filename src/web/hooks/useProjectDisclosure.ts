import { useState } from 'react';

function readFlags(prefix: string | undefined): Set<string> {
  if (!prefix) return new Set();
  try {
    return new Set(
      Object.keys(localStorage)
        .filter((key) => key.startsWith(prefix) && localStorage.getItem(key) === '1')
        .map((key) => key.slice(prefix.length)),
    );
  } catch {
    return new Set();
  }
}

export function useProjectDisclosure(scope: string | undefined) {
  const [collapsedProjects, setCollapsed] = useSidebarFlags(
    scope ? `covro.sidebar.collapsed:${scope}:` : undefined,
  );
  return { collapsedProjects, setCollapsed };
}

export function usePinnedThreads(scope: string | undefined) {
  const [pinned, setPinned] = useSidebarFlags(scope ? `covro.sidebar.pinned:${scope}:` : undefined);
  return { pinned, setPinned };
}

function useSidebarFlags(prefix: string | undefined) {
  const [state, setState] = useState(() => ({ prefix, flags: readFlags(prefix) }));
  if (state.prefix !== prefix) {
    setState({ prefix, flags: readFlags(prefix) });
  }
  const setFlag = (id: string, enabled: boolean) => {
    setState((previous) => {
      const next = new Set(previous.flags);
      if (enabled) next.add(id);
      else next.delete(id);
      return { prefix, flags: next };
    });
    if (!prefix) return;
    try {
      const key = prefix + id;
      if (enabled) localStorage.setItem(key, '1');
      else localStorage.removeItem(key);
    } catch {
      // The preference still works for this page in browsers that block storage.
    }
  };
  return [state.flags, setFlag] as const;
}
