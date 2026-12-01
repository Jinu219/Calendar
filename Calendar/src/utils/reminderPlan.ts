// ═══════════════════════════════════════════════════════════
// Reminder plan — which notifications fall due, and when
// ═══════════════════════════════════════════════════════════
//
// Pure: given the items, the settings and today's date, list every reminder
// that can fall due around today with its exact moment. useReminders announces
// the ones whose moment has passed and asks Rust to wake it at the next one.

import type { AgendaItem, Settings, Todo } from "../types";
import { parseLocalDate, shiftDate, timeToMinutes } from "./dateUtils";
import { getAgendaForDate, getTodoStartTime } from "./todoUtils";

export interface PlannedReminder {
  /** Stable per occurrence and lead, so a reminder is announced once. */
  key: string;
  /** Epoch milliseconds (local time) when it falls due. */
  moment: number;
  title: string;
  body: string;
}

type ReminderSettings = Pick<Settings, "reminderMinutesBefore" | "allDayReminderTime" | "todoDueReminder">;

export const reminderMoment = (dateStr: string, time: string, minutesBefore = 0): number => {
  const moment = parseLocalDate(dateStr);
  moment.setMinutes(timeToMinutes(time) - minutesBefore);
  return moment.getTime();
};

const leadLabel = (minutes: number): string => {
  if (minutes === 0) return "지금 시작해요";
  if (minutes === 1440) return "내일 이 시간에 시작해요";
  return minutes >= 60 ? `${minutes / 60}시간 후 시작해요` : `${minutes}분 후 시작해요`;
};

const titlesOf = (items: AgendaItem[]): string => {
  const titles = items.map(item => item.todo.title);
  return titles.length > 3 ? `${titles.slice(0, 3).join(", ")} 외 ${titles.length - 3}개` : titles.join(", ");
};

/**
 * Every reminder that can fall due between yesterday (when asked) and the end
 * of today: timed items of yesterday/today/tomorrow with their lead times
 * (tomorrow because "하루 전" and a 00:05 item with a 10-minute lead fire
 * today), and the morning digest of today's all-day items and tomorrow's
 * deadlines. Subscribed calendars, done items and items without a time or with
 * reminders off are left out.
 */
export const planReminders = (
  todos: Todo[],
  settings: ReminderSettings,
  today: string,
  includeYesterday = false
): PlannedReminder[] => {
  const plan: PlannedReminder[] = [];
  const tomorrow = shiftDate(today, 1);
  // Subscribed calendars are someone else's schedule: no notifications for them.
  const own = todos.filter(todo => !todo.sourceId);
  const pendingOn = (date: string) => getAgendaForDate(own, date).filter(item => !item.done);
  const todayAgenda = pendingOn(today);

  const dates = includeYesterday ? [shiftDate(today, -1), today, tomorrow] : [today, tomorrow];
  for (const date of dates) {
    const agenda = date === today ? todayAgenda : pendingOn(date);

    for (const item of agenda) {
      // Multi-day items are announced once, on the day they start.
      if (item.occurrenceDate !== date) continue;

      const time = getTodoStartTime(item.todo);
      const lead = item.todo.reminderMinutes === undefined
        ? settings.reminderMinutesBefore
        : item.todo.reminderMinutes;

      if (!time || lead === null) continue;

      plan.push({
        key: `${item.todo.id}__${date}__${time}__${lead}`,
        moment: reminderMoment(date, time, lead),
        title: item.todo.title,
        body: `${time} · ${leadLabel(lead)}`,
      });
    }
  }

  if (settings.allDayReminderTime) {
    const digestAt = reminderMoment(today, settings.allDayReminderTime);
    const allDay = todayAgenda.filter(item => !getTodoStartTime(item.todo) && item.occurrenceDate === today);

    if (allDay.length > 0) {
      plan.push({ key: `allday__${today}`, moment: digestAt, title: `오늘 할 일 ${allDay.length}개`, body: titlesOf(allDay) });
    }

    if (settings.todoDueReminder) {
      const dueTomorrow = pendingOn(tomorrow).filter(item =>
        item.todo.kind === "todo" && item.occurrenceEndDate === tomorrow
      );

      if (dueTomorrow.length > 0) {
        plan.push({ key: `due__${today}`, moment: digestAt, title: `내일 마감 ${dueTomorrow.length}개`, body: titlesOf(dueTomorrow) });
      }
    }
  }

  return plan;
};

/** The earliest moment after `now` still to be announced, or null. */
export const nextReminderMoment = (
  plan: PlannedReminder[],
  now: number,
  announced: ReadonlySet<string>
): number | null => {
  let next: number | null = null;
  for (const reminder of plan) {
    if (reminder.moment > now && !announced.has(reminder.key) && (next === null || reminder.moment < next)) {
      next = reminder.moment;
    }
  }
  return next;
};
