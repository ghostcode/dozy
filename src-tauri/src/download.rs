//! WebView 下载桥接
//!
//! Tauri 使用系统 WebView2 / WKWebView，它没有浏览器自带的下载管理器。
//! 若不注册 `on_download`，前端 `<a download>` + Blob URL 触发的下载会被静默丢弃
//! ——按钮看似成功、文件却从未落盘。这里把下载重定向到系统「下载」目录。

use std::path::{Path, PathBuf};
use tauri::webview::DownloadEvent;

/// 供 `WebviewWindowBuilder::on_download` 使用的回调。
/// 返回 `false` 会阻止本次下载；只有目录不可写时才拒绝。
pub fn on_download_event(event: DownloadEvent<'_>) -> bool {
    match event {
        DownloadEvent::Requested { url, destination } => {
            let suggested = destination
                .file_name()
                .and_then(|name| name.to_str())
                .map(str::to_string)
                .filter(|name| !name.trim().is_empty());

            let filename = sanitize_filename(suggested.as_deref(), &url.to_string());
            let dir = downloads_dir();
            if std::fs::create_dir_all(&dir).is_err() {
                eprintln!("[dozy] cannot create download dir {}", dir.display());
                return false;
            }

            let target = unique_path(&dir, &filename);
            eprintln!("[dozy] download {} -> {}", url, target.display());
            *destination = target;
            true
        }
        DownloadEvent::Finished { url, path, success } => {
            eprintln!(
                "[dozy] download finished url={} path={:?} success={}",
                url, path, success
            );
            true
        }
        // DownloadEvent 是 #[non_exhaustive]，未来新增变体时保持放行
        _ => true,
    }
}

/// 系统「下载」目录；取不到时回退到临时目录。
fn downloads_dir() -> PathBuf {
    let home = if cfg!(target_os = "windows") {
        std::env::var("USERPROFILE").ok()
    } else {
        std::env::var("HOME").ok()
    };

    if let Some(home) = home {
        let dir = PathBuf::from(home).join("Downloads");
        if dir.is_dir() || std::fs::create_dir_all(&dir).is_ok() {
            return dir;
        }
    }
    std::env::temp_dir()
}

/// 保留前端给出的文件名（<a download>），去掉路径分隔符与控制字符防止路径穿越。
fn sanitize_filename(suggested: Option<&str>, url: &str) -> String {
    let raw = suggested
        .map(str::to_string)
        .or_else(|| fallback_from_url(url))
        .unwrap_or_else(|| "dozy-backup.json".to_string());

    let cleaned: String = raw
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let cleaned = cleaned.trim_matches(['.', ' ']).to_string();

    if cleaned.is_empty() {
        "dozy-backup.json".to_string()
    } else {
        cleaned
    }
}

/// blob:/data: URL 没有可用文件名时，取 URL 末段作为兜底。
fn fallback_from_url(url: &str) -> Option<String> {
    let last = url.rsplit('/').next()?;
    let segment = last.split(['?', '#']).next()?;
    if segment.is_empty() || segment.len() > 120 || segment.contains(':') {
        None
    } else {
        Some(segment.to_string())
    }
}

/// 同名文件不覆盖：追加 " (1)"、"(2)" …，扩展名保持不变。
fn unique_path(dir: &Path, filename: &str) -> PathBuf {
    let candidate = dir.join(filename);
    if !candidate.exists() {
        return candidate;
    }

    let (stem, ext) = match filename.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s.to_string(), Some(e.to_string())),
        _ => (filename.to_string(), None),
    };

    for i in 1..=999 {
        let name = match &ext {
            Some(ext) => format!("{} ({}).{}", stem, i, ext),
            None => format!("{} ({})", stem, i),
        };
        let path = dir.join(name);
        if !path.exists() {
            return path;
        }
    }
    dir.join(format!("{}-{}", stem, std::process::id()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_suggested_filename() {
        assert_eq!(
            sanitize_filename(Some("dozy-backup-2026-12-10.json"), "blob:https://x/uuid"),
            "dozy-backup-2026-12-10.json"
        );
    }

    #[test]
    fn strips_path_traversal_and_invalid_chars() {
        let name = sanitize_filename(Some("..\\..\\evil:name?.json"), "blob:x");
        assert!(!name.contains('/') && !name.contains('\\'));
        assert!(!name.contains(':') && !name.contains('?'));
        assert!(!name.starts_with('.'));
        assert!(name.ends_with(".json"));
    }

    #[test]
    fn falls_back_for_blob_url() {
        // blob URL 末段含 ':' 时不可用，应回退到默认名
        assert_eq!(
            sanitize_filename(None, "blob:https://app/abc-123"),
            "abc-123"
        );
        assert_eq!(
            sanitize_filename(Some(""), "blob:https://app/https:xyz"),
            "dozy-backup.json"
        );
    }

    #[test]
    fn deduplicates_without_losing_extension() {
        let dir = std::env::temp_dir().join(format!("dozy-dl-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("dozy-backup.json"), b"first").unwrap();

        let p1 = unique_path(&dir, "dozy-backup.json");
        assert_eq!(p1.file_name().unwrap(), "dozy-backup (1).json");
        std::fs::write(&p1, b"second").unwrap();

        let p2 = unique_path(&dir, "dozy-backup.json");
        assert_eq!(p2.file_name().unwrap(), "dozy-backup (2).json");

        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn downloads_dir_is_absolute() {
        assert!(downloads_dir().is_absolute());
    }
}
