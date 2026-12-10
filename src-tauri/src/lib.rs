mod download;

use tauri::webview::WebviewWindowBuilder;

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

            WebviewWindowBuilder::from_config(app.handle(), &config)?
                .initialization_script(CACHE_BUST_SCRIPT)
                .on_download(|_webview, event| download::on_download_event(event))
                .build()?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
