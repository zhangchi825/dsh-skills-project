/**
 * @zhangchi835/skill-manager — permanent host plugin.
 *
 * - Scans a configured folder recursively; EVERY .md file is a skill
 *   (no SKILL.md / kebab-case / frontmatter naming rules).
 * - Registers a `skill-manager` provider on ctx.skills that exposes EXACTLY
 *   the skills the user selected in the composer picker (select-to-enable).
 * - Persists { folder, selected } in ~/.dsh/skill-manager.json across
 *   restarts (migrates a legacy ~/.dsh/skills-hub.json on first run).
 * - Serves JSON endpoints under /skill-manager for the web client:
 *   GET  /skill-manager/state
 *   POST /skill-manager/set-folder   { path }
 *   POST /skill-manager/set-selected { names: string[] }
 *   POST /skill-manager/reload
 */
import { readdir, readFile, stat, mkdir, writeFile } from 'node:fs/promises'
import { join, resolve, dirname, basename } from 'node:path'
import { homedir } from 'node:os'

const NAME = 'skill-manager'
const DEFAULT_FOLDER = join(homedir(), '.dsh', 'skills')
const CONFIG_PATH = join(homedir(), '.dsh', 'skill-manager.json')
const LEGACY_CONFIG_PATH = join(homedir(), '.dsh', 'skills-hub.json')

export const inject = ['skills', 'webServer']

