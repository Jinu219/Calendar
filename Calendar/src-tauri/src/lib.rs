use std::{
    sync::{
        atomic::{AtomicBool, AtomicIsize, Ordering},
        Mutex,
    },
    thread,
    time::Duration,
};

use tauri::{
    menu::{MenuBuilder, MenuItemBuilder, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, WebviewWindow, WindowEvent,
};
use tauri_plugin_autostart::ManagerExt;

mod gemini;
mod hotkey;
mod inbox;
mod links;
mod notion;
mod sound;
mod storage;
mod vault;
mod wake;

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
const TRAY_ID: &str = "main_tray";
const AUTOSTART_ON_LABEL: &str = "시작프로그램: ON";
const AUTOSTART_OFF_LABEL: &str = "시작프로그램: OFF";
/// Tells the WebView (`useSettings`) that the tray menu changed autostart.
const AUTOSTART_CHANGED_EVENT: &str = "autostart-changed";

struct AutostartItem(Mutex<tauri::menu::MenuItem<tauri::Wry>>);

#[cfg(target_os = "windows")]
static DESKTOP_WIDGET_MODE: AtomicBool = AtomicBool::new(true);

#[cfg(target_os = "windows")]
static DESKTOP_WIDGET_WATCHDOG_STARTED: AtomicBool = AtomicBool::new(false);

/// The window's intended (width, height); anything else is a Windows Snap resize.
#[cfg(target_os = "windows")]
static FIXED_WINDOW_SIZE: Mutex<(i32, i32)> = Mutex::new((0, 0));

#[cfg(target_os = "windows")]
static ORIGINAL_WNDPROC: AtomicIsize = AtomicIsize::new(0);

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window(MAIN_WINDOW_LABEL)
}

fn autostart_label(enabled: bool) -> &'static str {
    if enabled {
        AUTOSTART_ON_LABEL
    } else {
        AUTOSTART_OFF_LABEL
    }
}

fn should_hide_on_close(window_label: &str) -> bool {
    window_label == MAIN_WINDOW_LABEL
}

fn update_autostart_menu(app: &AppHandle, enabled: bool) {
    if let Some(state) = app.try_state::<AutostartItem>() {
        if let Ok(item) = state.0.lock() {
            let _ = item.set_text(autostart_label(enabled));
        }
    }
}

/// Shows the main window, restoring it first if it is minimized. A minimized window
/// still reports itself as visible and has no taskbar button by default, so after
/// Win+D/Win+M in "항상 위" mode (the desktop-mode watchdog doesn't run there) the
/// tray and hotkey would otherwise have no way to bring it back.
fn reveal_main_window(window: &WebviewWindow) {
    if window.is_minimized().unwrap_or(false) {
        let _ = window.unminimize();
    }

    let _ = window.show();
}

fn toggle_main_window(app: &AppHandle) {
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

fn configure_tray(app: &mut tauri::App) -> tauri::Result<()> {
    let autostart_enabled = app.autolaunch().is_enabled().unwrap_or(false);
    let show_item = MenuItemBuilder::with_id("show", "열기 / 숨기기").build(app)?;
    let autostart_item =
        MenuItemBuilder::with_id("toggle_autostart", autostart_label(autostart_enabled))
            .build(app)?;
    let separator = PredefinedMenuItem::separator(app)?;
    let quit_item = MenuItemBuilder::with_id("quit", "완전 종료").build(app)?;
    let menu = MenuBuilder::new(app)
        .items(&[&show_item, &autostart_item, &separator, &quit_item])
        .build()?;

    app.manage(AutostartItem(Mutex::new(autostart_item)));

    let icon = app
        .default_window_icon()
        .expect("기본 트레이 아이콘을 찾을 수 없습니다")
        .clone();

    TrayIconBuilder::with_id(TRAY_ID)
        .icon(icon)
        .tooltip("Calendar")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id().as_ref() {
            "show" => toggle_main_window(app),
            "toggle_autostart" => {
                let autolaunch = app.autolaunch();
                let next = !autolaunch.is_enabled().unwrap_or(false);

                if next {
                    let _ = autolaunch.enable();
                } else {
                    let _ = autolaunch.disable();
                }

                let actual = autolaunch.is_enabled().unwrap_or(false);
                update_autostart_menu(app, actual);
                // The settings switch only reads the OS state on mount; without
                // this it would keep showing the opposite of what the tray just set.
                let _ = app.emit(AUTOSTART_CHANGED_EVENT, actual);
            }
            "quit" => app.exit(0),
            _ => {}
        })
        // A single left click is enough; the menu stays on the right button.
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                toggle_main_window(tray.app_handle());
            }
        })
        .build(app)?;

    Ok(())
}

