import { IS_DESKTOP } from '@/api/client'

export interface SaveOutcome {
  /** 文件已确认写入成功 */
  saved: boolean
  /** 用户主动取消了保存对话框（不是错误） */
  cancelled: boolean
  /** 实际文件名（桌面端可能由用户在对话框里改名） */
  filename: string
  error?: string
}

function basename(path: string): string {
  return path.split(/[\\/]/).pop() || path
}

/**
 * 保存备份文件。
 *
 * - Web / PWA：沿用 Blob + <a download>，浏览器自行落盘。
 * - Tauri 桌面端：WebView 没有下载管理器，走原生「另存为」对话框 + fs 写入，
 *   并明确返回成功 / 取消 / 失败三态。调用方（尤其是覆盖本地数据的恢复流程）
 *   必须拿到 saved === true 才能继续。
 */
export async function saveBackupFile(filename: string, text: string): Promise<SaveOutcome> {
  if (!IS_DESKTOP) {
    const blob = new Blob([text], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
    return { saved: true, cancelled: false, filename }
  }

  try {
    const [{ save }, { writeTextFile }, pathApi] = await Promise.all([
      import('@tauri-apps/plugin-dialog'),
      import('@tauri-apps/plugin-fs'),
      import('@tauri-apps/api/path'),
    ])

    let defaultPath = filename
    try {
      const dir = await pathApi.downloadDir()
      defaultPath = await pathApi.join(dir, filename)
    } catch {
      // 取不到下载目录时退化为只给文件名，由系统决定默认位置
    }

    const target = await save({
      defaultPath,
      filters: [{ name: 'JSON 备份文件', extensions: ['json'] }],
    })
    if (!target) return { saved: false, cancelled: true, filename }

    await writeTextFile(target, text)
    return { saved: true, cancelled: false, filename: basename(target) }
  } catch (err) {
    return {
      saved: false,
      cancelled: false,
      filename,
      error: err instanceof Error ? err.message : String(err),
    }
  }
}
