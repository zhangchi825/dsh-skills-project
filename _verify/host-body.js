return {
  apply(ctx) {
    const skills = ctx.get('skills')
    if (skills === undefined) return
    const fsService = ctx.get('fs')
    const sandboxPolicy = ctx.get('sandboxPolicy')

    let workspaceRoot = ''
    if (sandboxPolicy !== undefined && typeof sandboxPolicy.workspaceRoot === 'string') workspaceRoot = sandboxPolicy.workspaceRoot

    const state = {
      folder: workspaceRoot === '' ? '' : workspaceRoot.replace(/[\\/]+$/, '') + '/skills',
      folderExists: false,
      scanned: false,
      scanning: false,
      scanTime: null,
      scanError: '',
      skills: [],
      selected: [],
      otherSkills: [],
    }
    let generation = 0
    let scanPromise = null
    let invalidate = function () {}

    function msg(error) {
      return error !== null && typeof error === 'object' && typeof error.message === 'string' ? error.message : String(error)
    }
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

    function parseFrontmatterFields(raw) {
      const data = Object.create(null)
      const lines = raw.split('\n')
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i].replace(/\r$/, '')
        const match = /^([A-Za-z0-9_-]+)\s*:\s*(.*)$/.exec(line)
        if (match === null) continue
        const key = match[1]
        let value = match[2].trim()
        const first = value.charAt(0)
        const last = value.charAt(value.length - 1)
        if ((first === '"' && last === '"' && value.length >= 2) || (first === "'" && last === "'" && value.length >= 2)) value = value.slice(1, -1)
        else if (value === 'true' || value === 'false') value = value === 'true'
        else if (/^-?\d+$/.test(value)) value = Number(value)
        data[key] = value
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

    function parseSkill(text, rel) {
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
      if (name === null) name = stem
      let finalName = kebab(name)
      if (finalName === '') finalName = 'skill-' + hashText(rel)
      if (finalName.length > 64) finalName = finalName.slice(0, 64).replace(/-+$/, '')
      const body = fm === null ? text : fm.body
      if (description === null) {
        description = firstLine(body)
        if (description === '') description = 'Skill loaded from ' + rel
      }
      return { name: finalName, description: description, whenToUse: whenToUse, metadata: metadata, content: String(body).trim() }
    }

    async function walk(dirTarget, rel, found, errors, depth, budget) {
      if (depth > 24 || budget.count >= 4000) return
      let entries
      try { entries = await fsService.listDir(dirTarget, undefined) } catch (error) { errors.push('listDir failed ' + rel + ': ' + msg(error)); return }
      for (let i = 0; i < entries.length && budget.count < 4000; i++) {
        const entry = entries[i]
        budget.count++
        const childRel = rel === '' ? entry.name : rel + '/' + entry.name
        if (entry.type === 'directory') {
          if (entry.target === undefined || entry.target === null) continue
          await walk(entry.target, childRel, found, errors, depth + 1, budget)
        } else if (entry.type === 'file' && /\.md$/i.test(entry.name)) {
          if (entry.target === undefined || entry.target === null) continue
          let text
          try { text = await fsService.readText(entry.target, undefined) } catch (error) { errors.push('read failed ' + childRel + ': ' + msg(error)); continue }
          const parsed = parseSkill(text, childRel)
          const displayPath = typeof entry.target.displayPath === 'string' ? entry.target.displayPath : state.folder + '/' + childRel
          found.push({ name: parsed.name, description: parsed.description, whenToUse: parsed.whenToUse, rel: childRel, path: displayPath, metadata: parsed.metadata })
        }
      }
    }

    async function collectOtherSkills() {
      try {
        const list = await skills.list({ cwd: workspaceRoot === '' ? undefined : workspaceRoot })
        const out = []
        for (let i = 0; i < list.length; i++) {
          const s = list[i]
          if (s === null || typeof s !== 'object' || s.provider === 'skills-hub') continue
          out.push({
            name: typeof s.name === 'string' ? s.name : '',
            description: typeof s.description === 'string' ? s.description : '',
            provider: typeof s.provider === 'string' ? s.provider : '',
            source: typeof s.source === 'string' ? s.source : '',
          })
        }
        return out
      } catch (error) {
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
        if (state.folder === '') {
          // 未配置文件夹：静默等待配置
        } else if (fsService === undefined) {
          errors.push('filesystem service unavailable')
        } else {
          let target
          try { target = await fsService.resolve(state.folder) } catch (error) { errors.push('resolve failed: ' + msg(error)) }
          if (target !== undefined) {
            let info
            try { info = await fsService.stat(target) } catch (error) { errors.push('stat failed: ' + msg(error)) }
            if (info === undefined) { state.folderExists = false; errors.push('folder not found: ' + state.folder) }
            else if (info.type !== 'directory') { state.folderExists = false; errors.push('not a directory: ' + state.folder) }
            else { state.folderExists = true; await walk(target, '', found, errors, 0, { count: 0 }) }
          }
        }
      } catch (error) { errors.push(msg(error)) }
      if (gen !== generation) return
      const seen = Object.create(null)
      const out = []
      for (let i = 0; i < found.length; i++) {
        const s = found[i]
        if (seen[s.name] === true) continue
        seen[s.name] = true
        out.push(s)
      }
      out.sort(function (a, b) { return a.name < b.name ? -1 : a.name > b.name ? 1 : 0 })
      const keep = []
      for (let i = 0; i < state.selected.length; i++) if (seen[state.selected[i]] === true) keep.push(state.selected[i])
      state.selected = keep
      state.skills = out
      state.scanError = errors.join('; ')
      state.scanned = true
      state.scanning = false
      state.scanTime = typeof Date === 'function' ? new Date().toISOString() : null
      state.otherSkills = await collectOtherSkills()
      try { invalidate() } catch (_) {}
      console.log('[skills-hub] scan complete: ' + out.length + ' skills, errors: ' + (errors.length === 0 ? 'none' : errors.join('; ')))
    }

    function scheduleScan() {
      if (scanPromise !== null) return scanPromise
      const promise = scanNow().catch(function (error) { console.error('[skills-hub] scan failed:', msg(error)) }).finally(function () { scanPromise = null })
      scanPromise = promise
      return promise
    }

    ctx.effect(function () {
      return skills.registerProvider(function (control) {
        invalidate = function () { try { control.invalidate() } catch (_) {} }
        return {
          name: 'skills-hub',
          async list(options) {
            const signal = options === undefined ? undefined : options.signal
            const selectedSet = Object.create(null)
            for (let i = 0; i < state.selected.length; i++) selectedSet[state.selected[i]] = true
            const out = []
            for (let i = 0; i < state.skills.length; i++) {
              if (signal !== undefined && signal.aborted) break
              const s = state.skills[i]
              if (selectedSet[s.name] !== true) continue
              const candidate = {
                name: s.name,
                description: s.description,
                invocation: { modelInvocable: true, userInvocable: true },
                source: 'custom',
                provider: 'skills-hub',
                rank: 350,
                locator: { path: s.path, rel: s.rel },
                resourceBase: { kind: 'directory', path: state.folder },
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
            if (typeof path !== 'string' || path === '' || fsService === undefined) return undefined
            if (signal !== undefined && signal.aborted) return undefined
            let target
            try { target = await fsService.resolve(path, { signal: signal }) } catch (_) { return undefined }
            if (signal !== undefined && signal.aborted) return undefined
            let text
            try { text = await fsService.readText(target, signal) } catch (_) { return undefined }
            if (signal !== undefined && signal.aborted) return undefined
            const rel = loc === null || loc === undefined ? '' : loc.rel
            const parsed = parseSkill(text, typeof rel === 'string' ? rel : '')
            const definition = {
              name: candidate.name,
              description: parsed.description,
              invocation: { modelInvocable: true, userInvocable: true },
              source: 'custom',
              provider: 'skills-hub',
              resourceBase: { kind: 'directory', path: state.folder },
              path: path,
              content: parsed.content,
            }
            if (parsed.whenToUse !== undefined) definition.whenToUse = parsed.whenToUse
            if (parsed.metadata !== undefined) definition.metadata = parsed.metadata
            return definition
          },
        }
      })
    }, 'skills-hub provider')

    function selectedSetOf() {
      const set = Object.create(null)
      for (let i = 0; i < state.selected.length; i++) set[state.selected[i]] = true
      return set
    }
    async function buildView() {
      const set = selectedSetOf()
      const skillRows = []
      for (let i = 0; i < state.skills.length; i++) {
        const s = state.skills[i]
        skillRows.push({
          name: s.name,
          description: s.description,
          whenToUse: s.whenToUse === undefined ? null : s.whenToUse,
          rel: s.rel,
          path: s.path,
          selected: set[s.name] === true,
        })
      }
      return {
        folder: state.folder,
        folderExists: state.folderExists,
        scanned: state.scanned,
        scanning: state.scanning,
        scanTime: state.scanTime,
        scanError: state.scanError,
        skills: skillRows,
        selected: state.selected.slice(),
        otherSkills: state.otherSkills.slice(),
      }
    }

    ctx.effect(function () { return harness.handle('state', function () { return buildView() }) }, 'skills-hub rpc state')
    ctx.effect(function () {
      return harness.handle('setFolder', function (args) {
        const path = args !== null && typeof args === 'object' && typeof args.path === 'string' ? args.path : ''
        const trimmed = path.trim()
        if (trimmed !== '') state.folder = trimmed
        return scheduleScan().then(buildView)
      })
    }, 'skills-hub rpc setFolder')
    ctx.effect(function () {
      return harness.handle('setSelected', function (args) {
        const names = args !== null && typeof args === 'object' && Array.isArray(args.names) ? args.names.filter(function (n) { return typeof n === 'string' }) : []
        const known = Object.create(null)
        for (let i = 0; i < state.skills.length; i++) known[state.skills[i].name] = true
        const next = []
        for (let i = 0; i < names.length; i++) if (known[names[i]] === true && next.indexOf(names[i]) < 0) next.push(names[i])
        state.selected = next
        try { invalidate() } catch (_) {}
        return buildView()
      })
    }, 'skills-hub rpc setSelected')
    ctx.effect(function () {
      return harness.handle('reload', function () { return scheduleScan().then(buildView) })
    }, 'skills-hub rpc reload')

    scheduleScan()
  },
}
