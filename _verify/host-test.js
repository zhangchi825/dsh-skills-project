// skills-hub Host 逻辑模拟验证（使用真实 workspace/skills 文件夹 + mock fs/skills/harness）
const fs = require('node:fs')
const path = require('node:path')

const workspaceRoot = path.resolve(__dirname, '..')
const skillsFolder = path.join(workspaceRoot, 'skills')

function makeTarget(p) {
  return { displayPath: p }
}

const fsService = {
  async resolve(p) {
    if (typeof p !== 'string') throw new Error('bad path')
    return makeTarget(path.resolve(p))
  },
  async stat(target, signal) {
    try {
      const s = fs.statSync(target.displayPath)
      return { type: s.isDirectory() ? 'directory' : s.isFile() ? 'file' : 'other' }
    } catch (error) {
      return undefined
    }
  },
  async listDir(target, signal) {
    const names = fs.readdirSync(target.displayPath)
    const out = []
    for (const name of names) {
      const full = path.join(target.displayPath, name)
      let type = 'other'
      try {
        const s = fs.statSync(full)
        type = s.isDirectory() ? 'directory' : s.isFile() ? 'file' : 'other'
      } catch (_) {}
      out.push({ name, type, target: makeTarget(full) })
    }
    return out
  },
  async readText(target, signal) {
    return fs.readFileSync(target.displayPath, 'utf8')
  },
}

let invalidateCount = 0
let providerRef = null
const skillsMock = {
  registerProvider(factory) {
    providerRef = factory({
      signal: { addEventListener() {} },
      invalidate() { invalidateCount++ },
    })
    return () => {}
  },
  async list(options) {
    // 模拟“其他提供者”返回两条只读技能，验证 otherSkills 收集
    return [
      { name: 'shipped-a', description: 'shipped skill a', provider: 'filesystem', source: 'bundled' },
      { name: 'shipped-b', description: 'shipped skill b', provider: 'filesystem', source: 'bundled' },
    ]
  },
}

const handlers = {}
const harnessMock = {
  handle(method, handler) {
    handlers[method] = handler
    return () => {}
  },
}

const ctx = {
  get(name) {
    if (name === 'skills') return skillsMock
    if (name === 'fs') return fsService
    if (name === 'sandboxPolicy') return { workspaceRoot }
    return undefined
  },
  effect(cb, label) {
    cb()
    return () => {}
  },
  on() {
    return () => {}
  },
}

function assert(condition, label) {
  if (!condition) {
    console.error('FAIL:', label)
    process.exitCode = 1
  } else {
    console.log('PASS:', label)
  }
}

async function main() {
  // 1) 语法编译检查（host + client 代码体）
  const hostBody = fs.readFileSync(path.join(__dirname, 'host-body.js'), 'utf8')
  const clientBody = fs.readFileSync(path.join(__dirname, 'client-body.js'), 'utf8')
  try {
    new Function(hostBody)
    console.log('PASS: host body compiles')
  } catch (error) {
    console.error('FAIL: host body compile:', error.message)
    process.exitCode = 1
  }
  try {
    new Function(clientBody)
    console.log('PASS: client body compiles')
  } catch (error) {
    console.error('FAIL: client body compile:', error.message)
    process.exitCode = 1
  }

  const plugin = new Function('harness', hostBody)(harnessMock)
  plugin.apply(ctx)

  // 等待首次扫描（异步）
  for (let i = 0; i < 100; i++) {
    const view = await handlers['state']()
    if (!view.scanning) break
    await new Promise((r) => setTimeout(r, 20))
  }
  const view = await handlers['state']()
  console.log('STATE scanError:', JSON.stringify(view.scanError))
  console.log('STATE skills:', JSON.stringify(view.skills.map((s) => ({ name: s.name, rel: s.rel }))))
  console.log('STATE otherSkills:', JSON.stringify(view.otherSkills))

  assert(view.scanned === true, 'scan completed')
  assert(view.scanError === '', 'no scan errors, got: ' + view.scanError)

  // 2) 无命名规则验证：中文文件名、无 frontmatter 也能加载
  const chinese = view.skills.find((s) => s.rel.includes('中文'))
  assert(chinese !== undefined, 'Chinese filename with no frontmatter loaded, name=' + (chinese && chinese.name))
  if (chinese !== undefined) {
    assert(/^skill-[0-9a-z]+$/.test(chinese.name), 'hash fallback name is kebab-case: ' + chinese.name)
  }
  const guide = view.skills.find((s) => s.name === 'cordis-skills-manager-plugin')
  assert(guide !== undefined, 'distilled skill loaded via frontmatter name')

  // 3) 未勾选时 provider 不暴露任何技能（不是默认全启用）
  const listNone = await providerRef.list({})
  assert(listNone.length === 0, 'provider lists nothing when nothing selected')

  // 4) 只勾选一个 -> 只暴露那一个（选择即启用，精确匹配）
  const names = view.skills.map((s) => s.name)
  await handlers['setSelected']({ names: [names[0]] })
  const listOne = await providerRef.list({})
  assert(listOne.length === 1 && listOne[0].name === names[0], 'only the selected skill is exposed')
  assert(listOne[0].invocation.modelInvocable === true && listOne[0].invocation.userInvocable === true, 'invocation policy permits both')

  // 5) get() 返回完整定义（content 非空、resourceBase 正确）
  const definition = await providerRef.get(listOne[0], {})
  assert(definition !== undefined && typeof definition.content === 'string' && definition.content.length > 0, 'get() returns full definition')
  const norm = (p) => String(p).replace(/\\/g, '/')
  assert(definition.resourceBase.kind === 'directory' && norm(definition.resourceBase.path) === norm(skillsFolder), 'resourceBase directory = skills folder (separators normalized)')

  // 6) 勾选未知名称会被裁剪
  const afterBad = await handlers['setSelected']({ names: [names[0], 'not-exists', ''] })
  assert(afterBad.selected.length === 1, 'unknown names pruned')

  // 7) 全选后全部暴露
  await handlers['setSelected']({ names })
  const listAll = await providerRef.list({})
  assert(listAll.length === names.length, 'select all exposes all')

  // 8) 清空选择 -> 全部停用（精确匹配，不是全启用也不是全禁用）
  await handlers['setSelected']({ names: [] })
  const listEmpty = await providerRef.list({})
  assert(listEmpty.length === 0, 'clearing selection disables all managed skills')

  // 9) setFolder 到不存在目录 -> 状态报错不崩溃
  const badFolder = await handlers['setFolder']({ path: path.join(workspaceRoot, 'no-such-folder') })
  assert(badFolder.scanError !== '' && badFolder.scanError.includes('folder not found'), 'missing folder reported, not crashed')

  // 10) setFolder 到真实文件夹（含子目录 md）-> 重新扫描成功
  const goodFolder = await handlers['setFolder']({ path: skillsFolder })
  assert(goodFolder.scanned === true && goodFolder.scanError === '', 'rescan real folder ok')
  assert(goodFolder.skills.length >= 2, 'rescanned skills found: ' + goodFolder.skills.length)

  // 11) invalidate 被调用（选择变更 + 扫描完成都会触发）
  assert(invalidateCount > 0, 'provider invalidate called on changes: ' + invalidateCount)

  console.log('--- verification done ---')
}

main().catch((error) => {
  console.error('RUNNER ERROR:', error)
  process.exit(1)
})
