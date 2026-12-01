import { invoke } from "@tauri-apps/api/core";

/**
 * Ring the reminder chime from the app itself (its own slider in the volume
 * mixer, not the often-muted "System Sounds"). A reminder stays quiet while
 * Windows' Do Not Disturb is on; a `preview` always plays. Resolves to whether
 * it played.
 */
export const playReminderSound = (preview = false): Promise<boolean> =>
  invoke<boolean>("play_reminder_sound", { preview });
