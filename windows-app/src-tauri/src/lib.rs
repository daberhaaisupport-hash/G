pub mod updater;
pub mod url_security;

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_opener::OpenerExt;
use url::Url;

use crate::updater::check_for_verified_update;
use crate::url_security::{
    evaluate_navigation, parse_deep_link_callback, DeepLinkAction, NavigationDecision,
    PRODUCTION_ORIGIN,
};

const DESKTOP_USER_AGENT: &str = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0 DaberhaDesktopApp/1.0.0";

/// Injected into WebView2 pages strictly for native desktop keyboard shortcuts (F11 fullscreen,
/// Ctrl+R reload, Alt+Left/Right history, zoom) and zero-white-screen dark paint.
/// Contains ZERO secrets and exposes ZERO privileged bridges.
const DESKTOP_INIT_SCRIPT: &str = r#"
(() => {
  if (window.__DABERHA_DESKTOP_INIT__) return;
  window.__DABERHA_DESKTOP_INIT__ = true;

  try {
    if (document.documentElement) {
      document.documentElement.style.backgroundColor = '#040B1A';
    }
  } catch (_) {}

  let zoomLevel = 1.0;
  const applyZoom = (next) => {
    zoomLevel = Math.max(0.75, Math.min(1.5, Math.round(next * 100) / 100));
    try {
      document.documentElement.style.zoom = String(zoomLevel);
    } catch (_) {}
  };

  window.addEventListener('keydown', (e) => {
    if (e.key === 'F11') {
      e.preventDefault();
      if (document.fullscreenElement) {
        document.exitFullscreen?.().catch(() => {});
      } else {
        document.documentElement.requestFullscreen?.().catch(() => {});
      }
      return;
    }
    if ((e.ctrlKey && e.key.toLowerCase() === 'r') || e.key === 'F5') {
      e.preventDefault();
      window.location.reload();
      return;
    }
    if (e.altKey && e.key === 'ArrowLeft') {
      e.preventDefault();
      window.history.back();
      return;
    }
    if (e.altKey && e.key === 'ArrowRight') {
      e.preventDefault();
      window.history.forward();
      return;
    }
    if (e.ctrlKey && (e.key === '+' || e.key === '=')) {
      e.preventDefault();
      applyZoom(zoomLevel + 0.1);
      return;
    }
    if (e.ctrlKey && e.key === '-') {
      e.preventDefault();
      applyZoom(zoomLevel - 0.1);
      return;
    }
    if (e.ctrlKey && e.key === '0') {
      e.preventDefault();
      applyZoom(1.0);
    }
  });
})();
"#;

fn focus_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

fn handle_deep_link_urls(app: &AppHandle, raw_urls: &[String]) {
    for raw in raw_urls {
        if let DeepLinkAction::NavigateToAuthComplete(target_url) = parse_deep_link_callback(raw) {
            if let Ok(parsed) = Url::parse(&target_url) {
                focus_main_window(app);
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.navigate(parsed);
                }
                break;
            }
        }
    }
}

fn spawn_background_update_check(app: AppHandle) {
    std::thread::spawn(move || {
        // Non-blocking, non-forced HTTPS + Ed25519 minisign verified update check for future 1.0.1 / 1.1.0 releases
        if let Some(notice) = check_for_verified_update() {
            if let Ok(payload) = serde_json::to_string(&notice) {
                if let Some(window) = app.get_webview_window("main") {
                    let js = format!(
                        "window.dispatchEvent(new CustomEvent('daberha:desktop-update-available', {{ detail: {payload} }}));"
                    );
                    let _ = window.eval(&js);
                }
            }
        }
    });
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            focus_main_window(app);
            let deep_links: Vec<String> = argv
                .into_iter()
                .filter(|arg| arg.to_ascii_lowercase().starts_with("daberha://"))
                .collect();
            if !deep_links.is_empty() {
                handle_deep_link_urls(app, &deep_links);
            }
        }))
        .setup(|app| {
            // Register daberha:// protocol handler in HKCU (per-user, no Administrator needed)
            #[cfg(target_os = "windows")]
            {
                let _ = app.deep_link().register("daberha");
            }

            // Handle deep links delivered while running
            let app_handle_dl = app.handle().clone();
            app.deep_link().on_open_url(move |event| {
                let urls: Vec<String> = event.urls().into_iter().map(|u| u.to_string()).collect();
                handle_deep_link_urls(&app_handle_dl, &urls);
            });

            if let Some(existing) = app.get_webview_window("main") {
                let _ = existing.close();
            }

            let app_handle_nav = app.handle().clone();
            let app_handle_new = app.handle().clone();

            let mut builder = WebviewWindowBuilder::new(
                app,
                "main",
                WebviewUrl::App("index.html".into()),
            )
            .title("DABERHA AI Desktop")
            .inner_size(1360.0, 860.0)
            .min_inner_size(960.0, 640.0)
            .resizable(true)
            .maximizable(true)
            .minimizable(true)
            .closable(true)
            .center()
            .decorations(true)
            .disable_drag_drop_handler()
            .user_agent(DESKTOP_USER_AGENT)
            .initialization_script(DESKTOP_INIT_SCRIPT)
            .on_navigation(move |url| match evaluate_navigation(url) {
                NavigationDecision::AllowInApp => true,
                NavigationDecision::OpenInSystemBrowser => {
                    let _ = app_handle_nav.opener().open_url(url.as_str(), None::<&str>);
                    false
                }
                NavigationDecision::Block => false,
            })
            .on_new_window(move |url, _features| {
                match evaluate_navigation(&url) {
                    NavigationDecision::AllowInApp => {
                        if let Some(win) = app_handle_new.get_webview_window("main") {
                            let _ = win.navigate(url);
                        }
                    }
                    NavigationDecision::OpenInSystemBrowser => {
                        let _ = app_handle_new.opener().open_url(url.as_str(), None::<&str>);
                    }
                    NavigationDecision::Block => {}
                }
                tauri::webview::NewWindowResponse::Deny
            });

            #[cfg(target_os = "windows")]
            {
                if let Ok(data_dir) = app.path().app_local_data_dir() {
                    let webview_dir = data_dir.join("WebView2");
                    builder = builder.data_directory(webview_dir);
                }
            }

            let window = builder.build()?;
            let _ = window.set_title("DABERHA AI Desktop");

            if let Ok(Some(start_urls)) = app.deep_link().get_current() {
                let raw_list: Vec<String> = start_urls.into_iter().map(|u| u.to_string()).collect();
                if !raw_list.is_empty() {
                    handle_deep_link_urls(app.handle(), &raw_list);
                }
            }

            spawn_background_update_check(app.handle().clone());

            let _ = PRODUCTION_ORIGIN;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running DABERHA AI Desktop");
}
