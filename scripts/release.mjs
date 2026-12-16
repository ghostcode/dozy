#!/usr/bin/env node
/**
 * Dozy 发布脚本 —— 触发词「构建发布版本」时执行：npm run release
 *
 * 流程：
 *   1. 收集自上次发布以来的改动（已提交 + 工作区），按规则自动判定 semver 级别
 *   2. 同步版本号到 package.json / package-lock.json / tauri.conf.json / Cargo.toml
 *   3. 重新构建 Tauri NSIS 安装包
 *   4. 输出到 landing/downloads/Dozy_<version>_x64-setup.exe（带版本号），清理旧包，
 *      并把 landing/index.html 的下载链接同步指向该最新版
 *   5. 写 .release-state.json 记录本次发布的基准，供下次判定改动
 *
 * --dry-run 只输出判定结果，不改版本、不构建。
 * --bump=patch|minor|major 强制指定级别（用于只改了配置/构建文件、自动判定认为无需发布的场景）。
 */
import {
  readFileSync,
  writeFileSync,
  existsSync,
  copyFileSync,
  readdirSync,
  statSync,
  unlinkSync,
} from 'node:fs'
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const STATE_FILE = path.join(ROOT, '.release-state.json')
const DOWNLOAD_DIR = path.join(ROOT, 'landing', 'downloads')
const LANDING_HTML = path.join(ROOT, 'landing', 'index.html')
const NSIS_DIR = path.join(ROOT, 'src-tauri', 'target', 'release', 'bundle', 'nsis')
const downloadName = (version) => `Dozy_${version}_x64-setup.exe`
const DRY_RUN = process.argv.includes('--dry-run')
const RANK = { patch: 1, minor: 2, major: 3 }
const FORCE_BUMP = process.argv.find((a) => a.startsWith('--bump='))?.slice(7)

/** 仅版本号变化的文件：这些改动不构成「功能改动」，避免重复 bump */
const VERSION_FILES = new Set([
  'package.json',
  'package-lock.json',
  'src-tauri/tauri.conf.json',
  'src-tauri/Cargo.toml',
  'src-tauri/Cargo.lock',
])
/** 脚本自身状态与临时快照：永远不算功能改动 */
const IGNORE_FILES = new Set(['.release-state.json', 'dozy-added.yaml'])
const isBuildArtifact = (f) =>
  /^Dozy_.*_x64-setup\.exe$/.test(f) || /^landing\/downloads\/.*\.exe$/.test(f)
/**
 * 发布工具链自身：改发布脚本不构成产品功能改动。
 * 且脚本内含 `BREAKING CHANGE|DROP TABLE|...` 等判定关键词，若计入 diff 会自指误判 major。
 */
const isTooling = (f) => /^scripts\//.test(f) || IGNORE_FILES.has(f)

function git(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
  } catch {
    return ''
  }
}

