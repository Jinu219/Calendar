//! The main window as a desktop widget.
//!
//! In the default desktop level the widget lives on the wallpaper: a watchdog
//! thread keeps it at the bottom of the z-order, lifts it on top only while the
//! desktop itself has focus (so it is still there after Win+D), and restores it
//! when Windows minimizes it. "항상 위" (`set_window_level("top")`) turns the
//! watchdog off and pins the window on top instead.
//!
//! On Windows the window also has a fixed size: the maximize box and resize
//! frame are removed and a subclassed window procedure vetoes Windows Snap
//! resizes (`snap_lock_wndproc`). Clicking it doesn't activate it
//! (WS_EX_NOACTIVATE). Closing it only hides it; the tray and the hotkey bring
//! it back.

use tauri::{AppHandle, Manager, WebviewWindow};

#[cfg(target_os = "windows")]
use std::{
    sync::{
        atomic::{AtomicBool, AtomicIsize, Ordering},
        Mutex,
    },
    thread,
    time::Duration,
};

#[cfg(target_os = "windows")]
use windows::Win32::{
    Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM},
    UI::WindowsAndMessaging::{
        CallWindowProcW, DefWindowProcW, GetClassNameW, GetForegroundWindow, GetWindowLongW,
        IsIconic, SetWindowLongPtrW, SetWindowLongW, SetWindowPos, ShowWindow, GWLP_WNDPROC,
        GWL_EXSTYLE, GWL_STYLE, HWND_BOTTOM, HWND_NOTOPMOST, HWND_TOPMOST, SWP_NOACTIVATE,
        SWP_NOMOVE, SWP_NOSIZE, SW_RESTORE, WINDOWPOS, WM_DPICHANGED, WM_WINDOWPOSCHANGING,
        WNDPROC, WS_EX_NOACTIVATE, WS_MAXIMIZEBOX, WS_THICKFRAME,
    },
};

const MAIN_WINDOW_LABEL: &str = "main";

/// False while the window is pinned "항상 위"; the watchdog then leaves it alone.
#[cfg(target_os = "windows")]
static DESKTOP_WIDGET_MODE: AtomicBool = AtomicBool::new(true);

#[cfg(target_os = "windows")]
static DESKTOP_WIDGET_WATCHDOG_STARTED: AtomicBool = AtomicBool::new(false);

/// The window's intended (width, height); anything else is a Windows Snap resize.
#[cfg(target_os = "windows")]
static FIXED_WINDOW_SIZE: Mutex<(i32, i32)> = Mutex::new((0, 0));

/// tao's own window procedure, which `snap_lock_wndproc` hands every message on to.
#[cfg(target_os = "windows")]
static ORIGINAL_WNDPROC: AtomicIsize = AtomicIsize::new(0);

pub(crate) fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN_WINDOW_LABEL)
}

/// Closing the widget only hides it; detached memo windows really close.
pub(crate) fn should_hide_on_close(window_label: &str) -> bool {
    window_label == MAIN_WINDOW_LABEL
}

/// Shows the main window at startup and, on Windows, turns it into the
/// fixed-size desktop widget with its z-order watchdog.
pub(crate) fn init(app: &AppHandle) {
    let Some(window) = main_window(app) else {
        return;
    };

    let _ = window.show();

    #[cfg(target_os = "windows")]
    {
        configure_main_window(&window);
        start_desktop_widget_watchdog(&window);
    }
}

/// Shows the main window, restoring it first if it is minimized. A minimized window
/// still reports itself as visible and has no taskbar button by default, so after
/// Win+D/Win+M in "항상 위" mode (the desktop-mode watchdog doesn't run there) the
/// tray and hotkey would otherwise have no way to bring it back.
pub(crate) fn reveal_main_window(window: &WebviewWindow) {
    if window.is_minimized().unwrap_or(false) {
        let _ = window.unminimize();
    }

    let _ = window.show();
}

pub(crate) fn toggle_main_window(app: &AppHandle) {
    let Some(window) = main_window(app) else {
        return;
    };

    let on_screen = window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false);

    if on_screen {
        let _ = window.hide();
    } else {
        reveal_main_window(&window);
    }
}

#[cfg(target_os = "windows")]
fn get_window_class_name(hwnd: HWND) -> String {
    let mut buffer = [0u16; 256];
    let length = unsafe { GetClassNameW(hwnd, &mut buffer) };

    if length <= 0 {
        return String::new();
    }

    String::from_utf16_lossy(&buffer[..length as usize])
}

/// Whether the desktop (wallpaper and icons) is the foreground window.
#[cfg(target_os = "windows")]
fn is_desktop_foreground() -> bool {
    let foreground = unsafe { GetForegroundWindow() };

    if foreground.0.is_null() {
        return false;
    }

    matches!(
        get_window_class_name(foreground).as_str(),
        "Progman" | "WorkerW" | "SHELLDLL_DefView"
    )
}

