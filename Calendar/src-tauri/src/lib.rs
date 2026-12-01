//! The Calendar widget's native side. `run()` wires up the plugins, the desktop
//! widget window (`window`), the tray (`tray`) and the global hotkey (`hotkey`),
//! and registers every command the WebView calls with `invoke`.

use tauri::WindowEvent;

mod gemini;
mod hotkey;
mod inbox;
mod links;
mod notion;
mod sound;
mod storage;
mod tray;
mod vault;
mod wake;
mod window;

pub fn run() {
    tauri::Builder::default()
        // A second launch (including Windows re-launching the app when one of its
        // notifications is clicked) brings the running widget forward instead.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(main) = window::main_window(app) {
                window::reveal_main_window(&main);
                let _ = main.set_focus();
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
            window::init(app.handle());
            tray::configure_tray(app)?;
            hotkey::start(app.handle().clone(), window::toggle_main_window);
            Ok(())
        })
        .on_window_event(|win, event| {
            if window::should_hide_on_close(win.label()) {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = win.hide();
                }
            }

            // No ScaleFactorChanged handler for the snap-lock size: it runs before tao
            // resizes and would store the stale size again. window::snap_lock_wndproc
            // re-syncs it on WM_DPICHANGED instead.
        })
        .invoke_handler(tauri::generate_handler![
            tray::get_autostart_status,
            tray::set_autostart_status,
            window::set_window_level,
            window::set_show_on_taskbar,
            write_text_file,
            read_text_file,
            tray::set_tray_tooltip,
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

// The two commands below take any path the user picked in a native file dialog
// (backup export/import). They stay out of `storage`, which by design only ever
// touches fixed file names inside the app data directory.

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