function run(cmd, args, env = process.env) {
  const exe = process.platform === 'win32' && cmd === 'npm' ? 'npm.cmd' : cmd
  const r = spawnSync(exe, args, { cwd: ROOT, stdio: 'inherit', shell: true, env })
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} 失败（exit ${r.status}）`)
}

function readJson(file) {
  return JSON.parse(readFileSync(file, 'utf8'))
}

// ---------- 1. 收集改动 ----------

/** 不能用整体 trim()：会吃掉首行状态位的前导空格，导致路径少一个字符 */
function statusLines() {
  return git(['status', '--porcelain', '-uall'])
    .replace(/\n+$/, '')
    .split('\n')
    .filter(Boolean)
}

function parsePath(line) {
  return line.slice(3).trim().split(' -> ').pop().replace(/^"|"$/g, '')
}

function collectChanges() {
  const state = existsSync(STATE_FILE) ? readJson(STATE_FILE) : null
  const lines = statusLines()
  const workFiles = lines.map(parsePath)

  // 首次发布没有 state，用上一次提交作基准，避免漏掉已提交的改动
  let base = state?.commit && git(['cat-file', '-t', state.commit]).trim() === 'commit' ? state.commit : null
  const firstRun = !base
  if (firstRun) base = git(['rev-parse', '--verify', 'HEAD~1']).trim() || null

  const committed = base
    ? git(['diff', '--name-only', `${base}..HEAD`]).trim().split('\n').filter(Boolean)
    : []
  const files = [...new Set([...committed, ...workFiles])].filter(Boolean)

  const fileDiff = (f) =>
    git(['diff', '--', f]) + git(['diff', '--cached', '--', f]) + (base ? git(['diff', `${base}..HEAD`, '--', f]) : '')

  // 发布流程自身产物一律不计入功能改动，否则会反过来触发下一次 bump（self-trigger）。
  // 真改了其中的配置时用 --bump= 强制指定。
  const isDownloadLinkLine = (l) => /\/downloads\/[^"'\s)]+\.exe/.test(l)
  const versionOnly = []
  const functional = []
  for (const f of files) {
    if (isBuildArtifact(f) || isTooling(f)) continue
    if (VERSION_FILES.has(f)) {
      versionOnly.push(f)
      continue
    }
    // 宣传页由脚本自动维护的下载链接行：只有这类变化时不算功能改动
    if (f === 'landing/index.html') {
      const changed = fileDiff(f)
        .split('\n')
        .filter((l) => /^[+-]/.test(l) && !/^(\+\+\+|---)/.test(l))
      if (changed.length && changed.every(isDownloadLinkLine)) {
        versionOnly.push(f)
        continue
      }
    }
    functional.push(f)
  }

  // diff 与指纹都只取功能文件：版本号文件、发布工具链（含判定关键词）不参与 semver 判定
  const diff = functional.map(fileDiff).join('\n').slice(0, 600_000)
  const diffHash = createHash('sha256').update(diff).digest('hex').slice(0, 16)
  const newFiles = state?.files ? functional.filter((f) => !state.files.includes(f)) : functional
  const unchanged = Boolean(state?.diffHash)
    ? newFiles.length === 0 && state.diffHash === diffHash
    : Boolean(state?.files) && newFiles.length === 0

  return { state, firstRun, base, lines, files, functional, newFiles, diffHash, versionOnly, diff, unchanged }
}

// ---------- 2. 判定 semver 级别 ----------

function classify({ functional, lines, diff }) {
  const reasons = []
  let level = 'patch'
  const hit = (next, reason) => {
    reasons.push(`${next.toUpperCase().padEnd(5)} ${reason}`)
    if (RANK[next] > RANK[level]) level = next
  }

  // MAJOR：破坏性 / 数据结构 / 协议层变更
  const breakingPaths = [
    /^worker\/migrations\//,
    /^worker\/src\/(sync|auth|migrate)/,
    /^src\/api\/(sync|auth)\.ts$/,
    /^src\/db\/index\.ts$/,
  ]
  for (const f of functional) {
    if (breakingPaths.some((re) => re.test(f))) hit('major', `协议/数据结构文件变更：${f}`)
  }
  if (lines.some((l) => /^D\s/.test(l) && /^src\/components\//.test(l.slice(3)))) {
    hit('major', '删除了组件（功能移除）')
  }
  if (/BREAKING CHANGE|DROP TABLE|ALTER TABLE|DELETE FROM/i.test(diff)) {
    hit('major', 'diff 含破坏性变更标记 / DDL')
  }

  // MINOR：新增功能 / 新能力 / 新增文案 key
  const added = lines
    .filter((l) => /^(\?\?|A\s)/.test(l))
    .map((l) => l.slice(3).trim().split(' -> ').pop())
    .filter(
      (f) => !isBuildArtifact(f) && !VERSION_FILES.has(f) && !isTooling(f) && !/\.(log|png|bak|yml|yaml)$/.test(f),
    )
  if (added.length) hit('minor', `新增文件 ${added.length} 个：${added.slice(0, 5).join(', ')}`)
  if (functional.includes('src/i18n/messages.ts') && /^\+\s*'[a-zA-Z0-9._-]+'\s*:/m.test(diff)) {
    hit('minor', 'i18n 字典新增 key（新功能/新文案）')
  }
  if (functional.some((f) => /^src-tauri\/(capabilities|src)\//.test(f))) {
    hit('minor', '原生能力 / Rust 侧变更')
  }
  if (functional.some((f) => /^landing\/index\.html$/.test(f)) && /^\+\s*<section/m.test(diff)) {
    hit('minor', '宣传页新增区块')
  }
  const adds = (diff.match(/^\+[^+]/gm) || []).length
  const dels = (diff.match(/^-[^-]/gm) || []).length
  if (adds > 60 && adds > dels * 2) hit('minor', `大段新增代码（+${adds}/-${dels}）`)

  if (!reasons.length) reasons.push('PATCH 默认：bug 修复 / 样式 / 文案微调 / 构建配置')
  return { level, reasons }
}

// ---------- 3. 同步版本号 ----------

function bumpVersion(level) {
  const before = readJson(path.join(ROOT, 'package.json')).version
  run('npm', ['version', level, '--no-git-tag-version'])
  const after = readJson(path.join(ROOT, 'package.json')).version

  const confPath = path.join(ROOT, 'src-tauri', 'tauri.conf.json')
  const conf = readJson(confPath)
  conf.version = after
  writeFileSync(confPath, JSON.stringify(conf, null, 2) + '\n')

  const cargoPath = path.join(ROOT, 'src-tauri', 'Cargo.toml')
  const cargo = readFileSync(cargoPath, 'utf8')
  const next = cargo.replace(/^version = "[\d.]+"$/m, `version = "${after}"`)
  if (next === cargo) throw new Error('Cargo.toml 未找到 package version 行')
  writeFileSync(cargoPath, next)

  return { before, after }
}

function findNSIS() {
  const candidates = [
    'C:\\Users\\zhuxy607\\AppData\\Local\\tauri\\NSIS',
    'C:\\Program Files (x86)\\NSIS',
    'C:\\Program Files\\NSIS',
  ]
  const found = candidates.find((p) => existsSync(path.join(p, 'makensis.exe')))
  if (!found) throw new Error('未找到完整版 NSIS（需含 Include/Win/RestartManager.nsh）')
  return found
}

function buildAndCopy(version) {
  const env = { ...process.env, NSIS_PATH: findNSIS() }
  run('npm', ['run', 'tauri:build'], env)

  const name = downloadName(version)
  const out = path.join(DOWNLOAD_DIR, name)
  const expected = path.join(NSIS_DIR, name)
  let exe = expected
  if (!existsSync(exe)) {
    const all = readdirSync(NSIS_DIR).filter((f) => f.endsWith('.exe'))
    if (all.length !== 1) throw new Error(`未找到唯一构建产物：${all.join(', ') || '无'}`)
    exe = path.join(NSIS_DIR, all[0])
  }
  copyFileSync(exe, out)

  // 只保留当前版本的安装包，避免 landing/downloads 堆积二进制（也避免 CDN 缓存旧包被误下载）
  const removed = []
  for (const f of readdirSync(DOWNLOAD_DIR)) {
    if (!f.endsWith('.exe') || f === name) continue
    unlinkSync(path.join(DOWNLOAD_DIR, f))
    removed.push(f)
  }

  // 宣传页两处下载链接自动指向最新版本；版本化文件名顺带绕开 CDN 缓存旧包
  const html = readFileSync(LANDING_HTML, 'utf8')
  const next = html.replace(/(\/downloads\/)[^"'\s)]+\.exe/g, `$1${name}`)
  const linkUpdated = next !== html
  if (linkUpdated) writeFileSync(LANDING_HTML, next)

  return { exe, out, name, size: statSync(out).size, removed, linkUpdated }
}

// ---------- main ----------

function main() {
  const changes = collectChanges()
  const judged = classify(changes)
  const forced = Boolean(FORCE_BUMP && RANK[FORCE_BUMP])
  const level = forced ? FORCE_BUMP : judged.level
  const reasons = forced ? [`FORCE 强制指定 ${FORCE_BUMP.toUpperCase()}`] : judged.reasons
  const oldVersion = readJson(path.join(ROOT, 'package.json')).version
  const [maj, min, pat] = oldVersion.split('.').map(Number)
  const nextVersion =
    level === 'major' ? `${maj + 1}.0.0` : level === 'minor' ? `${maj}.${min + 1}.0` : `${maj}.${min}.${pat + 1}`

  console.log('=== Dozy 发布判定 ===')
  console.log(`当前版本    ${oldVersion}  →  ${nextVersion}  (${level})`)
  console.log(
    `基准        ${changes.base ? changes.base.slice(0, 8) : '无父提交'}${changes.firstRun ? '（首次发布，基准取上一次提交）' : ''}`,
  )
  console.log(`功能改动    ${changes.functional.length} 个文件`)
  changes.functional.slice(0, 30).forEach((f) => console.log(`  - ${f}`))
  if (changes.functional.length > 30) console.log(`  ... 另 ${changes.functional.length - 30} 个`)
  console.log(`配置/版本文件（不计功能改动）  ${changes.versionOnly.join(', ') || '无'}${forced ? '  [强制 bump]' : ''}`)
  console.log(`改动指纹    ${changes.diffHash}${changes.state?.diffHash ? `（上次 ${changes.state.diffHash}）` : ''}`)
  console.log('判定依据')
  reasons.forEach((r) => console.log(`  ${r}`))

  if (!forced && changes.unchanged) {
    console.log('\n与上次发布相比没有新改动，无需发布。')
    return
  }
  if (!forced && !changes.functional.length) {
    console.log('\n只有版本号/构建产物变化，没有功能改动，无需发布。')
    return
  }
  if (DRY_RUN) {
    console.log('\n--dry-run：以上为判定预览，未改版本、未构建。')
    return
  }

  const { before, after } = bumpVersion(level)
  console.log(`\n版本号已同步：${before} → ${after}`)
  const { exe, out, name, size, removed, linkUpdated } = buildAndCopy(after)
  console.log(`构建产物：${path.relative(ROOT, exe)}`)
  console.log(`已输出到：${path.relative(ROOT, out)} (${(size / 1024 / 1024).toFixed(2)} MiB)`)
  console.log(`宣传页下载链接：${name}${linkUpdated ? '（已同步更新）' : '（本就一致）'}`)
  if (removed.length) console.log(`清理旧包：${removed.join(', ')}`)

  writeFileSync(
    STATE_FILE,
    JSON.stringify(
      {
        version: after,
        commit: git(['rev-parse', 'HEAD']).trim(),
        releasedAt: new Date().toISOString(),
        bump: level,
        download: downloadName(after),
        reasons,
        files: changes.functional,
        diffHash: changes.diffHash,
      },
      null,
      2,
    ) + '\n',
  )
  console.log('\n完成。下一步（本脚本不做）：提交 git / 部署宣传页 / 发版 Web。')
}

try {
  main()
} catch (e) {
  console.error(`\n发布失败：${e.message}`)
  process.exit(1)
}
