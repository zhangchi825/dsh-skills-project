// @zhangchi835/skill-manager 冒烟测试（零依赖，只用 Node 内置模块）
// 在 plugin/ 下运行：node test/smoke.mjs
// 在仓库根运行：   node plugin/test/smoke.mjs
// 全程把 HOME/USERPROFILE 指向临时目录，绝不触碰真实的 ~/.dsh
// 用到的假 ctx 形状来自真实 DSH 服务契约：
//   ctx.skills.registerProvider(create) -> create({ signal, invalidate }) 同步返回 provider
//   ctx.webServer.register({ kind: 'prefix', path, handler }) -> 返回注销函数
//   ctx.effect(cb, label)、ctx.logger.{info,warn,error}
import { spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const libIndex = join(here, '..', 'lib', 'index.js')
const libClient = join(here, '..', 'lib', 'client.js')

let passed = 0
let failed = 0
function check(label, ok, detail) {
  if (ok === true) {
    passed += 1
    console.log('PASS  ' + label)
  } else {
    failed += 1
    console.log('FAIL  ' + label + (detail === undefined ? '' : '  -> ' + String(detail)))
  }
  return ok === true
}
function checkEqual(label, actual, expected) {
  const a = JSON.stringify(actual)
  const e = JSON.stringify(expected)
  return check(label + '  [期望 ' + e + ']', a === e, '实际 ' + a)
}

// ---------- 假 ctx ----------
function makeCtx() {
  const routes = []
  const effects = []
  const logs = []
  const skillsProbe = { createCalls: 0, provider: null, invalidateCalls: 0 }
  const skills = {
    registerProvider(create) {
      skillsProbe.createCalls += 1
      skillsProbe.provider = create({
        signal: new AbortController().signal,
        invalidate() { skillsProbe.invalidateCalls += 1 },
      })
      return () => { skillsProbe.provider = null }
    },
    async list() {
      // 模拟其他提供者的只读技能；第二条用于验证 provider === 'skill-manager' 被过滤掉
      return [
        { name: 'shipped-a', description: 'bundled a', provider: 'filesystem', source: 'bundled' },
        { name: 'mine', description: 'self', provider: 'skill-manager', source: 'custom' },
      ]
    },
  }
  const webServer = {
    register(route) {
      routes.push(route)
      return () => {
        const at = routes.indexOf(route)
        if (at >= 0) routes.splice(at, 1)
      }
    },
  }
  const logger = {
    info(message) { logs.push('info ' + String(message)) },
    warn(message) { logs.push('warn ' + String(message)) },
    error(message) { logs.push('error ' + String(message)) },
  }
  const ctx = {
    skills,
    webServer,
    logger,
    effect(callback, label) {
      const disposer = callback()
      effects.push({ label, disposer })
      return () => { if (typeof disposer === 'function') disposer() }
    },
  }
  return {
    ctx,
    routes,
    effects,
    logs,
    skillsProbe,
    scanCompleteCount() { return logs.filter((l) => l.indexOf('scan complete') >= 0).length },
  }
}

// ---------- 假 req/res 请求驱动 ----------
// 事件在被订阅前先缓冲：真实 IncomingMessage 无人消费时会暂停，处理器晚订阅也不会丢请求体
function makeReq(method, url) {
  const listeners = new Map()
  const queue = []
  const dispatch = (event, value) => {
    for (const callback of listeners.get(event) || []) callback(value)
  }
  const req = {
    method,
    url,
    on(event, callback) {
      const list = listeners.get(event) || []
      list.push(callback)
      listeners.set(event, list)
      if (event === 'end' && queue.length > 0) {
        while (queue.length > 0) {
          const item = queue.shift()
          dispatch(item.event, item.value)
        }
      }
      return req
    },
    emit(event, value) {
      if ((listeners.get(event) || []).length === 0) {
        queue.push({ event, value })
        return
      }
      dispatch(event, value)
    },
  }
  return req
}

function startRoute(routes, method, url) {
  const route = routes.find((r) => r.kind === 'prefix' && (url === r.path || url.startsWith(r.path + '/')))
  if (route === undefined) throw new Error('no route for ' + url)
  const req = makeReq(method, url)
  const res = {
    statusCode: null,
    headers: null,
    raw: null,
    writeHead(code, headers) { this.statusCode = code; this.headers = headers },
    end(body) { this.raw = body },
  }
  const done = route.handler(req, res).then(() => ({
    status: res.statusCode,
    headers: res.headers,
    raw: res.raw,
    json: res.raw === null || res.raw === undefined ? null : JSON.parse(res.raw),
  }))
  const feed = (body, rawBody) => {
    if (rawBody !== undefined) req.emit('data', Buffer.from(rawBody, 'utf8'))
    else if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body), 'utf8'))
    req.emit('end')
  }
  return { done, feed }
}
async function callRoute(routes, method, url, body, rawBody) {
  const request = startRoute(routes, method, url)
  request.feed(body, rawBody)
  return request.done
}

