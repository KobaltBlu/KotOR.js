//! The launcher and app windows: the Tauri side of the Electron shell's
//! `WindowManager`, `LauncherWindow` and `ApplicationWindow`.
//!
//! Every window gets the same guards: it stays on the app's own pages (other
//! links open in the user's browser), it may only open the app windows its
//! role allows, and only the app's pages receive the desktop bridge.

use crate::url_policy::{is_app_url, is_debugger_page, is_safe_external_url, resolve_app_page};
use serde_json::Value;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::webview::{NewWindowFeatures, NewWindowResponse, PermissionKind, PermissionResponse};
use tauri::window::Color;
use tauri::{AppHandle, Manager, Runtime, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind, MessageDialogResult};

pub const LAUNCHER: &str = "launcher";

const BRIDGE_JS: &str = include_str!("../bridge.js");

/// WebView2 switches, matching what the Electron shell sets. Every webview
/// shares one browser process, so every window must pass the same set.
/// The first three features are the ones Tauri disables by default; passing
/// our own switches replaces its list, so they're repeated here.
#[cfg(windows)]
const BROWSER_ARGS: &str = concat!(
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection",
    // On laptops with two GPUs WebGPU would otherwise often land on the
    // integrated one.
    " --force_high_performance_gpu",
    // Electron plays media without a click by default; the intro movies and
    // menu music rely on that.
    " --autoplay-policy=no-user-gesture-required",
);

static NEXT_WINDOW: AtomicU32 = AtomicU32::new(1);

fn next_label(prefix: &str) -> String {
    format!("{prefix}-{}", NEXT_WINDOW.fetch_add(1, Ordering::SeqCst))
}

/// What a window may open with `window.open` or a `target=_blank` link.
#[derive(Clone, Copy)]
enum Role {
    /// The launcher may open any app page as a window.
    Launcher,
    /// Game and Forge windows may only pop out the debugger.
    App,
}

/// Open a web or mail link in the user's default app; anything else is refused.
pub fn open_external_safely(url: &str) -> bool {
    if !is_safe_external_url(url) {
        eprintln!("Refused to open external link {url}");
        return false;
    }
    if let Err(e) = tauri_plugin_opener::open_url(url, None::<&str>) {
        eprintln!("Failed to open {url}: {e}");
        return false;
    }
    true
}

/// Permissions the app's own pages get without a prompt, as the Electron
/// shell grants them (pasting into the 2DA editor reads the clipboard, say).
/// Camera, microphone, location and the like still ask: the webview only
/// reports the window's page, not which frame asked, so an embedded store or
/// video frame could be the one requesting.
pub fn granted_without_prompt(kind: PermissionKind) -> bool {
    matches!(
        kind,
        PermissionKind::ClipboardRead | PermissionKind::LocalFonts | PermissionKind::WindowManagement
    )
}

/// The bridge script, told which platform it runs on.
fn bridge_script() -> String {
    format!(
        "window.__KOTOR_DESKTOP_PLATFORM__ = {:?};\n{}",
        std::env::consts::OS,
        BRIDGE_JS
    )
}

/// Apply the shared guards and settings to a window under construction.
fn guarded<'a, R: Runtime, M: Manager<R>>(
    builder: WebviewWindowBuilder<'a, R, M>,
    app: &AppHandle<R>,
    role: Role,
) -> WebviewWindowBuilder<'a, R, M> {
    let popup_app = app.clone();
    let builder = builder
        .initialization_script(bridge_script())
        // Keep each window on the app's pages; anything else opens in the browser.
        .on_navigation(|url| {
            if is_app_url(url) || url.as_str() == "about:blank" {
                return true;
            }
            open_external_safely(url.as_str());
            false
        })
        .on_new_window(move |url, features| {
            let allowed = match role {
                Role::Launcher => is_app_url(&url),
                Role::App => is_debugger_page(&url),
            };
            if allowed {
                return open_popup(&popup_app, features);
            }
            if !is_app_url(&url) {
                open_external_safely(url.as_str());
            }
            NewWindowResponse::Deny
        })
        .on_permission_request(|webview, kind| {
            let on_app_page = webview.url().map(|u| is_app_url(&u)).unwrap_or(false);
            if on_app_page && granted_without_prompt(kind) {
                PermissionResponse::Allow
            } else {
                PermissionResponse::Default
            }
        })
        // Tauri's own drop handler would swallow HTML5 drag and drop, which
        // Forge's tabs and trees use.
        .drag_and_drop(false)
        // Ctrl +/-/0 zoom, as Electron's default menu offers.
        .zoom_hotkeys_enabled(true)
        .devtools(true);
    #[cfg(windows)]
    let builder = builder.additional_browser_args(BROWSER_ARGS);
    builder
}

