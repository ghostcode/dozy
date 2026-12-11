mod download;

use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::webview::WebviewWindowBuilder;
use tauri::{Manager, WindowEvent};

// 早期 PWA 构建在 WebView2 profile 里注册过 Service Worker，它一直在用 CacheStorage
// 返回旧前端（旧文案 / 旧资源 hash），导致覆盖安装新 exe 后界面仍是旧版本。
// 桌面端已不再生成 sw.js，这里做一次性清理：注销残留注册 + 清 CacheStorage + 强制重载，
// 让窗口重新加载 exe 内嵌资源。只动 SW / CacheStorage，不碰 IndexedDB / Local Storage。
const CACHE_BUST_SCRIPT: &str = r#"
(function () {
  var KEY = '__dozy_sw_cleared__';
  document.addEventListener('DOMContentLoaded', function () {
    // 新前端带版本标记，说明没有被旧 Service Worker 劫持
    if (document.querySelector('meta[name="dozy-build"]')) return;
    var cleared = false;
    try { cleared = sessionStorage.getItem(KEY) === '1'; } catch (e) {}
    if (cleared) return;
    try { sessionStorage.setItem(KEY, '1'); } catch (e) {}
    var reload = function () {
      try { location.reload(true); } catch (e) {}
    };
    var tasks = [];
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        tasks.push(navigator.serviceWorker.getRegistrations().then(function (regs) {
          return Promise.all(regs.map(function (r) { return r.unregister(); }));
        }));
      }
    } catch (e) {}
    try {
      if (window.caches && caches.keys) {
        tasks.push(caches.keys().then(function (keys) {
          return Promise.all(keys.map(function (k) { return caches.delete(k); }));
        }));
      }
    } catch (e) {}
    Promise.all(tasks).then(reload, reload);
  });
})();
"#;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // 单实例必须第一个注册：第二个进程启动时插件会在已有实例里触发此回调，
        // 我们恢复并置前托盘里的窗口，随后第二个进程自动退出（不会开出第二个应用）。
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            // 窗口参数仍写在 tauri.conf.json（app.windows[0].create = false），
            // 这里接管创建过程，才能挂上 WebView 下载处理器。
            let config = app
                .config()
                .app
                .windows
                .first()
                .cloned()
                .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "missing window config"))?;

            let window = WebviewWindowBuilder::from_config(app.handle(), &config)?
                .initialization_script(CACHE_BUST_SCRIPT)
                .on_download(|_webview, event| download::on_download_event(event))
                .build()?;

            // 关闭按钮只隐藏到托盘，不退出进程；彻底退出走托盘菜单「退出 Dozy」。
            let window_on_close = window.clone();
            window.on_window_event(move |event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    let _ = window_on_close.hide();
                }
            });

            // 托盘常驻：左键切换窗口显示，右键弹出菜单（显示 / 隐藏 / 退出）。
            let show_item = MenuItem::with_id(app, "show", "显示窗口", true, None::<&str>)?;
            let hide_item = MenuItem::with_id(app, "hide", "隐藏窗口", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出 Dozy", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &hide_item, &quit_item])?;

            let tray_icon = app
                .default_window_icon()
                .cloned()
                .ok_or_else(|| std::io::Error::new(std::io::ErrorKind::NotFound, "missing tray icon"))?;

            TrayIconBuilder::new()
                .icon(tray_icon)
                .menu(&menu)
                .tooltip("Dozy — Do less. Do easy.")
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.show();
                            let _ = w.set_focus();
                        }
                    }
                    "hide" => {
                        if let Some(w) = app.get_webview_window("main") {
                            let _ = w.hide();
                        }
                    }
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        let app = tray.app_handle();
                        if let Some(w) = app.get_webview_window("main") {
                            if w.is_visible().unwrap_or(false) {
                                let _ = w.hide();
                            } else {
                                let _ = w.show();
                                let _ = w.set_focus();
                            }
                        }
                    }
                })
                .build(app)?;

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
