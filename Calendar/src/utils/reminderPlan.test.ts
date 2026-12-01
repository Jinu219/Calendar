import { describe, expect, it } from "vitest";
import type { Todo } from "../types";
import { nextReminderMoment, planReminders, reminderMoment } from "./reminderPlan";

const settings = { reminderMinutesBefore: 10, allDayReminderTime: "09:00", todoDueReminder: true };
const today = "2026-12-01";

const base: Todo = {
  id: "a",
  date: today,
  title: "치과",
  done: false,
  color: "#fff",
  allDay: false,
  repeat: "none",
  startDate: today,
  endDate: today,
  startTime: "14:38",
  endTime: "15:00",
  sortOrder: 0,
};
const todo = (patch: Partial<Todo>): Todo => ({ ...base, ...patch });
const local = (h: number, m: number, day = 1) => new Date(2026, 11, day, h, m).getTime();

describe("planReminders", () => {
  it("puts a timed item at its start minus the lead, to the exact minute", () => {
    const plan = planReminders([todo({ reminderMinutes: 0 })], settings, today);

    expect(plan).toEqual([
      { key: "a__2026-12-01__14:38__0", moment: local(14, 38), title: "치과", body: "14:38 · 지금 시작해요" },
    ]);
  });

  it("uses the default lead when the item has none, and skips items with reminders off", () => {
    const plan = planReminders([todo({}), todo({ id: "b", reminderMinutes: null })], settings, today);

    expect(plan.map(reminder => [reminder.key, reminder.moment])).toEqual([["a__2026-12-01__14:38__10", local(14, 28)]]);
  });

  it("leaves out done items and subscribed calendars", () => {
    const plan = planReminders([todo({ done: true }), todo({ id: "c", sourceId: "feed" })], settings, today);

    expect(plan).toEqual([]);
  });

  it("includes tomorrow's items whose lead reaches into today", () => {
    const plan = planReminders(
      [todo({ id: "d", date: "2026-12-02", startDate: "2026-12-02", endDate: "2026-12-02", startTime: "09:00", reminderMinutes: 1440 })],
      settings,
      today
    );

    expect(plan.map(reminder => reminder.moment)).toEqual([local(9, 0)]);
  });

  it("adds the morning digest only when there is something to tell", () => {
    const allDay = todo({ id: "e", allDay: true, startTime: undefined, endTime: undefined, title: "대동제" });

    expect(planReminders([allDay], settings, today)).toEqual([
      { key: "allday__2026-12-01", moment: local(9, 0), title: "오늘 할 일 1개", body: "대동제" },
    ]);
    expect(planReminders([allDay], { ...settings, allDayReminderTime: "" }, today)).toEqual([]);
  });
});

describe("nextReminderMoment", () => {
  const plan = planReminders(
    [todo({ reminderMinutes: 0 }), todo({ id: "b", startTime: "15:10", reminderMinutes: 0 })],
    settings,
    today
  );

  it("is the earliest moment still ahead", () => {
    expect(nextReminderMoment(plan, local(14, 0), new Set())).toBe(local(14, 38));
    expect(nextReminderMoment(plan, local(14, 38), new Set())).toBe(local(15, 10));
  });

  it("skips what was already announced and is null when nothing is left", () => {
    expect(nextReminderMoment(plan, local(14, 0), new Set(["a__2026-12-01__14:38__0"]))).toBe(local(15, 10));
    expect(nextReminderMoment(plan, local(16, 0), new Set())).toBeNull();
  });

  it("counts minutes in local time", () => {
    expect(reminderMoment(today, "00:05", 10)).toBe(local(23, 55, 0));
  });
});