/// A window for a page an app window opened (the debugger, say), keeping
/// the opener link so the page can still talk to and close it.
fn open_popup<R: Runtime>(app: &AppHandle<R>, features: NewWindowFeatures) -> NewWindowResponse<R> {
    let label = next_label("popup");
    let blank = WebviewUrl::External("about:blank".parse().expect("about:blank parses"));
    let builder = guarded(WebviewWindowBuilder::new(app, &label, blank), app, Role::App)
        .window_features(features)
        .background_color(Color(0, 0, 0, 255))
        .on_document_title_changed(|window, title| {
            let _ = window.set_title(&title);
        });
    match builder.build() {
        Ok(window) => NewWindowResponse::Create { window },
        Err(e) => {
            eprintln!("Could not open a window: {e}");
            NewWindowResponse::Deny
        }
    }
}

/// Show the launcher, creating it if it isn't open.
pub fn show_launcher<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    if let Some(w) = app.get_webview_window(LAUNCHER) {
        w.unminimize()?;
        w.show()?;
        w.set_focus()?;
        return Ok(());
    }
    let builder = WebviewWindowBuilder::new(app, LAUNCHER, WebviewUrl::App("launcher/index.html".into()))
        .title("KotOR Launcher")
        .inner_size(1200.0, 600.0)
        .min_inner_size(1000.0, 600.0)
        .decorations(false)
        .center();
    // A see-through window needs a private API on macOS, which the Electron
    // build doesn't get either; there the launcher draws its own background.
    #[cfg(not(target_os = "macos"))]
    let builder = builder.transparent(true).background_color(Color(0, 0, 0, 0));
    let window = guarded(builder, app, Role::Launcher).build()?;

    // Minimising the launcher tucks it away into the tray instead.
    let w = window.clone();
    window.on_window_event(move |event| {
        if let WindowEvent::Resized(_) = event {
            if w.is_minimized().unwrap_or(false) {
                let _ = w.hide();
            }
        }
    });
    Ok(())
}

pub fn hide_launcher<R: Runtime>(app: &AppHandle<R>) {
    if let Some(w) = app.get_webview_window(LAUNCHER) {
        let _ = w.hide();
    }
}

pub fn toggle_launcher<R: Runtime>(app: &AppHandle<R>) -> tauri::Result<()> {
    match app.get_webview_window(LAUNCHER) {
        Some(w) if w.is_visible().unwrap_or(false) && !w.is_minimized().unwrap_or(false) => w.hide(),
        _ => show_launcher(app),
    }
}

/// A launch argument as text, the way the Electron shell joined them into
/// the query string.
fn arg_text(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Null => "null".into(),
        Value::Bool(_) | Value::Number(_) => v.to_string(),
        Value::Array(items) => items.iter().map(arg_text).collect::<Vec<_>>().join(","),
        Value::Object(_) => "[object Object]".into(),
    }
}

