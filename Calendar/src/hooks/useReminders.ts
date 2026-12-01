// ═══════════════════════════════════════════════════════════
// useReminders Hook — desktop notifications for upcoming todos
// ═══════════════════════════════════════════════════════════

import { useEffect, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  isPermissionGranted,
  requestPermission,
  sendNotification,
} from "@tauri-apps/plugin-notification";
import type { Settings, Todo } from "../types";
import {
  getLocalToday,
  nextReminderMoment,
  planReminders,
  playReminderSound,
  reminderMoment,
} from "../utils";

// The safety net. The exact moment comes from Rust (`schedule_reminder_wake`):
// a page timer alone fires up to a check interval late, and WebView timers are
// throttled further while the widget sits hidden in the tray.
const CHECK_INTERVAL_MS = 20_000;
// The PC may sleep. Anything due within this window since the last check is
// still announced instead of silently skipped.
const MAX_CATCH_UP_MS = 10 * 60_000;
const REMINDER_WAKE_EVENT = "reminder-wake";

export const useReminders = (todos: Todo[], settings: Settings) => {
  const firedRef = useRef<Set<string>>(new Set());
  const lastCheckRef = useRef<number | null>(null);
  const todosRef = useRef(todos);
  const settingsRef = useRef(settings);
  /** Re-plan the next wake-up after the items or settings change. */
  const rescheduleRef = useRef<(() => void) | null>(null);

  todosRef.current = todos;
  settingsRef.current = settings;

  useEffect(() => {
    if (!settings.remindersEnabled) return;

    let cancelled = false;
    // undefined = nothing asked of Rust yet; null = no wake-up pending.
    let wakeAt: number | null | undefined;

    const ensurePermission = async () => {
      try {
        const granted = await isPermissionGranted();
        if (!granted && !cancelled) {
          await requestPermission();
        }
      } catch (error) {
        console.error("Failed to check notification permission:", error);
      }
    };

    const requestWake = (at: number | null) => {
      if (at === wakeAt) return;
      wakeAt = at;
      invoke("schedule_reminder_wake", { atMs: at })
        .catch(error => console.error("Failed to schedule the reminder wake-up:", error));
    };

    const reschedule = () => {
      if (cancelled) return;
      const now = Date.now();
      const plan = planReminders(todosRef.current, settingsRef.current, getLocalToday());
      requestWake(nextReminderMoment(plan, now, firedRef.current));
    };

    const tick = async () => {
      const current = settingsRef.current;
      if (cancelled || !current.remindersEnabled) return;

      const now = Date.now();
      const since = Math.max(lastCheckRef.current ?? now - CHECK_INTERVAL_MS, now - MAX_CATCH_UP_MS);
      lastCheckRef.current = now;

      try {
        if (!await isPermissionGranted()) return;
      } catch {
        return;
      }

      const today = getLocalToday();
      // Yesterday too when the catch-up window reaches back past midnight
      // (the PC slept from 23:50 to 00:05: a 23:58 item is still due).
      const plan = planReminders(todosRef.current, current, today, since < reminderMoment(today, "00:00"));

      let announced = false;
      for (const reminder of plan) {
        if (reminder.moment <= since || reminder.moment > now || firedRef.current.has(reminder.key)) continue;
        firedRef.current.add(reminder.key);
        announced = true;
        // A silent toast: its own sound would play on the mixer's "System
        // Sounds", which is often muted. The app rings the chime itself below.
        sendNotification({ title: reminder.title, body: reminder.body });
      }

      // One chime per check, however many reminders came due together.
      if (announced && current.reminderSound) {
        playReminderSound().catch(error => console.error("Failed to play the reminder sound:", error));
      }

      requestWake(nextReminderMoment(plan, now, firedRef.current));
    };

    void ensurePermission();
    rescheduleRef.current = reschedule;

    const unlistenWake = listen(REMINDER_WAKE_EVENT, () => { void tick(); });
    void tick();
    const interval = window.setInterval(tick, CHECK_INTERVAL_MS);

    return () => {
      cancelled = true;
      rescheduleRef.current = null;
      window.clearInterval(interval);
      unlistenWake.then(unlisten => unlisten()).catch(console.error);
      invoke("schedule_reminder_wake", { atMs: null }).catch(console.error);
    };
  }, [settings.remindersEnabled]);

  // A new or moved item may now be the next one due.
  useEffect(() => {
    rescheduleRef.current?.();
  }, [todos, settings.reminderMinutesBefore, settings.allDayReminderTime, settings.todoDueReminder]);
};
