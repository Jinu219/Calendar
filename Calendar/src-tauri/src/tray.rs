//! The tray icon and the launch-at-login (autostart) switch.
//!
//! A left click shows or hides the widget; the right-click menu has 열기 / 숨기기,
//! the 시작프로그램 switch and 완전 종료 (closing the window only hides it, so
//! this is the way to really quit).
//!
//! Autostart lives here because the tray menu is its second switch next to the
//! settings screen, and each has to follow the other: the settings' commands
//! relabel the menu item (`update_autostart_menu`), and the menu tells the
//! settings screen with `AUTOSTART_CHANGED_EVENT`.

use std::sync::Mutex;

use tauri::{
    menu::{MenuBuilder, MenuEvent, MenuItem, MenuItemBuilder, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Emitter, Manager, Wry,
};
use tauri_plugin_autostart::ManagerExt;

use crate::window::toggle_main_window;

const TRAY_ID: &str = "main_tray";
const AUTOSTART_ON_LABEL: &str = "시작프로그램: ON";
const AUTOSTART_OFF_LABEL: &str = "시작프로그램: OFF";
/// Tells the WebView (`useSettings`) that the tray menu changed autostart.
const AUTOSTART_CHANGED_EVENT: &str = "autostart-changed";

/// The tray's autostart menu item, kept so its label can be updated later.
struct AutostartItem(Mutex<MenuItem<Wry>>);

fn autostart_label(enabled: bool) -> &'static str {
    if enabled {
        AUTOSTART_ON_LABEL
    } else {
        AUTOSTART_OFF_LABEL
    }
}

fn update_autostart_menu(app: &AppHandle, enabled: bool) {
    if let Some(state) = app.try_state::<AutostartItem>() {
        if let Ok(item) = state.0.lock() {
            let _ = item.set_text(autostart_label(enabled));
        }
    }
}

/// Turns autostart on or off and returns the state the OS actually ended up in,
/// with the tray menu label already matching it.
fn apply_autostart(app: &AppHandle, enabled: bool) -> bool {
    let autolaunch = app.autolaunch();

    if enabled {
        let _ = autolaunch.enable();
    } else {
        let _ = autolaunch.disable();
    }

    let actual = autolaunch.is_enabled().unwrap_or(false);
    update_autostart_menu(app, actual);
    actual
}

fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        "show" => toggle_main_window(app),
        "toggle_autostart" => {
            let actual = apply_autostart(app, !app.autolaunch().is_enabled().unwrap_or(false));
            // The settings switch only reads the OS state on mount; without
            // this it would keep showing the opposite of what the tray just set.
            let _ = app.emit(AUTOSTART_CHANGED_EVENT, actual);
        }
        "quit" => app.exit(0),
        _ => {}
    }
}

pub(crate) fn configure_tray(app: &mut tauri::App) -> tauri::Result<()> {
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
        .on_menu_event(on_menu_event)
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

#[tauri::command]
pub fn get_autostart_status(app: AppHandle) -> bool {
    app.autolaunch().is_enabled().unwrap_or(false)
}

#[tauri::command]
pub fn set_autostart_status(app: AppHandle, enabled: bool) -> bool {
    apply_autostart(&app, enabled)
}

/// Tray hover text, e.g. "Calendar · 오늘 남은 일정 3개".
#[tauri::command]
pub fn set_tray_tooltip(app: AppHandle, text: String) -> bool {
    app.tray_by_id(TRAY_ID)
        .map(|tray| tray.set_tooltip(Some(text)).is_ok())
        .unwrap_or(false)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn autostart_menu_label_matches_the_state() {
        assert_eq!(autostart_label(true), AUTOSTART_ON_LABEL);
        assert_eq!(autostart_label(false), AUTOSTART_OFF_LABEL);
    }
}
