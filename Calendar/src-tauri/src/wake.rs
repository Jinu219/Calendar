//! An on-time wake-up for reminders.
//!
//! The page checks reminders on a 20-second timer, and WebView timers run even
//! slower while the widget is hidden, so a reminder used to arrive up to 20 s
//! after its minute. The page now tells Rust when the next reminder is due; a
//! native thread waits for that moment and emits `reminder-wake`, and the page
//! announces it right then.
//!
//! The wait checks the wall clock at least once a second instead of sleeping
//! the whole span: a sleeping thread doesn't count time the PC spent suspended,
//! and the clock may be changed meanwhile.

use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

const REMINDER_WAKE_EVENT: &str = "reminder-wake";
const MAX_STEP: Duration = Duration::from_secs(1);

/// Bumped by every request; a waiting thread whose request was replaced quits.
static GENERATION: AtomicU64 = AtomicU64::new(0);

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_millis() as u64)
        .unwrap_or(0)
}

/// How long to sleep before looking at the clock again, or None when it's time.
fn next_step(now_ms: u64, at_ms: u64) -> Option<Duration> {
    (now_ms < at_ms).then(|| Duration::from_millis(at_ms - now_ms).min(MAX_STEP))
}

/// Wake the page at `at_ms` (Unix milliseconds), replacing any earlier
/// request. `None` only cancels.
#[tauri::command]
pub fn schedule_reminder_wake(app: AppHandle, at_ms: Option<u64>) {
    let generation = GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    let Some(at_ms) = at_ms else {
        return;
    };

    std::thread::spawn(move || {
        loop {
            if GENERATION.load(Ordering::SeqCst) != generation {
                return;
            }
            match next_step(now_ms(), at_ms) {
                Some(step) => std::thread::sleep(step),
                None => break,
            }
        }
        if let Err(error) = app.emit(REMINDER_WAKE_EVENT, at_ms) {
            eprintln!("Failed to emit the reminder wake-up: {error}");
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_in_steps_of_at_most_a_second() {
        assert_eq!(next_step(1_000, 1_250), Some(Duration::from_millis(250)));
        assert_eq!(next_step(1_000, 61_000), Some(MAX_STEP));
    }

    #[test]
    fn fires_once_the_moment_has_come() {
        assert_eq!(next_step(5_000, 5_000), None);
        assert_eq!(next_step(5_001, 5_000), None);
    }
}
