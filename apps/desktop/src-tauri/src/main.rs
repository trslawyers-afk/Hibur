// Hibur desktop app: a native window around the Hibur web app.
// The window starts on the local launcher page (apps/launcher), which remembers the server
// address and opens it. Camera, microphone and screen sharing work through the system
// web view (WebView2 on Windows), which asks the user for permission like a browser does.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{Manager, Url, WebviewUrl, WebviewWindowBuilder};

/// Build with HIBUR_SERVER_URL=https://meet.example.com to ship an app locked to one server.
const FIXED_SERVER: Option<&str> = option_env!("HIBUR_SERVER_URL");
const DEFAULT_SERVER: &str = "http://localhost:3000";

struct LauncherUrl(Url);

fn js_string(s: &str) -> String {
    format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\""))
}

fn main() {
    tauri::Builder::default()
        .setup(|app| {
            let mut init = format!("window.__HIBUR_DEFAULT_SERVER__ = {};", js_string(DEFAULT_SERVER));
            if let Some(fixed) = FIXED_SERVER.filter(|s| !s.is_empty()) {
                init.push_str(&format!("window.__HIBUR_FIXED_SERVER__ = {};", js_string(fixed)));
            }
            init.push_str("window.__HIBUR_APP__ = \"desktop\";");

            let change = MenuItem::with_id(app, "change-server", "החלפת שרת / Change server…", true, None::<&str>)?;
            let reload = MenuItem::with_id(app, "reload", "רענון / Reload", true, Some("CmdOrCtrl+R"))?;
            let separator = PredefinedMenuItem::separator(app)?;
            let quit = PredefinedMenuItem::quit(app, Some("יציאה / Quit"))?;
            let mut items: Vec<&dyn tauri::menu::IsMenuItem<tauri::Wry>> = vec![&reload, &separator, &quit];
            if FIXED_SERVER.map_or(true, str::is_empty) {
                items.insert(0, &change);
            }
            let submenu = Submenu::with_items(app, "Hibur", true, &items)?;
            let menu = Menu::with_items(app, &[&submenu])?;

            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("Hibur")
                .inner_size(1280.0, 800.0)
                .min_inner_size(800.0, 560.0)
                .initialization_script(&init)
                .menu(menu)
                .build()?;
            app.manage(LauncherUrl(window.url()?));
            Ok(())
        })
        .on_menu_event(|app, event| {
            let Some(window) = app.get_webview_window("main") else { return };
            match event.id().as_ref() {
                "change-server" => {
                    let mut url = app.state::<LauncherUrl>().0.clone();
                    url.set_query(Some("change=1"));
                    let _ = window.navigate(url);
                }
                "reload" => {
                    let _ = window.eval("location.reload()");
                }
                _ => {}
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Hibur");
}
