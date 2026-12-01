// ═══════════════════════════════════════════════════════════
// useCalendarNavigation — which view, which day, which stretch of time
// ═══════════════════════════════════════════════════════════
//
// The calendar (FullCalendar) and the timeline move differently: the calendar
// is driven through its API, the timeline through its own anchor day. This
// keeps both in step with the selected day and gives the title bar its text.

import { useCallback, useMemo, useState } from "react";
import type { CalendarApi } from "@fullcalendar/core";
import type { VisibleDatesInfo } from "../components/CalendarView";
import type { CalendarViewType, TimelineSpan } from "../types";
import { formatTimelineTitle, getTimelineRange, getWeekNumber, shiftTimelineAnchor } from "../utils";

const NAV_UNITS = { day: "날", week: "주", month: "달" } as const;

const initialVisibleDates = (): VisibleDatesInfo => {
  const now = new Date();
  return {
    start: new Date(now.getFullYear(), now.getMonth() - 1, 1),
    end: new Date(now.getFullYear(), now.getMonth() + 2, 1),
    currentStart: new Date(now.getFullYear(), now.getMonth(), 1),
    viewType: "dayGridMonth",
  };
};

export function useCalendarNavigation(today: string, timelineSpan: TimelineSpan) {
  const [view, setView] = useState<CalendarViewType>("dayGridMonth");
  const [timelineAnchor, setTimelineAnchor] = useState<string>(today);
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [calendarApi, setCalendarApi] = useState<CalendarApi | null>(null);
  const [visibleDates, setVisibleDates] = useState<VisibleDatesInfo>(initialVisibleDates);

  const timelineRange = useMemo(() => getTimelineRange(timelineAnchor, timelineSpan), [timelineAnchor, timelineSpan]);

  const { viewTitle, viewMonth } = useMemo(() => {
    if (view === "timeline") {
      return {
        viewTitle: formatTimelineTitle(timelineAnchor, timelineSpan),
        viewMonth: timelineAnchor.slice(0, 7),
      };
    }

    const start = visibleDates.currentStart;
    const yearMonth = `${start.getFullYear()}년 ${start.getMonth() + 1}월`;

    return {
      viewTitle: visibleDates.viewType === "timeGridWeek"
        ? `${yearMonth} ${getWeekNumber(start)}주차`
        : yearMonth,
      viewMonth: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`,
    };
  }, [view, timelineAnchor, timelineSpan, visibleDates]);

  /** What ◀ / ▶ step over: 달, 주, or the timeline's span. */
  const navUnit = view === "dayGridMonth" ? "달" : view === "timeGridWeek" ? "주" : NAV_UNITS[timelineSpan];

  const handlePrevious = useCallback(() => {
    if (view === "timeline") {
      setTimelineAnchor(d => shiftTimelineAnchor(d, timelineSpan, -1));
    } else {
      calendarApi?.prev();
    }
  }, [view, calendarApi, timelineSpan]);

  const handleNext = useCallback(() => {
    if (view === "timeline") {
      setTimelineAnchor(d => shiftTimelineAnchor(d, timelineSpan, 1));
    } else {
      calendarApi?.next();
    }
  }, [view, calendarApi, timelineSpan]);

  const goToDate = useCallback((date: string) => {
    setSelectedDate(date);
    setTimelineAnchor(date);
    calendarApi?.gotoDate(date);
  }, [calendarApi]);

  const handleToday = useCallback(() => goToDate(today), [goToDate, today]);

  const handleJumpToMonth = useCallback((month: string) => {
    const firstDay = `${month}-01`;

    if (view === "timeline") {
      setTimelineAnchor(firstDay);
    } else {
      calendarApi?.gotoDate(firstDay);
    }
  }, [view, calendarApi]);

  const handleViewChange = useCallback((nextView: CalendarViewType) => {
    // The timeline opens centred on whatever day is selected.
    if (nextView === "timeline") setTimelineAnchor(selectedDate);
    setView(nextView);
  }, [selectedDate]);

  const handleDatesChange = useCallback((info: VisibleDatesInfo) => {
    setVisibleDates(prev =>
      prev.start.getTime() === info.start.getTime() &&
      prev.end.getTime() === info.end.getTime() &&
      prev.viewType === info.viewType
        ? prev
        : info
    );
  }, []);

  /** A new timeline span starts around the selected day. */
  const recentreTimeline = useCallback(() => setTimelineAnchor(selectedDate), [selectedDate]);

  return {
    view,
    selectedDate,
    setSelectedDate,
    timelineAnchor,
    timelineRange,
    visibleDates,
    viewTitle,
    viewMonth,
    navUnit,
    setCalendarApi,
    goToDate,
    handlePrevious,
    handleNext,
    handleToday,
    handleJumpToMonth,
    handleViewChange,
    handleDatesChange,
    recentreTimeline,
  };
}
