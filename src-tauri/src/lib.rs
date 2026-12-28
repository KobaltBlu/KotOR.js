//! KotOR.js desktop shell on Tauri: a drop-in replacement for the Electron
//! shell in `src/apps/electron`. It serves the same bundled pages and gives
//! them the same `window.fs`, `window.dialog` and `window.electron` bridge,
//! so the pages run in desktop mode unchanged.

mod dialogs;
mod fs_bridge;
mod tray;
mod url_policy;
mod windows;

#[cfg(target_os = "macos")]
use tauri::RunEvent;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        // A second launch brings the running app's launcher forward instead
        // of starting another copy. This plugin must be registered first.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            let _ = windows::show_launcher(app);
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .manage(fs_bridge::FdTable::new())
        .manage(windows::Closing::default())
        .invoke_handler(tauri::generate_handler![
            fs_bridge::fs_open,
            fs_bridge::fs_close,
            fs_bridge::fs_read,
            fs_bridge::fs_read_file,
            fs_bridge::fs_write_file,
            fs_bridge::fs_readdir,
            fs_bridge::fs_mkdir,
            fs_bridge::fs_rmdir,
            fs_bridge::fs_rm,
            fs_bridge::fs_stat,
            fs_bridge::fs_access,
            fs_bridge::fs_exists,
            fs_bridge::fs_unlink,
            fs_bridge::fs_realpath,
            fs_bridge::fs_rename,
            fs_bridge::fs_copy_file,
            dialogs::locate_game_directory,
            dialogs::open_file_dialog,
            dialogs::save_file_dialog,
            windows::launch_profile_command,
            windows::win_minimize,
            windows::win_maximize,
            windows::win_close,
            windows::win_closing_heard,
            windows::win_closing_answer,
            windows::win_toggle_fullscreen,
            windows::win_toggle_devtools,
            windows::open_external,
        ])
        .setup(|app| {
            let handle = app.handle();
            // The app still works without a tray (some Linux desktops have none).
            if let Err(e) = tray::setup_tray(handle) {
                eprintln!("tray unavailable: {e}");
            }
            if let Err(e) = tray::setup_shortcut(handle) {
                eprintln!("global shortcut unavailable: {e}");
            }
            windows::show_launcher(handle)?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building KotOR.js");

    app.run(|_app, _event| {
        #[cfg(target_os = "macos")]
        match _event {
            // On macOS apps stay running with no windows open until quit
            // explicitly, as in the Electron shell.
            RunEvent::ExitRequested { api, code: None, .. } => api.prevent_exit(),
            // Clicking the dock icon brings the launcher back.
            RunEvent::Reopen { .. } => {
                let _ = windows::show_launcher(_app);
            }
            _ => {}
        }
    });
}
