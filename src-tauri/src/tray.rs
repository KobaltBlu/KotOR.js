//! The tray icon and the global shortcut that bring the launcher back.

use crate::windows::{request_exit, show_launcher, toggle_launcher};
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Runtime};

/// A tray icon whose click shows or hides the launcher, with an Exit item.
pub fn setup_tray<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    let exit = MenuItem::with_id(app, "exit", "Exit", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&exit])?;
    let mut builder = TrayIconBuilder::with_id("launcher")
        .tooltip("KotOR Launcher")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| {
            if event.id.as_ref() == "exit" {
                request_exit(app);
            }
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let _ = toggle_launcher(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon().cloned() {
        builder = builder.icon(icon);
    }
    builder.build(app)?;
    Ok(())
}

/// Alt+` brings the launcher forward from anywhere.
pub fn setup_shortcut<R: Runtime>(app: &AppHandle<R>) -> Result<(), String> {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
    app.global_shortcut()
        .on_shortcut("Alt+Backquote", |app, _shortcut, event| {
            if event.state == ShortcutState::Pressed {
                let _ = show_launcher(app);
            }
        })
        .map_err(|e| e.to_string())
}
