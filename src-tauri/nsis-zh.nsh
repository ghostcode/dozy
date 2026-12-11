; Dozy NSIS 简体中文安装向导语言覆盖
; 由 tauri.conf.json 的 bundle.windows.nsis.customLanguageFiles 注入。
;
; 排版要点（踩过的坑）：
;  1. NSIS 向导控件的高度是按「宋体 9pt」的固定像素设计的。字号一旦调到 10pt，
;     微软雅黑字面更高，文字塞不进固定高度的控件就会垂直重叠（单选按钮文字叠成一团）。
;  2. 手动 $\n 换行会增加行数，在高度受限的说明区（维护页、目录页）把文字挤在一起。
; 因此：统一用 9pt；说明文字保持单段让 RichEdit 自然折行；仅欢迎/完成页用空行分段
; （这两页文本区高度充足，空行能让段落更舒展）。

; ---- 字体：微软雅黑 9pt（与控件设计高度一致，清晰但不重叠）----
LangString ^Font          ${LANG_SIMPCHINESE} "Microsoft YaHei"
LangString ^FontSize      ${LANG_SIMPCHINESE} "9"

; ---- 欢迎页 / 完成页：文本区高度充足，用空行分段 ----
LangString MUI_TEXT_WELCOME_INFO_TITLE ${LANG_SIMPCHINESE} "欢迎使用 ${PRODUCTNAME} 安装程序"
LangString MUI_TEXT_WELCOME_INFO_TEXT  ${LANG_SIMPCHINESE} "此程序将引导你完成 ${PRODUCTNAME} 的安装.$\r$\n$\r$\n安装前请关闭其他正在运行的程序，以确保安装程序正确更新所需文件，避免安装后需要重新启动计算机.$\r$\n$\r$\n点击 [下一步(N)] 继续."
LangString MUI_TEXT_FINISH_INFO_TITLE  ${LANG_SIMPCHINESE} "${PRODUCTNAME} 安装完成"
LangString MUI_TEXT_FINISH_INFO_TEXT   ${LANG_SIMPCHINESE} "${PRODUCTNAME} 已安装到你的计算机.$\r$\n$\r$\n点击 [完成] 关闭安装程序."

; ---- Tauri 自定义文案：说明区高度受限，保持单段自然折行，不手动换行 ----
LangString addOrReinstall ${LANG_SIMPCHINESE} "添加/重新安装组件"
LangString alreadyInstalled ${LANG_SIMPCHINESE} "已安装"
LangString alreadyInstalledLong ${LANG_SIMPCHINESE} "${PRODUCTNAME} ${VERSION} 已经安装了。选择你想要执行的操作后点击下一步以继续。"
LangString appRunning ${LANG_SIMPCHINESE} "{{product_name}} 正在运行，请关闭后再试。"
LangString noPermissionToCloseApp ${LANG_SIMPCHINESE} "权限不足，无法关闭 {{product_name}}，请关闭后再试。"
LangString appRunningOkKill ${LANG_SIMPCHINESE} "{{product_name}} 正在运行！点击「确定」以终止运行。"
LangString chooseMaintenanceOption ${LANG_SIMPCHINESE} "选择要执行的维护操作。"
LangString chooseHowToInstall ${LANG_SIMPCHINESE} "选择你想要安装 ${PRODUCTNAME} 的方式。"
LangString createDesktop ${LANG_SIMPCHINESE} "创建桌面快捷方式"
LangString dontUninstall ${LANG_SIMPCHINESE} "请勿卸载"
LangString dontUninstallDowngrade ${LANG_SIMPCHINESE} "请勿卸载（本安装程序禁止未卸载就降级）"
LangString failedToKillApp ${LANG_SIMPCHINESE} "无法终止 {{product_name}}，请关闭后再试。"
LangString installingWebview2 ${LANG_SIMPCHINESE} "正在安装 WebView2..."
LangString newerVersionInstalled ${LANG_SIMPCHINESE} "已安装更新版本的 ${PRODUCTNAME}！不推荐安装旧版本。若确实需要，建议先卸载当前版本，选择你想要执行的操作后点击下一步以继续。"
LangString older ${LANG_SIMPCHINESE} "较旧"
LangString olderOrUnknownVersionInstalled ${LANG_SIMPCHINESE} "系统中已安装 $ExistingVersionKind 版本的 ${PRODUCTNAME}。建议先卸载当前版本后再安装，选择你想要执行的操作后点击下一步以继续。"
LangString silentDowngrades ${LANG_SIMPCHINESE} "本安装程序已禁用降级，无法静默安装，请使用图形界面。"
LangString unableToUninstall ${LANG_SIMPCHINESE} "无法卸载！"
LangString uninstallApp ${LANG_SIMPCHINESE} "卸载 ${PRODUCTNAME}"
LangString uninstallBeforeInstalling ${LANG_SIMPCHINESE} "安装前先卸载"
LangString unknown ${LANG_SIMPCHINESE} "未知"
LangString webview2AbortError ${LANG_SIMPCHINESE} "无法安装 WebView2！没有它此应用无法运行，请重启安装程序。"
LangString webview2DownloadError ${LANG_SIMPCHINESE} "错误：下载 WebView2 失败 - $Webview2DownloadResult"
LangString webview2DownloadSuccess ${LANG_SIMPCHINESE} "WebView2 引导程序下载成功"
LangString webview2Downloading ${LANG_SIMPCHINESE} "正在下载 WebView2 引导程序..."
LangString webview2InstallError ${LANG_SIMPCHINESE} "错误：安装 WebView2 失败，错误代码 $Webview2InstallExitCode"
LangString webview2InstallSuccess ${LANG_SIMPCHINESE} "WebView2 安装成功"
LangString deleteAppData ${LANG_SIMPCHINESE} "删除应用程序数据"