async function getState(routes) {
  const response = await callRoute(routes, 'GET', '/skill-manager/state')
  return response.json
}

async function waitScanned(routes) {
  for (let i = 0; i < 600; i++) {
    const view = await getState(routes)
    if (view.scanned === true && view.scanning !== true) return view
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  return getState(routes)
}

// 受限沙箱下捕管道 stdio 会 EPERM：先试管道（能拿到报错文本），失败再退化为只看退出码
function runNodeCheck(file) {
  const piped = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' })
  if (piped.error === undefined) return { status: piped.status, stderr: piped.stderr === null || piped.stderr === undefined ? '' : piped.stderr }
  const silent = spawnSync(process.execPath, ['--check', file], { stdio: 'ignore' })
  return { status: silent.error === undefined ? silent.status : null, stderr: silent.error === undefined ? '' : String(silent.error) }
}

async function makeTempBase() {
  try {
    return await mkdtemp(join(tmpdir(), 'skill-manager-smoke-'))
  } catch (_) {
    // tmpdir 不可写时退回到 cwd 下的临时目录（结束时同样删除）
    return await mkdtemp(join(process.cwd(), '.skill-manager-smoke-'))
  }
}

async function writeFiles(base, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = join(base, rel)
    await mkdir(dirname(full), { recursive: true })
    await writeFile(full, content)
  }
}

