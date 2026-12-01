// ═══════════════════════════════════════════════════════════
// useDataControls — backup files and app updates, as the settings use them
// ═══════════════════════════════════════════════════════════
//
// Wraps useBackup, useAutoBackup and useAutoUpdate so each action reports its
// outcome in a toast, and hands the settings screen two small objects instead
// of a dozen separate props.

import { useMemo, useRef } from "react";
import { useAutoBackup } from "./useAutoBackup";
import { useAutoUpdate, type UpdateStatus } from "./useAutoUpdate";
import { useBackup } from "./useBackup";
import type { ToastAction } from "./useToast";

export interface BackupControls {
  isExporting: boolean;
  isImporting: boolean;
  /** When the last automatic backup was written (ISO), if ever. */
  lastAutoBackup: string | null;
  exportData: () => void;
  importData: () => void;
  backupNow: () => void;
  openBackupFolder: () => void;
}

export interface UpdateControls {
  status: UpdateStatus;
  check: () => void;
  install: () => void;
}

interface DataControlsOptions {
  autoBackup: boolean;
  autoUpdateCheck: boolean;
  today: string;
  showToast: (message: string, action?: ToastAction) => void;
}

export function useDataControls({ autoBackup, autoUpdateCheck, today, showToast }: DataControlsOptions) {
  const { exportData, importData, isExporting, isImporting } = useBackup();
  const { lastBackup, backupNow, openBackupFolder } = useAutoBackup(autoBackup, today);

  const installUpdateRef = useRef<() => void>(() => undefined);
  const { status, checkForUpdate, installUpdate } = useAutoUpdate({
    autoCheck: autoUpdateCheck,
    onAvailable: version => showToast(`새 버전 ${version}이(가) 나왔어요`, {
      label: "설치",
      onAction: () => installUpdateRef.current(),
    }),
  });
  installUpdateRef.current = () => void installUpdate();

  const backup = useMemo<BackupControls>(() => ({
    isExporting,
    isImporting,
    lastAutoBackup: lastBackup,
    exportData: () => void exportData().then(result => {
      if (result) showToast(result.message);
    }),
    // A successful import reloads the window and reports itself afterwards.
    importData: () => void importData().then(result => {
      if (result && !result.ok) showToast(result.message);
    }),
    backupNow: () => void backupNow().then(result => showToast(result.message)),
    openBackupFolder: () => void openBackupFolder().then(result => {
      if (result) showToast(result.message);
    }),
  }), [isExporting, isImporting, lastBackup, exportData, importData, backupNow, openBackupFolder, showToast]);

  const update = useMemo<UpdateControls>(() => ({
    status,
    check: checkForUpdate,
    install: () => void installUpdate(),
  }), [status, checkForUpdate, installUpdate]);

  return { backup, update };
}
