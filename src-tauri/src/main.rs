// Keeps a console window from opening beside the app in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    kotor_js_desktop::run()
}