async function main() {
  const tmpBase = await makeTempBase()
  console.log('临时目录: ' + tmpBase)
  try {
    const home = join(tmpBase, 'home')
    const legacyFolder = join(tmpBase, 'legacy-skills')
    const skillsFolder = join(tmpBase, 'skills')
    const emptyFolder = join(tmpBase, 'empty')
    const bigFolder = join(tmpBase, 'big')
    const looseFile = join(tmpBase, 'single', 'loose.md')

    await mkdir(join(home, '.dsh'), { recursive: true })
    await mkdir(emptyFolder, { recursive: true })
    await writeFiles(legacyFolder, {
      'legacy-skill.md': '---\nname: Legacy Skill\ndescription: legacy folder skill\nwhenToUse: 验证旧配置迁移\n---\nLegacy body.\n',
    })
    await writeFiles(skillsFolder, {
      'good.md': '---\nname: Good Name\ndescription: "quoted description"\nwhenToUse: when smoke test runs\n---\nGood body content.\n',
      '中文命名测试.md': '# 中文技能\n\n没有任何 frontmatter。\n',
      'sub/bundle/SKILL.md': '---\nname: Bundled Skill\ndescription: 目录型技能\n---\nBundle body.\n',
      'sub/bundle/extra.md': '附属资源，不应被单独注册。\n',
      'sub/nested.md': '---\nname: Nested Skill\ndescription: 子目录里的一层松散技能\n---\nNested body.\n',
      'empty.md': '',
      'malformed.md': '---\nname: [坏掉的 frontmatter\n没有结束分隔线\n',
      'binary.md': Buffer.from([0x00, 0xff, 0xfe, 0x80, 0x81, 0x0a, 0x00]),
      'bom.md': '\uFEFF' + '---\nname: Bom Skill\ndescription: 带 BOM 的 frontmatter\n---\nBom body.\n',
    })
    const bigFiles = {}
    for (let i = 1; i <= 60; i++) bigFiles['f-' + String(i).padStart(2, '0') + '.md'] = 'body ' + i + '\n'
    await writeFiles(bigFolder, bigFiles)
    await writeFiles(tmpBase, { 'single/loose.md': '---\nname: Loose Skill\ndescription: 单个文件加载\n---\nLoose body.\n' })

    // 旧版配置：只写 skills-hub.json，新路径 skill-manager.json 故意不存在
    await writeFile(join(home, '.dsh', 'skills-hub.json'), JSON.stringify({ folder: legacyFolder, selected: ['legacy-skill'] }, null, 2) + '\n', 'utf8')

    // 必须在 import 之前改掉 home：CONFIG_PATH/DEFAULT_FOLDER 在模块顶层由 homedir() 计算
    process.env.USERPROFILE = home
    process.env.HOME = home

    // ---------- 1. 模块导出 ----------
    const mod = await import(pathToFileURL(libIndex).href)
    checkEqual('index.js 导出 inject', mod.inject, ['skills', 'webServer'])
    check('index.js 导出 apply 是函数', typeof mod.apply === 'function', typeof mod.apply)
    checkEqual('apply(ctx) 只接受一个参数', mod.apply.length, 1)

    // ---------- 2. apply() 注册动作 ----------
    const first = makeCtx()
    let applyError = null
    try {
      mod.apply(first.ctx)
    } catch (error) {
      applyError = error
    }
    check('apply() 不抛错', applyError === null, applyError === null ? '' : String(applyError))
    checkEqual('apply() 注册 1 个 ctx.effect', first.effects.length, 2)
    check('effect 标签都带 skill-manager', first.effects.every((e) => String(e.label).indexOf('skill-manager') >= 0), JSON.stringify(first.effects.map((e) => e.label)))
    checkEqual('webServer 注册 1 条路由', first.routes.length, 1)
    checkEqual('路由是 /skill-manager 前缀', [first.routes[0].kind, first.routes[0].path], ['prefix', '/skill-manager'])
    checkEqual('skills.registerProvider 被调用 1 次', first.skillsProbe.createCalls, 1)
    check('provider 名称是 skill-manager', first.skillsProbe.provider !== null && first.skillsProbe.provider.name === 'skill-manager', first.skillsProbe.provider === null ? 'null' : first.skillsProbe.provider.name)
    check('provider 暴露 list/get', typeof first.skillsProbe.provider.list === 'function' && typeof first.skillsProbe.provider.get === 'function')

    // ---------- 3. 首轮扫描 + 旧配置迁移 ----------
    const initial = await waitScanned(first.routes)
    checkEqual('首轮扫描完成', [initial.scanned, initial.scanning], [true, false])
    checkEqual('迁移 ~/.dsh/skills-hub.json 的 folder', initial.folder, legacyFolder)
    checkEqual('迁移 legacy selected', initial.selected, ['legacy-skill'])
    checkEqual('迁移后扫描无错误', initial.scanError, '')
    checkEqual('状态视图的字段集合', Object.keys(initial).sort(), ['files', 'folder', 'folderExists', 'otherSkills', 'scanError', 'scanTime', 'scanned', 'scanning', 'selected', 'skills'])
    checkEqual('otherSkills 过滤掉本 provider 自己', initial.otherSkills.map((s) => s.provider), ['filesystem'])

    const legacyCandidate = (await first.skillsProbe.provider.list({}))[0]
    check('只暴露已勾选技能', legacyCandidate !== undefined && legacyCandidate.name === 'legacy-skill', JSON.stringify(legacyCandidate === undefined ? null : legacyCandidate.name))
    checkEqual('候选技能契约字段', [legacyCandidate.provider, legacyCandidate.source, legacyCandidate.rank, legacyCandidate.invocation.modelInvocable, legacyCandidate.invocation.userInvocable], ['skill-manager', 'custom', 350, true, true])
    check('locator 指向真实文件', typeof legacyCandidate.locator === 'object' && legacyCandidate.locator !== null && legacyCandidate.locator.path.endsWith('legacy-skill.md'))

    const legacyDefinition = await first.skillsProbe.provider.get(legacyCandidate, {})
    check('get() 返回完整定义', legacyDefinition !== undefined && typeof legacyDefinition.content === 'string' && legacyDefinition.content.length > 0)
    checkEqual('定义 name 与候选一致', legacyDefinition.name, 'legacy-skill')
    checkEqual('定义 resourceBase 是技能目录', [legacyDefinition.resourceBase.kind, legacyDefinition.resourceBase.path], ['directory', legacyFolder])
    checkEqual('定义保留 whenToUse', legacyDefinition.whenToUse, '验证旧配置迁移')

    // ---------- 4. 扫描前端面解析 + 名称清洗 + 目录型技能 ----------
    const folderView = await callRoute(first.routes, 'POST', '/skill-manager/set-folder', { path: skillsFolder })
    checkEqual('set-folder 返回 200', folderView.status, 200)
    check('响应头是 JSON', String(folderView.headers['Content-Type']).indexOf('application/json') >= 0, JSON.stringify(folderView.headers))
    const folder = folderView.json
    checkEqual('set-folder 后 folderExists', [folder.folder, folder.folderExists], [skillsFolder, true])
    checkEqual('健康扫描后无错误', folder.scanError, '')
    const byName = {}
    for (const skill of folder.skills) byName[skill.name] = skill
    const good = byName['good-name']
    check('frontmatter 的 name 被清洗为 kebab', good !== undefined, Object.keys(byName).join(','))
    checkEqual('frontmatter description 去引号', good === undefined ? null : good.description, 'quoted description')
    checkEqual('frontmatter whenToUse 被读到', good === undefined ? null : good.whenToUse, 'when smoke test runs')
    check('中文文件名回退为哈希名', Object.keys(byName).some((n) => /^skill-[0-9a-z]+$/.test(n)), Object.keys(byName).join(','))
    check('目录型技能用 SKILL.md 的 frontmatter 名称', byName['bundled-skill'] !== undefined, Object.keys(byName).join(','))
    checkEqual('目录型技能登记 SKILL.md 的 rel', byName['bundled-skill'] === undefined ? null : byName['bundled-skill'].rel, 'sub/bundle/SKILL.md')
    check('目录内附属 .md 不被单独注册', folder.skills.every((s) => s.rel !== 'sub/bundle/extra.md'), folder.skills.map((s) => s.rel).join(','))
    checkEqual('空 .md 用回退描述', byName['empty'] === undefined ? null : byName['empty'].description, 'Skill loaded from empty.md')
    checkEqual('带 BOM 的 .md 仍能解析 frontmatter', byName['bom-skill'] === undefined ? null : byName['bom-skill'].description, '带 BOM 的 frontmatter')
    check('坏 frontmatter 的文件不抛错且仍可加载', byName['malformed'] !== undefined, Object.keys(byName).join(','))
    check('二进制内容 .md 不抛错且仍可加载', byName['binary'] !== undefined, Object.keys(byName).join(','))
    check('所有技能名符合 DSH 技能名语法', folder.skills.every((s) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(s.name)), folder.skills.map((s) => s.name).join(','))
    check('技能名长度不超过 64', folder.skills.every((s) => s.name.length <= 64))
    checkEqual('文件夹变化后旧勾选被裁剪', folder.selected, [])
    checkEqual('配置文件键保持 folder/selected/files', Object.keys(JSON.parse(await readFile(join(home, '.dsh', 'skill-manager.json'), 'utf8'))), ['folder', 'selected', 'files'])
    checkEqual('配置文件 folder 已持久化', JSON.parse(await readFile(join(home, '.dsh', 'skill-manager.json'), 'utf8')).folder, skillsFolder)
    checkEqual('旧版 skills-hub.json 未被改写', JSON.parse(await readFile(join(home, '.dsh', 'skills-hub.json'), 'utf8')).selected, ['legacy-skill'])

    // ---------- 5. 选择即启用 ----------
    const selectedView = await callRoute(first.routes, 'POST', '/skill-manager/set-selected', { names: ['good-name', 'not-exists', '', 42] })
    checkEqual('未知名称被裁剪', selectedView.json.selected, ['good-name'])
    const oneListed = await first.skillsProbe.provider.list({})
    checkEqual('provider 只暴露选中的技能', oneListed.map((s) => s.name), ['good-name'])
    const goodDefinition = await first.skillsProbe.provider.get(oneListed[0], {})
    checkEqual('get() 返回正文', goodDefinition.content, 'Good body content.')
    checkEqual('get() 的 resourceBase 是扫描根', goodDefinition.resourceBase.path, skillsFolder)
    // 递归扫描出的松散 .md 必须按自身所在目录解析相对资源（与 SKILL.md 目录型技能、config.files 单文件的 base 一致）
    const bothSelected = await callRoute(first.routes, 'POST', '/skill-manager/set-selected', { names: ['good-name', 'nested-skill'] })
    checkEqual('根目录与子目录的松散技能都被选中', bothSelected.json.selected, ['good-name', 'nested-skill'])
    const bothListed = await first.skillsProbe.provider.list({})
    const rootCandidate = bothListed.find((s) => s.name === 'good-name')
    const nestedCandidate = bothListed.find((s) => s.name === 'nested-skill')
    const rootDefinition = rootCandidate === undefined ? undefined : await first.skillsProbe.provider.get(rootCandidate, {})
    const nestedDefinition = nestedCandidate === undefined ? undefined : await first.skillsProbe.provider.get(nestedCandidate, {})
    checkEqual('根目录松散 .md 的 resourceBase 是扫描根（list & get）', [rootCandidate === undefined ? null : rootCandidate.resourceBase.path, rootDefinition === undefined ? null : rootDefinition.resourceBase.path], [skillsFolder, skillsFolder])
    checkEqual('子目录松散 .md 的 resourceBase 是自身目录（list & get）', [nestedCandidate === undefined ? null : nestedCandidate.resourceBase.path, nestedDefinition === undefined ? null : nestedDefinition.resourceBase.path], [join(skillsFolder, 'sub'), join(skillsFolder, 'sub')])
    const clearedView = await callRoute(first.routes, 'POST', '/skill-manager/set-selected', { names: [] })
    checkEqual('清空选择后 selected 为空', clearedView.json.selected, [])
    checkEqual('清空选择后 provider 不暴露技能', (await first.skillsProbe.provider.list({})).length, 0)

    // ---------- 6. list() 取消语义（不完整观测） ----------
    const aborted = new AbortController()
    aborted.abort()
    const abortedObservation = await first.skillsProbe.provider.list({ signal: aborted.signal })
    check('取消中的 list() 返回不完整观测', abortedObservation !== null && typeof abortedObservation === 'object' && Array.isArray(abortedObservation.candidates) && abortedObservation.complete === false, JSON.stringify(abortedObservation))
    const liveObservation = await first.skillsProbe.provider.list({ signal: new AbortController().signal })
    check('未取消的 list() 返回数组', Array.isArray(liveObservation), typeof liveObservation)

    // ---------- 7. set-selected 早于首轮扫描（旧实现会清空整份勾选） ----------
    const early = makeCtx()
    mod.apply(early.ctx)
    const earlyRequest = startRoute(early.routes, 'POST', '/skill-manager/set-selected')
    earlyRequest.feed({ names: ['good-name', 'ghost'] })
    const earlyView = await earlyRequest.done
    checkEqual('首轮扫描前的 set-selected 不清空已知勾选', earlyView.json.selected, ['good-name'])

    // ---------- 8. 路由错误路径 ----------
    const missing = await callRoute(first.routes, 'GET', '/skill-manager/unknown')
    checkEqual('未知路径返回 404', [missing.status, missing.json.error], [404, 'not found'])
    const brokenBody = await callRoute(first.routes, 'POST', '/skill-manager/set-folder', undefined, '{"path":')
    checkEqual('坏 JSON 体不崩溃且返回 200', [brokenBody.status, brokenBody.json.folder], [200, skillsFolder])

    // ---------- 9. 空文件夹 ----------
    const emptyView = await callRoute(first.routes, 'POST', '/skill-manager/set-folder', { path: emptyFolder })
    checkEqual('空文件夹扫描不抛错且无错误', [emptyView.json.scanned, emptyView.json.skills.length, emptyView.json.scanError], [true, 0, ''])

    // ---------- 10. 单个技能文件 ----------
    const filesView = await callRoute(first.routes, 'POST', '/skill-manager/set-files', { files: [looseFile, looseFile, '  '] })
    checkEqual('set-files 去重并忽略空值', filesView.json.files, [looseFile])
    const loose = filesView.json.skills.find((s) => s.name === 'loose-skill')
    check('单文件技能以 origin=file 登记', loose !== undefined && loose.origin === 'file', JSON.stringify(filesView.json.skills.map((s) => s.name)))
    const clearedFiles = await callRoute(first.routes, 'POST', '/skill-manager/set-files', { files: [] })
    checkEqual('移除单文件后不再登记', clearedFiles.json.skills.length, 0)

    // ---------- 11. 扫描期间的重复请求会补扫（不丢配置） ----------
    const before = first.scanCompleteCount()
    const requestA = startRoute(first.routes, 'POST', '/skill-manager/set-folder')
    requestA.feed({ path: skillsFolder })
    const requestB = startRoute(first.routes, 'POST', '/skill-manager/set-folder')
    requestB.feed({ path: bigFolder })
    const viewB = (await requestB.done).json
    await requestA.done
    const after = first.scanCompleteCount()
    check('两次并发 set-folder 至少各扫一次', after - before >= 2, '扫描次数 ' + (after - before))
    checkEqual('后到请求的文件夹生效', [viewB.folder, viewB.skills.length], [bigFolder, 60])

    // ---------- 12. YAML 块标量（> | >- >+ |- |+）与嵌套映射边界 ----------
    const fmFolder = join(tmpBase, 'frontmatter')
    await writeFiles(fmFolder, {
      'folded.md': '---\nname: Folded Block\ndescription: >-\n  first folded line\n  second folded line\n---\nFolded body.\n',
      'literal.md': '---\nname: Literal Block\ndescription: |\n  first literal line\n  second literal line\n---\nLiteral body.\n',
      'clip-folded.md': '---\nname: Clip Folded\ndescription: >\n  clip line one\n  clip line two\n---\nClip body.\n',
      'keep-literal.md': '---\nname: Keep Literal\ndescription: |+\n  keep line one\n  keep line two\n\n---\nKeep body.\n',
      'strip-literal.md': '---\nname: Strip Literal\ndescription: |-\n  strip line one\n  strip line two\n---\nStrip body.\n',
      'ends-at-fence.md': '---\nname: Ends At Fence\ndescription: >-\n  first of two\n  last line right before the fence\n---\nFence body.\n',
      'meta-boundary.md': '---\nname: Meta Boundary\ndescription: >-\n  description stays put\n  no mapping here\nmetadata:\n  author: Someone Else\n  tags: plain\n---\nMeta body.\n',
      'inline-quoted.md': '---\nname: Inline Quoted\ndescription: "quoted inline value"\n---\nQuoted body.\n',
      'inline-bool.md': '---\nname: Inline Bool\ndescription: 布尔值照旧按布尔解析\nwhenToUse: true\n---\nBool body.\n',
      'inline-int.md': '---\nname: 42\ndescription: 整数照旧按数字解析，name 退回文件名\n---\nInt body.\n',
      'block-name.md': '---\nname: >-\n  Block Scalar\n  Name Here\ndescription: name 写成块标量\n---\nName body.\n',
      'block-whentouse.md': '---\nname: Block When To Use\ndescription: whenToUse 写成块标量\nwhenToUse: |\n  first usage line\n  second usage line\n---\nUsage body.\n',
      'absent-value.md': '---\nname: Absent Value\ndescription:\n  value absent but indented\n  second absent line\n---\nAbsent body.\n',
      'crlf.md': '---\r\nname: Crlf Block\r\ndescription: >-\r\n  crlf line one\r\n  crlf line two\r\n---\r\nCrlf body.\r\n',
      'realistic/SKILL.md': '---\nname: Realistic Skill\ndescription: >-\n  Use when the user wants to build a figure.\n  Second line here.\nmetadata:\n  author: Yuan1z skill\n  hermes:\n    tags: [research, literature]\n---\n# Body\n',
    })
    const fmView = await callRoute(first.routes, 'POST', '/skill-manager/set-folder', { path: fmFolder })
    checkEqual('块标量文件夹扫描无错误', [fmView.json.scanned, fmView.json.scanError], [true, ''])
    const fm = {}
    for (const skill of fmView.json.skills) fm[skill.name] = skill
    const fmDesc = (name) => (fm[name] === undefined ? null : fm[name].description)
    checkEqual('description: >- 两条续行折叠成一行且不带尾换行', fmDesc('folded-block'), 'first folded line second folded line')
    checkEqual('description: | 保留内部换行', fmDesc('literal-block'), 'first literal line\nsecond literal line')
    checkEqual('description: > 按 clip 折叠成一行', fmDesc('clip-folded'), 'clip line one clip line two')
    checkEqual('description: |+ 去掉末尾换行', fmDesc('keep-literal'), 'keep line one\nkeep line two')
    checkEqual('description: |- 去掉末尾换行', fmDesc('strip-literal'), 'strip line one\nstrip line two')
    checkEqual('紧贴结束分隔线的最后一行不丢', fmDesc('ends-at-fence'), 'first of two last line right before the fence')
    checkEqual('description 之后的 metadata 映射没有被吞进描述', fmDesc('meta-boundary'), 'description stays put no mapping here')
    check('metadata 的键没有混进 description', fmDesc('meta-boundary') !== null && fmDesc('meta-boundary').indexOf('author') < 0 && fmDesc('meta-boundary').indexOf('Someone') < 0, String(fmDesc('meta-boundary')))
    checkEqual('内联引号字符串照旧去引号', fmDesc('inline-quoted'), 'quoted inline value')
    checkEqual('内联布尔照旧按布尔解析', fm['inline-bool'] === undefined ? 'missing' : fm['inline-bool'].whenToUse, null)
    check('内联整数照旧按数字解析（name 退回文件名）', fm['inline-int'] !== undefined && fm['42'] === undefined, Object.keys(fm).join(','))
    checkEqual('name 写成块标量后仍走 kebab 清洗', Object.keys(fm).filter((name) => name.indexOf('block-scalar') === 0), ['block-scalar-name-here'])
    checkEqual('whenToUse 写成块标量', fm['block-when-to-use'] === undefined ? null : fm['block-when-to-use'].whenToUse, 'first usage line\nsecond usage line')
    checkEqual('值整个缺席时也吃掉缩进块', fmDesc('absent-value'), 'value absent but indented second absent line')
    checkEqual('CRLF 文件的块标量同样折叠', fmDesc('crlf-block'), 'crlf line one crlf line two')

    // 真实 SKILL.md 形状：description: >- 下面紧跟 metadata: 映射
    const realisticSelected = await callRoute(first.routes, 'POST', '/skill-manager/set-selected', { names: ['realistic-skill'] })
    checkEqual('真实 SKILL.md 形状：只勾选它', realisticSelected.json.selected, ['realistic-skill'])
    const realisticCandidate = (await first.skillsProbe.provider.list({}))[0]
    checkEqual('块标量不影响候选技能形状', realisticCandidate === undefined ? null : Object.keys(realisticCandidate).sort(), ['description', 'invocation', 'locator', 'name', 'path', 'provider', 'rank', 'resourceBase', 'source'])
    const realisticDefinition = realisticCandidate === undefined ? undefined : await first.skillsProbe.provider.get(realisticCandidate, {})
    checkEqual('真实 SKILL.md 的 description 折叠为一行', realisticDefinition === undefined ? null : realisticDefinition.description, 'Use when the user wants to build a figure. Second line here.')
    checkEqual('description 之后的 metadata 映射独立解析', realisticDefinition === undefined ? null : realisticDefinition.metadata, { author: 'Yuan1z skill', hermes: { tags: '[research, literature]' } })
    check('description 里没有 metadata 的键', realisticDefinition !== undefined && String(realisticDefinition.description).indexOf('author') < 0 && String(realisticDefinition.description).indexOf('tags') < 0, realisticDefinition === undefined ? 'undefined' : String(realisticDefinition.description))

    // ---------- 13. client.js 只做语法校验（不执行） ----------
    const clientCopy = join(tmpBase, 'client-copy.mjs')
    await copyFile(libClient, clientCopy)
    const clientCheck = runNodeCheck(clientCopy)
    console.log('       client.js 校验命令: ' + process.execPath + ' --check ' + clientCopy)
    check('client.js 通过 node --check（ESM 语法有效）', clientCheck.status === 0, 'status ' + String(clientCheck.status) + ' ' + String(clientCheck.stderr).trim().slice(0, 400))
    check('client.js 没有被执行（未定义 window 全局）', typeof globalThis.__ModuleLoader__ === 'undefined')
    const brokenCopy = join(tmpBase, 'client-broken.mjs')
    await writeFile(brokenCopy, 'const = 1\n', 'utf8')
    const brokenCheck = runNodeCheck(brokenCopy)
    check('node --check 能识别坏语法（校验本身非空转）', brokenCheck.status !== null && brokenCheck.status !== 0, 'status ' + String(brokenCheck.status))
    const clientSource = await readFile(libClient, 'utf8')
    check('client.js 保留 __ModuleLoader__ 客户端插件契约', clientSource.indexOf('window.__ModuleLoader__.load({') === 0)
    check('client.js 导出 apply/inject', clientSource.indexOf('exports.apply = apply') > 0 && clientSource.indexOf('exports.inject = inject') > 0)
    const indexSource = await readFile(libIndex, 'utf8')
    check('index.js 保留 export const inject = [\'skills\', \'webServer\']', indexSource.indexOf("export const inject = ['skills', 'webServer']") > 0)
    check('index.js 保留 4 条 /skill-manager/* 路由', ['set-folder', 'set-selected', 'set-files', 'reload'].every((p) => indexSource.indexOf("'/skill-manager/" + p + "'") > 0))
  } finally {
    await rm(tmpBase, { recursive: true, force: true })
  }
}

let crash = null
try {
  await main()
} catch (error) {
  crash = error
}
if (crash !== null) {
  failed += 1
  console.error('FAIL  冒烟测试异常中断: ' + (crash === null ? '' : String(crash && crash.stack ? crash.stack : crash)))
}
console.log('')
console.log('检查结果: PASS ' + passed + ' / FAIL ' + failed)
if (failed > 0) process.exitCode = 1