export function apply(ctx) {
  // inject 硬依赖保证 apply 时这两个服务必已注册（修复启动并发竞态：
  // 之前用 ctx.get() 判空，若本行先于服务挂载则静默空返回、贡献为零）
  const skills = ctx.skills
  const webServer = ctx.webServer

  const config = { folder: DEFAULT_FOLDER, selected: [], files: [] }
  const state = {
    folderExists: false,
    scanned: false,
    scanning: false,
    scanTime: null,
    scanError: '',
    skills: [],
    otherSkills: [],
  }
  let generation = 0
  let scanPromise = null
  let scanDirty = false
  let invalidate = function () {}

  async function loadConfig() {
    let raw = null
    try {
      raw = await readFile(CONFIG_PATH, 'utf8')
    } catch (_) {
      // 新配置不存在：尝试迁移旧版 skills-hub.json
      try {
        raw = await readFile(LEGACY_CONFIG_PATH, 'utf8')
      } catch (_) {
        raw = null
      }
    }
    if (raw !== null) {
      try {
        const parsed = JSON.parse(raw)
        if (typeof parsed.folder === 'string' && parsed.folder.trim() !== '') config.folder = parsed.folder.trim()
        if (Array.isArray(parsed.selected)) config.selected = parsed.selected.filter((name) => typeof name === 'string')
        if (Array.isArray(parsed.files)) config.files = parsed.files.filter((f) => typeof f === 'string' && f.trim() !== '').map((f) => f.trim())
      } catch (_) {
        // 配置损坏：使用默认值
      }
    }
  }
  // 配置必须在任何请求与首轮扫描之前读完：否则会拿默认 folder 与空选择去扫描并写盘，
  // 覆盖用户真实的 ~/.dsh/skill-manager.json（启动瞬间到达的请求就是这条路径）
  let configReady = null
  function ensureConfig() {
    if (configReady === null) configReady = loadConfig()
    return configReady
  }
  async function persistConfig() {
    try {
      await mkdir(dirname(CONFIG_PATH), { recursive: true })
      await writeFile(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n', 'utf8')
    } catch (error) {
      ctx.logger.warn(`${NAME}: failed to persist config: ${String(error)}`)
    }
  }

  // ---------- 无命名规则解析（与动态版验证过的逻辑一致） ----------
  function kebab(value) {
    return String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').replace(/-+$/, '')
  }
  function hashText(text) {
    let h = 5381
    for (let i = 0; i < text.length; i++) h = (((h << 5) + h) + text.charCodeAt(i)) >>> 0
    return h.toString(36)
  }
  function firstLine(text) {
    const match = /^\s*([^\n\r]*)/.exec(text === undefined || text === null ? '' : String(text))
    return match === null ? '' : match[1].trim()
  }
  // 行内值：成对引号去壳、布尔、整数；与块标量无关的取值路径保持原样
  function inlineValue(text) {
    const value = String(text).trim()
    const first = value.charAt(0)
    const last = value.charAt(value.length - 1)
    if ((first === '"' && last === '"' && value.length >= 2) || (first === "'" && last === "'" && value.length >= 2)) return value.slice(1, -1)
    if (value === 'true' || value === 'false') return value === 'true'
    if (/^-?\d+$/.test(value)) return Number(value)
    return value
  }
  // 收集 start 之后的缩进块：空行算块内容，遇到取消缩进的行即结束（结束分隔线不在 raw 里）
  // 块缩进由第一个非空内容行决定；紧跟其后的行若不缩进，块就是空的（不吞掉下一个键）
  function readIndentedBlock(lines, start) {
    const rows = []
    let indent = -1
    let cursor = start
    while (cursor < lines.length) {
      const line = lines[cursor].replace(/\r$/, '')
      if (/^\s*$/.test(line)) {
        rows.push('')
        cursor++
        continue
      }
      const lead = /^[ \t]*/.exec(line)[0].length
      if (indent < 0) {
        if (lead === 0) break
        indent = lead
      }
      if (lead < indent) break
      rows.push(line.slice(indent))
      cursor++
    }
    return { rows, next: cursor }
  }
  // 折叠（>）：内容行之间的单个换行变空格，空行变一个换行（段落分隔）
  function foldRows(rows) {
    let text = ''
    let pending = 0
    let started = false
    for (const row of rows) {
      if (row === '') {
        pending++
        continue
      }
      if (started === false) {
        text += '\n'.repeat(pending)
        started = true
      } else {
        text += pending === 0 ? ' ' : '\n'.repeat(pending)
      }
      pending = 0
      text += row
    }
    return text + '\n'.repeat(pending)
  }
  // chomping：'-' 去掉末尾换行，'+' 全部保留，缺省（clip）保留一个
  function chompText(text, marker) {
    const kept = text.replace(/[\r\n]+$/, '')
    if (marker === '-') return kept
    if (marker === '+') return text
    return kept === '' ? '' : kept + '\n'
  }
  // 块标量取值：先按折叠/保留拼行并 chomping；选择器与模型目录只显示一行，
  // 所以末尾换行一律去掉，内部换行原样保留
  function blockValue(rows, style, marker) {
    return chompText(style === '|' ? rows.join('\n') : foldRows(rows), marker).trim()
  }
  // 缩进块全是 "键: 值" 行时按嵌套映射读（metadata:）；任一行不是映射行就返回 null，
  // 由调用方当多行纯量处理（description: 后面直接跟缩进文本）
  function readNestedMapping(rows) {
    const entries = []
    for (const row of rows) {
      if (row === '') continue
      const text = row.replace(/^[ \t]+/, '')
      const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(text)
      if (match === null) return null
      entries.push({ indent: row.length - text.length, key: match[1], value: match[2].trim() })
    }
    if (entries.length === 0) return null
    const root = {}
    const stack = [{ indent: -1, container: root }]
    for (const entry of entries) {
      while (stack.length > 1 && entry.indent <= stack[stack.length - 1].indent) stack.pop()
      const parent = stack[stack.length - 1].container
      if (entry.value === '') {
        const child = {}
        parent[entry.key] = child
        stack.push({ indent: entry.indent, container: child })
      } else {
        parent[entry.key] = inlineValue(entry.value)
      }
    }
    return root
  }
  function parseFrontmatterFields(raw) {
    const data = Object.create(null)
    const lines = raw.split('\n')
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].replace(/\r$/, '')
      const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line)
      if (match === null) continue
      const key = match[1]
      const inline = match[2].trim()
      // 块标量指示符：> | >- >+ |- |+
      const indicator = /^([>|])([+-]?)$/.exec(inline)
      if (indicator !== null) {
        const block = readIndentedBlock(lines, i + 1)
        data[key] = blockValue(block.rows, indicator[1], indicator[2])
        i = block.next - 1
        continue
      }
      if (inline !== '') {
        data[key] = inlineValue(inline)
        continue
      }
      // 值整个缺席：随后的缩进块可能是嵌套映射（metadata:），也可能是多行纯量（description:）
      const block = readIndentedBlock(lines, i + 1)
      if (block.rows.length === 0) {
        data[key] = ''
        continue
      }
      const mapping = readNestedMapping(block.rows)
      data[key] = mapping === null ? blockValue(block.rows, '>', '') : mapping
      i = block.next - 1
    }
    return data
  }
  function parseFrontmatter(text) {
    if (typeof text !== 'string' || text.length === 0) return null
    const firstEnd = text.indexOf('\n')
    if (firstEnd < 0) return null
    if (text.slice(0, firstEnd).replace(/\r$/, '') !== '---') return null
    let lineStart = firstEnd + 1
    while (lineStart <= text.length) {
      const nextNewline = text.indexOf('\n', lineStart)
      const lineEnd = nextNewline < 0 ? text.length : nextNewline
      if (text.slice(lineStart, lineEnd).replace(/\r$/, '') === '---') {
        const bodyStart = nextNewline < 0 ? text.length : nextNewline + 1
        return { data: parseFrontmatterFields(text.slice(firstEnd + 1, lineStart)), body: text.slice(bodyStart) }
      }
      if (nextNewline < 0) return null
      lineStart = nextNewline + 1
    }
    return null
  }
  function parseSkill(text, rel, fallbackName) {
    // 带 BOM 的 UTF-8 文件（记事本"UTF-8 带 BOM"另存）首行不等于 '---'，
    // 整段 frontmatter 会被忽略：名称退化成文件名、描述变成 '---'
    if (typeof text === 'string' && text.charCodeAt(0) === 0xfeff) text = text.slice(1)
    const fm = parseFrontmatter(text)
    const fileName = rel.replace(/^.*[\\/]/, '')
    const stem = fileName.replace(/\.md$/i, '')
    let name = null
    let description = null
    let whenToUse
    let metadata
    if (fm !== null) {
      if (typeof fm.data.name === 'string' && fm.data.name.trim() !== '') name = fm.data.name.trim()
      if (typeof fm.data.description === 'string' && fm.data.description.trim() !== '') description = fm.data.description.trim()
      if (typeof fm.data['whenToUse'] === 'string' && fm.data['whenToUse'].trim() !== '') whenToUse = fm.data['whenToUse'].trim()
      if (fm.data.metadata !== null && typeof fm.data.metadata === 'object' && !Array.isArray(fm.data.metadata)) metadata = fm.data.metadata
    }
    if (name === null) name = fallbackName !== undefined ? fallbackName : stem
    let finalName = kebab(name)
    if (finalName === '') finalName = 'skill-' + hashText(rel)
    if (finalName.length > 64) finalName = finalName.slice(0, 64).replace(/-+$/, '')
    const body = fm === null ? text : fm.body
    if (description === null) {
      description = firstLine(body)
      if (description === '') description = 'Skill loaded from ' + rel
    }
    return { name: finalName, description, whenToUse, metadata, content: String(body).trim() }
  }

  // ---------- 递归扫描 ----------
  // 目录型（复合）技能：非根目录内存在 SKILL.md（不区分大小写）时，
  // 整个目录视为一个技能（frontmatter 名称优先，否则用目录名），
  // 目录内其余 .md/子目录都是附属资源，不再注册为独立技能。
  async function walk(dir, rel, found, errors, depth, budget, isRoot) {
    if (depth > 24 || budget.count >= 4000) return
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch (error) {
      errors.push(`listDir failed ${rel}: ${String(error)}`)
      return
    }
    if (isRoot !== true) {
      const skillMd = entries.find((e) => e.isFile() && /^skill\.md$/i.test(e.name))
      if (skillMd !== undefined) {
        const full = join(dir, skillMd.name)
        let text
        try {
          text = await readFile(full, 'utf8')
        } catch (error) {
          errors.push(`read failed ${rel}/${skillMd.name}: ${String(error)}`)
          return
        }
        const dirName = rel.split('/').pop()
        const parsed = parseSkill(text, rel + '/' + skillMd.name, dirName)
        found.push({ name: parsed.name, description: parsed.description, whenToUse: parsed.whenToUse, rel: rel + '/' + skillMd.name, path: full, metadata: parsed.metadata, base: dir })
        return
      }
    }
    for (const entry of entries) {
      if (budget.count >= 4000) break
      budget.count++
      const childRel = rel === '' ? entry.name : rel + '/' + entry.name
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full, childRel, found, errors, depth + 1, budget, false)
      } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
        let text
        try {
          text = await readFile(full, 'utf8')
        } catch (error) {
          errors.push(`read failed ${childRel}: ${String(error)}`)
          continue
        }
        const parsed = parseSkill(text, childRel)
        found.push({ name: parsed.name, description: parsed.description, whenToUse: parsed.whenToUse, rel: childRel, path: full, metadata: parsed.metadata, base: dir })
      }
    }
  }

  async function collectOtherSkills() {
    try {
      const list = await skills.list({})
      const out = []
      for (const s of list) {
        if (s === null || typeof s !== 'object' || s.provider === 'skill-manager') continue
        out.push({
          name: typeof s.name === 'string' ? s.name : '',
          description: typeof s.description === 'string' ? s.description : '',
          provider: typeof s.provider === 'string' ? s.provider : '',
          source: typeof s.source === 'string' ? s.source : '',
        })
      }
      return out
    } catch (_) {
      return []
    }
  }

  async function scanNow() {
    const gen = ++generation
    state.scanning = true
    state.scanError = ''
    const errors = []
    const found = []
    try {
      // 显式指定的单个技能文件优先加载（与文件夹技能重名时以文件为准）
      for (const file of config.files) {
        if (typeof file !== 'string' || file.trim() === '') continue
        const full = resolve(file.trim())
        let text
        try {
          text = await readFile(full, 'utf8')
        } catch (error) {
          errors.push(`file load failed ${file}: ${String(error)}`)
          continue
        }
        const parsed = parseSkill(text, basename(full))
        found.push({ name: parsed.name, description: parsed.description, whenToUse: parsed.whenToUse, rel: basename(full), path: full, metadata: parsed.metadata, base: dirname(full), origin: 'file' })
      }
      const root = resolve(config.folder)
      let info
      try {
        info = await stat(root)
      } catch (_) {
        info = undefined
      }
      if (info === undefined) {
        state.folderExists = false
        errors.push(`folder not found: ${config.folder}`)
      } else if (!info.isDirectory()) {
        state.folderExists = false
        errors.push(`not a directory: ${config.folder}`)
      } else {
        state.folderExists = true
        await walk(root, '', found, errors, 0, { count: 0 }, true)
      }
    } catch (error) {
      errors.push(String(error))
    }
    if (gen !== generation) return
    const seen = Object.create(null)
    const out = []
    for (const s of found) {
      if (seen[s.name] === true) continue
      seen[s.name] = true
      out.push(s)
    }
    out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    // 只在扫描健康（文件夹存在且无读错误）时裁剪勾选：一次临时性失败（盘未挂载、权限抖动）
    // 若也裁剪，用户的整份勾选会被静默清空，并在下一次 persist 时永久写盘丢掉
    if (state.folderExists === true && errors.length === 0) config.selected = config.selected.filter((name) => seen[name] === true)
    state.skills = out
    state.scanError = errors.join('; ')
    state.scanned = true
    state.scanning = false
    state.scanTime = new Date().toISOString()
    state.otherSkills = await collectOtherSkills()
    try { invalidate() } catch (_) {}
    ctx.logger.info(`[${NAME}] scan complete: ${out.length} skills, errors: ${errors.length === 0 ? 'none' : errors.join('; ')}`)
  }

  function scheduleScan() {
    // 扫描进行中又收到请求（set-folder/set-files/reload）时不能直接复用旧扫描，
    // 否则新配置要等用户手动「重新扫描」才生效：置脏标记，本轮结束后按最新配置补扫一次
    if (scanPromise !== null) {
      scanDirty = true
      return scanPromise
    }
    const promise = (async () => {
      do {
        scanDirty = false
        await scanNow()
      } while (scanDirty === true)
    })().catch((error) => {
      state.scanError = String(error)
      state.scanning = false
      ctx.logger.error(`[${NAME}] scan failed: ${String(error)}`)
    }).finally(() => {
      scanPromise = null
    })
    scanPromise = promise
    return promise
  }

  // ---------- skills 提供者：只暴露已勾选技能 ----------
  ctx.effect(() => skills.registerProvider((control) => {
    invalidate = () => {
      try { control.invalidate() } catch (_) {}
    }
    return {
      name: 'skill-manager',
      async list(options) {
        const signal = options === undefined ? undefined : options.signal
        const selectedSet = Object.create(null)
        for (const name of config.selected) selectedSet[name] = true
        const out = []
        for (const s of state.skills) {
          // 取消中的发现必须按契约标记为不完整：返回普通数组会被注册表当成完整目录缓存
          if (signal !== undefined && signal.aborted) return { candidates: out, complete: false }
          if (selectedSet[s.name] !== true) continue
          const candidate = {
            name: s.name,
            description: s.description,
            invocation: { modelInvocable: true, userInvocable: true },
            source: 'custom',
            provider: 'skill-manager',
            rank: 350,
            locator: { path: s.path, rel: s.rel, base: s.base },
            resourceBase: { kind: 'directory', path: s.base !== undefined ? s.base : resolve(config.folder) },
            path: s.path,
          }
          if (s.whenToUse !== undefined) candidate.whenToUse = s.whenToUse
          out.push(candidate)
        }
        return out
      },
      async get(candidate, options) {
        const signal = options === undefined ? undefined : options.signal
        const loc = candidate === null || candidate === undefined ? null : candidate.locator
        const path = loc === null || loc === undefined ? undefined : loc.path
        if (typeof path !== 'string' || path === '') return undefined
        if (signal !== undefined && signal.aborted) return undefined
        let text
        try {
          text = await readFile(path, 'utf8')
        } catch (_) {
          return undefined
        }
        if (signal !== undefined && signal.aborted) return undefined
        const rel = loc === null || loc === undefined ? '' : loc.rel
        const parsed = parseSkill(text, typeof rel === 'string' ? rel : '')
        const definition = {
          name: candidate.name,
          description: parsed.description,
          invocation: { modelInvocable: true, userInvocable: true },
          source: 'custom',
          provider: 'skill-manager',
          resourceBase: { kind: 'directory', path: loc !== null && loc !== undefined && typeof loc.base === 'string' ? loc.base : resolve(config.folder) },
          path,
          content: parsed.content,
        }
        if (parsed.whenToUse !== undefined) definition.whenToUse = parsed.whenToUse
        if (parsed.metadata !== undefined) definition.metadata = parsed.metadata
        return definition
      },
    }
  }), `${NAME} provider`)

  // ---------- Client JSON 视图 ----------
  function buildView() {
    const set = Object.create(null)
    for (const name of config.selected) set[name] = true
    const skillRows = []
    for (const s of state.skills) {
      skillRows.push({
        name: s.name,
        description: s.description,
        whenToUse: s.whenToUse === undefined ? null : s.whenToUse,
        rel: s.rel,
        path: s.path,
        origin: s.origin === undefined ? null : s.origin,
        selected: set[s.name] === true,
      })
    }
    return {
      folder: config.folder,
      folderExists: state.folderExists,
      scanned: state.scanned,
      scanning: state.scanning,
      scanTime: state.scanTime,
      scanError: state.scanError,
      skills: skillRows,
      selected: config.selected.slice(),
      files: config.files.slice(),
      otherSkills: state.otherSkills.slice(),
    }
  }

  // ---------- Web 路由 ----------
  const sendJson = (res, code, value) => {
    const body = JSON.stringify(value)
    res.writeHead(code, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
      'Cache-Control': 'no-store',
    })
    res.end(body)
  }
  const readJsonBody = (req) => new Promise((resolveBody) => {
    const chunks = []
    let size = 0
    let settled = false
    const finish = (value) => {
      if (settled === true) return
      settled = true
      resolveBody(value)
    }
    req.on('data', (chunk) => {
      size += chunk.length
      if (size <= 1024 * 1024) chunks.push(chunk)
    })
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8')
      try {
        finish(raw === '' ? {} : JSON.parse(raw))
      } catch (_) {
        finish({})
      }
    })
    req.on('error', () => finish({}))
    // 客户端中途断开时不会触发 end：不兜底会让路由处理器永远挂起（闭包与连接一起泄漏）
    req.on('close', () => finish({}))
  })

  ctx.effect(() => webServer.register({
    kind: 'prefix',
    path: '/skill-manager',
    handler: async (req, res) => {
      try {
        await ensureConfig()
        const pathname = new URL(req.url, 'http://localhost').pathname.replace(/\/+$/, '')
        if (req.method === 'GET' && pathname === '/skill-manager/state') {
          return sendJson(res, 200, await buildView())
        }
        if (req.method === 'POST' && pathname === '/skill-manager/set-files') {
          const body = await readJsonBody(req)
          const files = Array.isArray(body.files) ? body.files.filter((f) => typeof f === 'string' && f.trim() !== '').map((f) => f.trim()) : []
          const unique = []
          for (const f of files) if (!unique.includes(f)) unique.push(f)
          config.files = unique
          await persistConfig()
          await scheduleScan()
          return sendJson(res, 200, await buildView())
        }
        if (req.method === 'POST' && pathname === '/skill-manager/set-folder') {
          const body = await readJsonBody(req)
          const folder = typeof body.path === 'string' ? body.path.trim() : ''
          if (folder !== '') {
            config.folder = folder
            await persistConfig()
          }
          await scheduleScan()
          return sendJson(res, 200, await buildView())
        }
        if (req.method === 'POST' && pathname === '/skill-manager/set-selected') {
          const body = await readJsonBody(req)
          // 首轮扫描未落地时 state.skills 为空，直接按已知名称裁剪会把整份勾选清空并写盘
          if (state.scanned !== true) await scheduleScan()
          const names = Array.isArray(body.names) ? body.names.filter((name) => typeof name === 'string') : []
          const known = Object.create(null)
          for (const s of state.skills) known[s.name] = true
          const next = []
          for (const name of names) {
            if (known[name] === true && !next.includes(name)) next.push(name)
          }
          config.selected = next
          try { invalidate() } catch (_) {}
          await persistConfig()
          return sendJson(res, 200, await buildView())
        }
        if (req.method === 'POST' && pathname === '/skill-manager/reload') {
          await scheduleScan()
          return sendJson(res, 200, await buildView())
        }
        sendJson(res, 404, { error: 'not found' })
      } catch (error) {
        ctx.logger.warn(`[${NAME}] route error: ${String(error)}`)
        try {
          sendJson(res, 500, { error: String(error) })
        } catch (_) {}
      }
    },
  }), `${NAME} web route`)

  // ---------- 启动 ----------
  void (async () => {
    await ensureConfig()
    await scheduleScan()
  })()
}
