//! Which URLs the desktop app treats as its own. Only the app's bundled pages
//! may stay in a window and reach the bridge; any other page a link or embed
//! tries to open goes to the user's browser or is refused. Mirrors the
//! Electron shell's `urlPolicy.ts`.

use url::Url;

/// Where the bundled pages are served from: `tauri://localhost` on macOS and
/// Linux, `http(s)://tauri.localhost` on Windows.
pub fn is_app_url(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        _ => false,
    }
}

/// Schemes handed to the operating system when a page asks to open a link.
pub fn is_safe_external_url(url: &str) -> bool {
    match Url::parse(url) {
        Ok(u) => matches!(u.scheme(), "https" | "http" | "mailto"),
        Err(_) => false,
    }
}

/// An app page named relative to the app root (a launcher profile's
/// `launch.path`), normalised to a root-relative path, or `None` when it is
/// empty, a full URL, or would leave the app root.
pub fn resolve_app_page(page: &str) -> Option<String> {
    let page = page.trim().replace('\\', "/");
    if page.is_empty() || page.starts_with("//") || Url::parse(&page).is_ok() {
        return None;
    }
    // Climbing above the root is refused outright rather than clamped.
    let mut depth: i32 = 0;
    for segment in page.split(['?', '#']).next().unwrap_or("").split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                depth -= 1;
                if depth < 0 {
                    return None;
                }
            }
            _ => depth += 1,
        }
    }
    let base = Url::parse("tauri://localhost/").ok()?;
    let joined = base.join(page.trim_start_matches('/')).ok()?;
    if !is_app_url(&joined) {
        return None;
    }
    let path = joined.path().trim_start_matches('/');
    if path.is_empty() {
        return None;
    }
    Some(path.to_string())
}

/// Whether the page is the in-game debugger, the one app page the game may
/// open in a window of its own.
pub fn is_debugger_page(url: &Url) -> bool {
    is_app_url(url) && url.path().contains("debugger/index.html")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn u(s: &str) -> Url {
        Url::parse(s).unwrap()
    }

    #[test]
    fn app_urls_are_the_bundled_origin_only() {
        assert!(is_app_url(&u("tauri://localhost/launcher/index.html")));
        assert!(is_app_url(&u("http://tauri.localhost/game/index.html?key=kotor")));
        assert!(is_app_url(&u("https://tauri.localhost/forge/index.html")));
        assert!(!is_app_url(&u("https://example.com/")));
        assert!(!is_app_url(&u("http://localhost:8080/")));
        assert!(!is_app_url(&u("file:///C:/app/launcher/index.html")));
        assert!(!is_app_url(&u("tauri://evil/")));
    }

    #[test]
    fn external_links_are_web_and_mail_only() {
        assert!(is_safe_external_url("https://discord.gg/x"));
        assert!(is_safe_external_url("http://example.com"));
        assert!(is_safe_external_url("mailto:a@b.c"));
        assert!(!is_safe_external_url("file:///C:/Windows/System32/calc.exe"));
        assert!(!is_safe_external_url("javascript:alert(1)"));
        assert!(!is_safe_external_url("ms-settings:"));
        assert!(!is_safe_external_url("not a url"));
    }

    #[test]
    fn app_pages_stay_inside_the_root() {
        assert_eq!(resolve_app_page("game/index.html").as_deref(), Some("game/index.html"));
        assert_eq!(resolve_app_page("/forge/index.html").as_deref(), Some("forge/index.html"));
        assert_eq!(resolve_app_page("game\\index.html").as_deref(), Some("game/index.html"));
        assert_eq!(resolve_app_page("game/../forge/index.html").as_deref(), Some("forge/index.html"));
        assert_eq!(resolve_app_page("../secret.html"), None);
        assert_eq!(resolve_app_page("game/../../x.html"), None);
        assert_eq!(resolve_app_page("https://example.com/"), None);
        assert_eq!(resolve_app_page("//example.com/x"), None);
        assert_eq!(resolve_app_page(""), None);
        assert_eq!(resolve_app_page("   "), None);
    }

    #[test]
    fn only_the_debugger_may_pop_out() {
        assert!(is_debugger_page(&u("http://tauri.localhost/debugger/index.html?mode=window")));
        assert!(!is_debugger_page(&u("http://tauri.localhost/game/index.html")));
        assert!(!is_debugger_page(&u("https://example.com/debugger/index.html")));
    }
}
