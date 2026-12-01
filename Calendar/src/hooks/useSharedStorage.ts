// ═══════════════════════════════════════════════════════════
// Shared storage — values the app's windows read and write together
// ═══════════════════════════════════════════════════════════
//
// The calendar window, the memo window and each detached memo window are
// separate pages over one localStorage. A page hears about another page's save
// through a `storage` event, and those events arrive late. Two rules keep the
// windows from undoing each other (invariant 35 in PROJECT_PROMPT.md):
//
//  1. On an event, read what is stored *now*, not `event.newValue`: the other
//     window may have saved again since the event was queued.
//  2. Never save back a value that came from storage. A window that did used to
//     echo an older copy over the text being typed in another window (lost
//     characters, broken Hangul composition).
//
// Every cross-window value goes through these two hooks so the rules live in
// one place.

import { useEffect, useRef, useState } from "react";
import { persistItem } from "../utils";

interface StorageListenerOptions {
  /** Also react to `localStorage.clear()` (an event with a null key). Default true. */
  includeClear?: boolean;
}

/** Call `onChange` with the current stored value whenever another window changes `key`. */
export function useStorageListener(
  key: string,
  onChange: (raw: string | null) => void,
  { includeClear = true }: StorageListenerOptions = {}
): void {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key !== key && !(includeClear && event.key === null)) return;
      onChangeRef.current(localStorage.getItem(key));
    };

    window.addEventListener("storage", handleStorage);
    return () => window.removeEventListener("storage", handleStorage);
  }, [key, includeClear]);
}

/**
 * React state kept in localStorage under `key` and shared with the other
 * windows: saved (with the disk mirror) when this window changes it, replaced
 * without saving when another window does.
 *
 * `load` gives the starting value; `parse` turns what another window stored
 * into a value (it may throw on garbage, which is then ignored).
 */
export function useSharedJsonState<T>(
  key: string,
  load: () => T,
  parse: (raw: string | null) => T
) {
  const [value, setValue] = useState<T>(load);
  // The JSON this window last read from or wrote to storage.
  const syncedJsonRef = useRef<string | null>(localStorage.getItem(key));

  useEffect(() => {
    const json = JSON.stringify(value);
    if (json === syncedJsonRef.current) return;

    syncedJsonRef.current = json;
    try {
      persistItem(key, json);
    } catch (error) {
      console.error(`Failed to save ${key}:`, error);
    }
  }, [key, value]);

  useStorageListener(key, raw => {
    if (raw === syncedJsonRef.current) return;

    try {
      const next = parse(raw);
      // Taken from storage, so the save effect must not write it back.
      syncedJsonRef.current = JSON.stringify(next);
      setValue(next);
    } catch {
      // ignore invalid external storage changes
    }
  });

  return [value, setValue] as const;
}