/// The page a launcher profile opens, with its launch arguments and key in
/// the query string, or `None` when the profile names a page outside the app.
pub fn profile_page(profile: &Value) -> Option<String> {
    let launch = profile.get("launch");
    let page = resolve_app_page(launch.and_then(|l| l.get("path")).and_then(Value::as_str)?)?;
    let mut query = url::form_urlencoded::Serializer::new(String::new());
    if let Some(args) = launch.and_then(|l| l.get("args")).and_then(Value::as_object) {
        for (k, v) in args {
            if k != "key" {
                query.append_pair(k, &arg_text(v));
            }
        }
    }
    query.append_pair("key", &profile.get("key").map(arg_text).unwrap_or_else(|| "undefined".into()));
    Some(format!("{page}?{}", query.finish()))
}

/// `#RGB`, `#RRGGBB` or Electron's `#AARRGGBB`.
pub fn parse_hex_color(s: &str) -> Option<Color> {
    let hex = s.trim().strip_prefix('#')?;
    let digits: Vec<u8> = hex
        .chars()
        .map(|c| c.to_digit(16).map(|d| d as u8))
        .collect::<Option<_>>()?;
    let pair = |i: usize| digits[i] * 16 + digits[i + 1];
    match digits.len() {
        3 => Some(Color(digits[0] * 17, digits[1] * 17, digits[2] * 17, 255)),
        6 => Some(Color(pair(0), pair(2), pair(4), 255)),
        8 => Some(Color(pair(2), pair(4), pair(6), pair(0))),
        _ => None,
    }
}