pub fn run() {
    tauri::Builder::default()
        // A second launch (including Windows re-launching the app when one of its
        // notifications is clicked) brings the running widget forward instead.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(window) = main_window(app) {
                reveal_main_window(&window);
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_autostart::init(
            tauri_plugin_autostart::MacosLauncher::LaunchAgent,
            Some(vec![]),
        ))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .setup(|app| {
            if let Some(window) = app.get_webview_window(MAIN_WINDOW_LABEL) {
                let _ = window.show();

                #[cfg(target_os = "windows")]
                {
                    configure_main_window(&window);
                    start_desktop_widget_watchdog(&window);
                }
            }

            configure_tray(app)?;
            hotkey::start(app.handle().clone(), toggle_main_window);
            Ok(())
        })
        .on_window_event(|window, event| {
            if should_hide_on_close(window.label()) {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }

            // No ScaleFactorChanged handler for the snap-lock size: it runs before tao
            // resizes and would store the stale size again. snap_lock_wndproc re-syncs
            // it on WM_DPICHANGED instead.
        })
        .invoke_handler(tauri::generate_handler![
            get_autostart_status,
            set_autostart_status,
            set_window_level,
            set_show_on_taskbar,
            write_text_file,
            read_text_file,
            set_tray_tooltip,
            hotkey::get_global_shortcut,
            storage::read_store,
            storage::write_store,
            storage::write_auto_backup,
            storage::list_auto_backups,
            storage::get_backup_dir,
            storage::open_backup_dir,
            storage::fetch_calendar_feed,
            inbox::take_inbox,
            links::open_url,
            sound::play_reminder_sound,
            wake::schedule_reminder_wake,
            gemini::set_gemini_api_key,
            gemini::has_gemini_api_key,
            gemini::delete_gemini_api_key,
            gemini::gemini_generate,
            notion::set_notion_token,
            notion::has_notion_token,
            notion::delete_notion_token,
            notion::notion_request,
        ])
        .run(tauri::generate_context!())
        .expect("Tauri 앱 실행 실패");
}

#[tauri::command]
fn get_autostart_status(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
fn set_autostart_status(app: AppHandle, enabled: bool) -> bool {
    let autolaunch = app.autolaunch();

    if enabled {
        let _ = autolaunch.enable();
    } else {
        let _ = autolaunch.disable();
    }

    let actual = autolaunch.is_enabled().unwrap_or(false);
    update_autostart_menu(&app, actual);
    actual
}

#[tauri::command]
fn set_window_level(app: AppHandle, level: String) -> bool {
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
fn set_show_on_taskbar(app: AppHandle, show: bool) -> bool {
    let Some(window) = main_window(&app) else {
        return false;
    };

    window.set_skip_taskbar(!show).is_ok()
}

/// Tray hover text, e.g. "Calendar · 오늘 남은 일정 3개".
#[tauri::command]
fn set_tray_tooltip(app: AppHandle, text: String) -> bool {
    app.tray_by_id(TRAY_ID)
        .map(|tray| tray.set_tooltip(Some(text)).is_ok())
        .unwrap_or(false)
}

/// Write text to a path the user chose via a native save dialog.
#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    std::fs::write(path, contents).map_err(|err| err.to_string())
}

/// Read text from a path the user chose via a native open dialog.
#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|err| err.to_string())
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

    #[test]
    fn autostart_menu_label_matches_the_state() {
        assert_eq!(autostart_label(true), AUTOSTART_ON_LABEL);
        assert_eq!(autostart_label(false), AUTOSTART_OFF_LABEL);
    }
}
