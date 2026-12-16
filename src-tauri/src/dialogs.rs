//! Native file dialogs, taking Electron's dialog options and answering in
//! Electron's result shapes (`{ canceled, filePaths }` / `{ canceled,
//! filePath }`) so the pages need no changes. Each dialog is parented to the
//! window that asked for it.

use serde::Deserialize;
use serde_json::{json, Value};
use std::path::Path;
use tauri::{AppHandle, Window};
use tauri_plugin_dialog::{DialogExt, FileDialogBuilder, FilePath};

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct DialogOptions {
    pub title: Option<String>,
    pub default_path: Option<String>,
    pub button_label: Option<String>,
    pub filters: Vec<DialogFilter>,
    pub properties: Vec<String>,
}

#[derive(Debug, Deserialize)]
pub struct DialogFilter {
    pub name: String,
    pub extensions: Vec<String>,
}

/// The preload forwarded `(...args)`, so options may arrive as `[options]`.
fn options_from(value: Option<Value>) -> DialogOptions {
    let value = match value {
        Some(Value::Array(mut items)) if !items.is_empty() => items.swap_remove(0),
        Some(v) => v,
        None => return DialogOptions::default(),
    };
    serde_json::from_value(value).unwrap_or_default()
}

fn to_string(path: FilePath) -> String {
    path.into_path()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default()
}

/// A builder carrying the shared options. A `defaultPath` naming a folder
/// opens there; one naming a file opens its folder with the name filled in.
fn builder(app: &AppHandle, window: &Window, opts: &DialogOptions, for_save: bool) -> FileDialogBuilder<tauri::Wry> {
    let mut b = app.dialog().file().set_parent(window);
    if let Some(title) = &opts.title {
        b = b.set_title(title);
    }
    if let Some(default_path) = opts.default_path.as_deref().filter(|p| !p.is_empty()) {
        let p = Path::new(default_path);
        if p.is_dir() {
            b = b.set_directory(p);
        } else {
            if let Some(parent) = p.parent().filter(|d| !d.as_os_str().is_empty() && d.is_dir()) {
                b = b.set_directory(parent);
            }
            if for_save {
                if let Some(name) = p.file_name() {
                    b = b.set_file_name(name.to_string_lossy());
                }
            }
        }
    }
    for filter in &opts.filters {
        let exts: Vec<&str> = filter.extensions.iter().map(String::as_str).collect();
        b = b.add_filter(&filter.name, &exts);
    }
    b.set_can_create_directories(true)
}

/// Runs a blocking dialog off the main thread, which must stay free to draw it.
async fn off_main<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f).await.map_err(|e| e.to_string())
}

/// The chosen game folder, or null when the dialog is cancelled.
#[tauri::command]
pub async fn locate_game_directory(app: AppHandle, window: Window) -> Result<Option<String>, String> {
    let opts = DialogOptions {
        title: Some("KotOR Game Install Folder".into()),
        ..Default::default()
    };
    let b = builder(&app, &window, &opts, false);
    off_main(move || b.blocking_pick_folder().map(to_string)).await
}

#[tauri::command]
pub async fn open_file_dialog(app: AppHandle, window: Window, options: Option<Value>) -> Result<Value, String> {
    let opts = options_from(options);
    let has = |p: &str| opts.properties.iter().any(|x| x == p);
    let (dirs, multi) = (has("openDirectory"), has("multiSelections"));
    let b = builder(&app, &window, &opts, false);
    let paths: Vec<String> = off_main(move || match (dirs, multi) {
        (true, true) => b.blocking_pick_folders().unwrap_or_default().into_iter().map(to_string).collect(),
        (true, false) => b.blocking_pick_folder().map(to_string).into_iter().collect(),
        (false, true) => b.blocking_pick_files().unwrap_or_default().into_iter().map(to_string).collect(),
        (false, false) => b.blocking_pick_file().map(to_string).into_iter().collect(),
    })
    .await?;
    Ok(json!({ "canceled": paths.is_empty(), "filePaths": paths }))
}

#[tauri::command]
pub async fn save_file_dialog(app: AppHandle, window: Window, options: Option<Value>) -> Result<Value, String> {
    let opts = options_from(options);
    let b = builder(&app, &window, &opts, true);
    let path = off_main(move || b.blocking_save_file().map(to_string)).await?;
    Ok(match path {
        Some(p) => json!({ "canceled": false, "filePath": p }),
        // Electron answers a cancelled save with an empty path.
        None => json!({ "canceled": true, "filePath": "" }),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn options_unwrap_the_forwarded_argument_list() {
        let o = options_from(Some(json!([{ "title": "Pick", "properties": ["openDirectory"] }])));
        assert_eq!(o.title.as_deref(), Some("Pick"));
        assert_eq!(o.properties, vec!["openDirectory"]);
        let o = options_from(Some(json!({ "filters": [{ "name": "Models", "extensions": ["mdl"] }] })));
        assert_eq!(o.filters[0].extensions, vec!["mdl"]);
        let o = options_from(None);
        assert!(o.title.is_none());
        // Unknown or malformed options fall back to defaults instead of failing.
        let o = options_from(Some(json!({ "title": 5 })));
        assert!(o.title.is_none());
    }
}