fn is_truthy(v: Option<&Value>) -> bool {
    match v {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|f| f != 0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// Open the game or Forge for a launcher profile and tuck the launcher away;
/// closing that window brings the launcher back.
pub fn launch_profile<R: Runtime>(app: &AppHandle<R>, profile: &Value) -> Result<(), String> {
    let page = profile_page(profile).ok_or_else(|| {
        let path = profile.pointer("/launch/path").cloned().unwrap_or(Value::Null);
        format!("refusing to load {path}")
    })?;
    let launch = profile.get("launch");
    let dim = |key: &str, default: f64| {
        profile.get(key).and_then(Value::as_f64).filter(|v| *v > 0.0).unwrap_or(default)
    };
    let fullscreen = profile.pointer("/settings/fullscreen").map(|f| {
        match f.get("value") {
            Some(v) if !v.is_null() => is_truthy(Some(v)),
            _ => is_truthy(f.get("defaultValue")),
        }
    });
    let frameless = is_truthy(launch.and_then(|l| l.get("frameless")));
    let title = profile.get("name").and_then(Value::as_str).unwrap_or("KotOR.js");

    let mut builder = WebviewWindowBuilder::new(app, next_label("app"), WebviewUrl::App(page.into()))
        .title(title)
        .inner_size(dim("width", 1200.0), dim("height", 600.0))
        .fullscreen(fullscreen.unwrap_or(false))
        .decorations(!frameless)
        .center();
    if let Some(color) = launch
        .and_then(|l| l.get("backgroundColor"))
        .and_then(Value::as_str)
        .and_then(parse_hex_color)
    {
        builder = builder.background_color(color);
    }
    let window = guarded(builder, app, Role::App).build().map_err(|e| e.to_string())?;

    let handle = app.clone();
    let closing = window.clone();
    window.on_window_event(move |event| match event {
        WindowEvent::CloseRequested { api, .. } => {
            api.prevent_close();
            ask_page_to_close(&closing);
        }
        WindowEvent::Destroyed => {
            handle.state::<Closing>().finished(closing.label());
            if EXITING.load(Ordering::SeqCst) && !app_windows(&handle).iter().any(|w| w.label() != closing.label()) {
                handle.exit(0);
            } else if !EXITING.load(Ordering::SeqCst) {
                let _ = show_launcher(&handle);
            }
        }
        _ => {}
    });
    hide_launcher(app);
    Ok(())
}

/// How long a page has to say it heard that its window is closing.
const PAGE_ANSWERS_WITHIN: Duration = Duration::from_secs(5);

static EXITING: AtomicBool = AtomicBool::new(false);

/// The windows whose page was asked whether they can close, and whether the
/// page has answered yet.
#[derive(Default)]
pub struct Closing(Mutex<HashMap<String, bool>>);

impl Closing {
    /// False when it was asked already.
    fn asked(&self, label: &str) -> bool {
        let mut windows = self.0.lock().unwrap();
        if windows.contains_key(label) {
            return false;
        }
        windows.insert(label.into(), false);
        true
    }

    fn heard(&self, label: &str) {
        if let Some(heard) = self.0.lock().unwrap().get_mut(label) {
            *heard = true;
        }
    }

    fn is_unheard(&self, label: &str) -> bool {
        self.0.lock().unwrap().get(label) == Some(&false)
    }

    fn finished(&self, label: &str) {
        self.0.lock().unwrap().remove(label);
    }
}

/// Let the page save what it must and say whether work would be lost, as a
/// browser does before a tab closes. A page that doesn't answer is closed.
fn ask_page_to_close<R: Runtime>(window: &WebviewWindow<R>) {
    let state = window.state::<Closing>();
    if !state.asked(window.label()) {
        return;
    }
    if window.eval("window.__KOTOR_CLOSING__()").is_err() {
        let _ = window.destroy();
        return;
    }
    let window = window.clone();
    std::thread::spawn(move || {
        std::thread::sleep(PAGE_ANSWERS_WITHIN);
        if window.state::<Closing>().is_unheard(window.label()) {
            let _ = window.destroy();
        }
    });
}

#[tauri::command]
pub async fn win_closing_heard(window: WebviewWindow) {
    window.state::<Closing>().heard(window.label());
}

/// The page is ready to close. With unsaved work, that is up to the user.
#[tauri::command]
pub async fn win_closing_answer(window: WebviewWindow, unsaved: bool) -> Result<bool, String> {
    if unsaved && !leave_unsaved(&window).await? {
        window.state::<Closing>().finished(window.label());
        EXITING.store(false, Ordering::SeqCst);
        return Ok(false);
    }
    window.destroy().map_err(|e| e.to_string())?;
    Ok(true)
}

/// The same question the Electron shell asks.
async fn leave_unsaved(window: &WebviewWindow) -> Result<bool, String> {
    const LEAVE: &str = "Leave Anyway";
    let question = window
        .dialog()
        .message("Leave now?\n\nSome changes are not saved, or an export is still running.")
        .title("KotOR.js")
        .kind(MessageDialogKind::Warning)
        .buttons(MessageDialogButtons::OkCancelCustom(LEAVE.into(), "Stay".into()))
        .parent(window);
    let answer = tauri::async_runtime::spawn_blocking(move || question.blocking_show_with_result())
        .await
        .map_err(|e| e.to_string())?;
    Ok(matches!(answer, MessageDialogResult::Custom(label) if label == LEAVE))
}

/// The game and Forge windows, not the launcher or what they popped out.
fn app_windows<R: Runtime>(app: &AppHandle<R>) -> Vec<WebviewWindow<R>> {
    app.webview_windows().into_iter().filter(|(label, _)| label.starts_with("app-")).map(|(_, w)| w).collect()
}

/// Quit, once every open game and Forge window has agreed to close.
pub fn request_exit<R: Runtime>(app: &AppHandle<R>) {
    let open = app_windows(app);
    if open.is_empty() {
        app.exit(0);
        return;
    }
    EXITING.store(true, Ordering::SeqCst);
    for window in open {
        let _ = window.close();
    }
}

// Commands that create windows are async: building a window from a
// synchronous command deadlocks on Windows.

#[tauri::command]
pub async fn launch_profile_command(app: AppHandle, profile: Value) -> Result<(), String> {
    launch_profile(&app, &profile)
}

#[tauri::command]
pub async fn win_minimize(window: WebviewWindow) -> Result<bool, String> {
    window.minimize().map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub async fn win_maximize(window: WebviewWindow) -> Result<bool, String> {
    if window.is_maximized().unwrap_or(false) {
        window.unmaximize().map_err(|e| e.to_string())?;
    } else {
        window.maximize().map_err(|e| e.to_string())?;
    }
    Ok(true)
}

#[tauri::command]
pub async fn win_close(window: WebviewWindow) -> Result<bool, String> {
    window.close().map_err(|e| e.to_string())?;
    Ok(true)
}

/// F11, as in Electron's default menu.
#[tauri::command]
pub async fn win_toggle_fullscreen(window: WebviewWindow) -> Result<bool, String> {
    let on = !window.is_fullscreen().unwrap_or(false);
    window.set_fullscreen(on).map_err(|e| e.to_string())?;
    Ok(on)
}

/// Ctrl+Shift+I, as in Electron's default menu.
#[tauri::command]
pub async fn win_toggle_devtools(window: WebviewWindow) -> Result<(), String> {
    if window.is_devtools_open() {
        window.close_devtools();
    } else {
        window.open_devtools();
    }
    Ok(())
}

/// Opens web and mail links in the user's default app; other links are refused.
#[tauri::command]
pub async fn open_external(url: String) -> Result<bool, String> {
    Ok(open_external_safely(&url))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_closing_window_is_asked_once_until_it_answers() {
        let closing = Closing::default();
        assert!(closing.asked("app-1"));
        assert!(!closing.asked("app-1"));
        assert!(closing.is_unheard("app-1"));
        closing.heard("app-1");
        assert!(!closing.is_unheard("app-1"));
        closing.finished("app-1");
        assert!(!closing.is_unheard("app-1"));
        assert!(closing.asked("app-1"));
    }

    #[test]
    fn profile_pages_carry_args_and_key() {
        let p = json!({
            "key": "kotor",
            "launch": { "path": "game/index.html", "args": { "gameChoice": 1, "debug": true } }
        });
        let page = profile_page(&p).unwrap();
        assert!(page.starts_with("game/index.html?"));
        assert!(page.contains("gameChoice=1"));
        assert!(page.contains("debug=true"));
        assert!(page.ends_with("key=kotor"));
    }

    #[test]
    fn profile_key_wins_over_an_arg_named_key() {
        let p = json!({ "key": "tsl", "launch": { "path": "game/index.html", "args": { "key": "kotor" } } });
        assert_eq!(profile_page(&p).unwrap(), "game/index.html?key=tsl");
    }

    #[test]
    fn profiles_cannot_leave_the_app() {
        assert!(profile_page(&json!({ "key": "x", "launch": { "path": "../../etc/passwd" } })).is_none());
        assert!(profile_page(&json!({ "key": "x", "launch": { "path": "https://example.com" } })).is_none());
        assert!(profile_page(&json!({ "key": "x" })).is_none());
    }

    #[test]
    fn arg_values_are_query_encoded() {
        let p = json!({ "key": "k", "launch": { "path": "forge/index.html", "args": { "dir": "C:/Games/KotOR & Co" } } });
        assert!(profile_page(&p).unwrap().contains("dir=C%3A%2FGames%2FKotOR+%26+Co"));
    }

    #[test]
    fn only_harmless_permissions_skip_the_prompt() {
        assert!(granted_without_prompt(PermissionKind::ClipboardRead));
        assert!(!granted_without_prompt(PermissionKind::Camera));
        assert!(!granted_without_prompt(PermissionKind::Microphone));
        assert!(!granted_without_prompt(PermissionKind::Geolocation));
        assert!(!granted_without_prompt(PermissionKind::DisplayCapture));
    }

    #[test]
    fn hex_colours_follow_electron() {
        assert_eq!(parse_hex_color("#000").map(|c| (c.0, c.1, c.2, c.3)), Some((0, 0, 0, 255)));
        assert_eq!(parse_hex_color("#ff8000").map(|c| (c.0, c.1, c.2, c.3)), Some((255, 128, 0, 255)));
        assert_eq!(parse_hex_color("#80ff0000").map(|c| (c.0, c.1, c.2, c.3)), Some((255, 0, 0, 128)));
        assert!(parse_hex_color("black").is_none());
        assert!(parse_hex_color("#12345").is_none());
    }
}