/// Vetoes any Windows Snap resize attempt (dragging to a screen edge, Win+Arrow, the
/// Snap Layouts flyout) by forcing the window back to its fixed size on every
/// WM_WINDOWPOSCHANGING. Position changes (ordinary dragging) are left untouched.
#[cfg(target_os = "windows")]
unsafe extern "system" fn snap_lock_wndproc(
    hwnd: HWND,
    msg: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    // Moving to a monitor with a different DPI scale legitimately needs a resize, so
    // the fixed size is re-synced here, before the original proc (tao) runs its
    // SetWindowPos for the new DPI. Doing it in WindowEvent::ScaleFactorChanged is
    // too early: tao raises that event before resizing, so outer_size() there is
    // still the old-DPI size and the veto below would block the DPI resize (a widget
    // restored onto a 100% monitor stayed 1.5x large). Windows' suggested rect is
    // used rather than the event's new_inner_size because on Windows 11 tao applies
    // exactly this rect; on Windows 10 tao's own size differs at most by rounding.
    if msg == WM_DPICHANGED {
        let suggested = lparam.0 as *const RECT;

        if !suggested.is_null() {
            let width = (*suggested).right - (*suggested).left;
            let height = (*suggested).bottom - (*suggested).top;

            if width > 0 && height > 0 {
                if let Ok(mut fixed) = FIXED_WINDOW_SIZE.lock() {
                    *fixed = (width, height);
                }
            }
        }
    }

    if msg == WM_WINDOWPOSCHANGING {
        let pos = lparam.0 as *mut WINDOWPOS;

        if !pos.is_null() {
            if let Ok(size) = FIXED_WINDOW_SIZE.lock() {
                let (width, height) = *size;

                if width > 0 && height > 0 {
                    (*pos).cx = width;
                    (*pos).cy = height;
                }
            }
        }
    }

    let original = ORIGINAL_WNDPROC.load(Ordering::SeqCst);

    if original != 0 {
        let original_proc: WNDPROC = std::mem::transmute(original);
        CallWindowProcW(original_proc, hwnd, msg, wparam, lparam)
    } else {
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }
}

/// Strips the maximize box and resize frame, makes the window non-activating, and
/// installs the snap lock at the current size. False when there is no native handle.
#[cfg(target_os = "windows")]
fn configure_main_window(window: &WebviewWindow) -> bool {
    let Ok(raw_hwnd) = window.hwnd() else {
        return false;
    };

    let hwnd = HWND(raw_hwnd.0);

    unsafe {
        let style = GetWindowLongW(hwnd, GWL_STYLE);
        let _ = SetWindowLongW(
            hwnd,
            GWL_STYLE,
            style & !(WS_MAXIMIZEBOX.0 as i32) & !(WS_THICKFRAME.0 as i32),
        );

        let extended_style = GetWindowLongW(hwnd, GWL_EXSTYLE);
        let _ = SetWindowLongW(
            hwnd,
            GWL_EXSTYLE,
            extended_style | WS_EX_NOACTIVATE.0 as i32,
        );
    }

    if let Ok(size) = window.outer_size() {
        if let Ok(mut fixed) = FIXED_WINDOW_SIZE.lock() {
            *fixed = (size.width as i32, size.height as i32);
        }

        unsafe {
            let previous =
                SetWindowLongPtrW(hwnd, GWLP_WNDPROC, snap_lock_wndproc as *const () as isize);
            ORIGINAL_WNDPROC.store(previous, Ordering::SeqCst);
        }
    }

    true
}

/// Every 300 ms in desktop mode: restore the widget if Windows minimized it, keep it
/// on top while the desktop has focus and at the bottom of the z-order otherwise.
/// Started once; `set_window_level` switches it on and off via DESKTOP_WIDGET_MODE.
#[cfg(target_os = "windows")]
fn start_desktop_widget_watchdog(window: &WebviewWindow) {
    if DESKTOP_WIDGET_WATCHDOG_STARTED.swap(true, Ordering::SeqCst) {
        return;
    }

    let Ok(raw_hwnd) = window.hwnd() else {
        return;
    };

    let hwnd_value = raw_hwnd.0 as isize;

    thread::spawn(move || loop {
        if DESKTOP_WIDGET_MODE.load(Ordering::SeqCst) {
            let hwnd = HWND(hwnd_value as *mut std::ffi::c_void);

            unsafe {
                if IsIconic(hwnd).as_bool() {
                    let _ = ShowWindow(hwnd, SW_RESTORE);
                }

                let target_level = if is_desktop_foreground() {
                    HWND_TOPMOST
                } else {
                    let _ = SetWindowPos(
                        hwnd,
                        HWND_NOTOPMOST,
                        0,
                        0,
                        0,
                        0,
                        SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                    );
                    HWND_BOTTOM
                };

                let _ = SetWindowPos(
                    hwnd,
                    target_level,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE,
                );
            }
        }

        thread::sleep(Duration::from_millis(300));
    });
}

/// `"top"` pins the widget on top ("항상 위"); anything else puts it back on the
/// desktop level, where the watchdog takes over again.
#[tauri::command]
pub fn set_window_level(app: AppHandle, level: String) -> bool {
    let Some(window) = main_window(&app) else {
        return false;
    };

    let always_on_top = level == "top";

    #[cfg(target_os = "windows")]
    DESKTOP_WIDGET_MODE.store(!always_on_top, Ordering::SeqCst);

    let _ = window.set_always_on_bottom(false);
    let _ = window.set_always_on_top(false);

    if always_on_top {
        let _ = window.set_always_on_top(true);
    } else {
        let _ = window.set_always_on_bottom(true);
    }

    let _ = window.show();
    true
}

#[tauri::command]
pub fn set_show_on_taskbar(app: AppHandle, show: bool) -> bool {
    let Some(window) = main_window(&app) else {
        return false;
    };

    window.set_skip_taskbar(!show).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_main_window_is_hidden_on_close() {
        assert!(should_hide_on_close("main"));
        assert!(!should_hide_on_close("memo"));
        assert!(!should_hide_on_close("memo-detached-1"));
    }
}
