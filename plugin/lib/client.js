window.__ModuleLoader__.load({
  id: '@zhangchi835/skill-manager',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    const react = require('react')

    const CSS = [
      '.skh-trigger-wrap{display:inline-flex;align-items:center}',
      '.skh-trigger{display:inline-flex;align-items:center;gap:4px;height:26px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:1;cursor:pointer}',
      '.skh-trigger:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.skh-trigger-on{border-color:var(--dsw-alias-accent, #5b8cff);color:var(--dsw-alias-label-primary)}',
      '.skh-trigger-icon{font-size:13px;line-height:1}',
      '.skh-trigger-text{font-weight:500}',
      '.skh-trigger-count{min-width:15px;height:15px;padding:0 4px;border-radius:8px;background:var(--dsw-alias-accent, #5b8cff);color:#fff;font-size:10px;display:inline-flex;align-items:center;justify-content:center;box-sizing:border-box}',
      '.skh-pop-backdrop{position:fixed;inset:0;z-index:90;background:transparent}',
      '.skh-pop-card{position:absolute;bottom:calc(100% + 6px);left:0;z-index:100;min-width:280px;max-width:min(380px,100%);max-height:min(360px,65vh);background:var(--dsw-specific-menu, var(--dsw-alias-bg-base));border:1px solid var(--dsw-alias-border-inverted, var(--dsw-alias-border-l1));border-radius:12px;box-shadow:var(--dsw-shadow-lv3, 0 12px 32px rgba(0,0,0,.2));display:flex;flex-direction:column;overflow:hidden;padding:8px;box-sizing:border-box;color:var(--dsw-alias-label-primary);text-align:left}',
      '.skh-pop-title{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary);padding:2px 6px 6px}',
      '.skh-pop-list{overflow-y:auto;min-height:0;display:flex;flex-direction:column;gap:2px}',
      '.skh-pop-row{display:flex;align-items:flex-start;gap:8px;padding:6px 8px;border-radius:8px;cursor:pointer}',
      '.skh-pop-row:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.skh-pop-check{margin:3px 0 0;flex:none;accent-color:var(--dsw-alias-accent, #5b8cff)}',
      '.skh-pop-meta{min-width:0;flex:1}',
      '.skh-pop-name{font-size:13px;font-weight:600;word-break:break-all}',
      '.skh-pop-desc{font-size:12px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}',
      '.skh-pop-empty{font-size:12px;color:var(--dsw-alias-label-tertiary);padding:8px}',
      '.skh-pop-foot{display:flex;align-items:center;gap:8px;border-top:1px solid var(--dsw-alias-border-l2, transparent);margin-top:6px;padding:8px 6px 2px}',
      '.skh-pop-folder{flex:1;min-width:0;font-size:11px;color:var(--dsw-alias-label-caption, var(--dsw-alias-label-tertiary));overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.skh-pop-done{border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-primary);border-radius:6px;padding:3px 10px;font-size:12px;cursor:pointer}',
      '.skh-pop-done:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.skh-admin{display:flex;flex-direction:column;gap:12px;color:var(--dsw-alias-label-primary);font-size:13px}',
      '.skh-title{font-size:14px;font-weight:600}',
      '.skh-sub{font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}',
      '.skh-field{display:flex;gap:8px}',
      '.skh-input{flex:1;min-width:0;border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-primary);border-radius:8px;padding:6px 8px;font-size:12px;outline:none}',
      '.skh-btn{border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-label-primary);border-radius:8px;padding:5px 10px;font-size:12px;cursor:pointer;white-space:nowrap}',
      '.skh-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '.skh-status{font-size:12px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}',
      '.skh-status-err{color:var(--dsw-alias-state-error-primary)}',
      '.skh-row{display:flex;flex-direction:column;gap:2px;border:1px solid var(--dsw-alias-border-l2, var(--dsw-alias-border-l1));border-radius:8px;padding:8px}',
      '.skh-row-top{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap}',
      '.skh-row-name{font-weight:600;font-size:13px;word-break:break-all}',
      '.skh-badge{flex:none;font-size:11px;border-radius:6px;padding:1px 6px;border:1px solid var(--dsw-alias-border-l1);color:var(--dsw-alias-label-secondary)}',
      '.skh-badge-on{border-color:var(--dsw-alias-accent, #5b8cff);color:var(--dsw-alias-accent, #5b8cff)}',
      '.skh-row-desc{font-size:12px;color:var(--dsw-alias-label-tertiary);overflow-wrap:anywhere}',
      '.skh-row-rel{font-size:11px;color:var(--dsw-alias-label-caption, var(--dsw-alias-label-tertiary));overflow-wrap:anywhere}',
      '.skh-note{font-size:12px;color:var(--dsw-alias-label-tertiary);border:1px dashed var(--dsw-alias-border-l1);border-radius:8px;padding:8px}',
      '.skh-file-row{display:flex;align-items:center;gap:8px}',
      '.skh-file-path{flex:1;min-width:0;font-size:12px;color:var(--dsw-alias-label-tertiary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.skh-file-x{flex:none;border:1px solid var(--dsw-alias-border-l1);background:transparent;color:var(--dsw-alias-state-error-primary);border-radius:6px;padding:1px 8px;font-size:11px;cursor:pointer;white-space:nowrap}',
      '.skh-file-x:hover{background:var(--dsw-alias-interactive-bg-hover)}',
    ].join('\n')
    ;(function installCss() {
      if (typeof document === 'undefined') return
      const tagId = 'skill-manager/SkillsHub.css'
      if (document.querySelector('style[data-plugin-css="' + tagId + '"]') === null) {
        const tag = document.createElement('style')
        tag.dataset.plugin = '@zhangchi835/skill-manager'
        tag.dataset.pluginCss = tagId
        tag.textContent = CSS
        document.head.appendChild(tag)
      }
    })()

    // ---------- HTTP API（永久版经 webServer 路由，替代动态版 host.call） ----------
    function api(path, body) {
      return fetch('/skill-manager' + path, {
        method: body === undefined ? 'GET' : 'POST',
        headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      }).then((response) => {
        if (!response.ok) throw new Error('HTTP ' + response.status)
        return response.json()
      })
    }

    // ---------- 跨插槽共享 store ----------
    const store = {
      view: null,
      loadError: null,
      open: false,
      listeners: [],
      notify() { for (let i = 0; i < this.listeners.length; i++) { try { this.listeners[i]() } catch (_) {} } },
      set(patch) { for (const key in patch) this[key] = patch[key]; this.notify() },
      subscribe(listener) { this.listeners.push(listener); return () => { this.listeners = this.listeners.filter((l) => l !== listener) } },
    }
    function refresh() {
      api('/state').then((view) => { store.set({ view, loadError: null }) }, (error) => { store.set({ loadError: String(error) }) })
    }
    function applySelection(names) {
      api('/set-selected', { names }).then(refresh, refresh)
    }
    function useStore() {
      const [tick, setTick] = react.useState(0)
      react.useEffect(() => store.subscribe(() => setTick((t) => t + 1)), [])
    }

    // ---------- 1. 输入框工具行「技能」按钮（模式选择器之后） ----------
    function SkillsTrigger() {
      useStore()
      const view = store.view
      const count = view === null ? 0 : view.selected.length
      const on = count > 0
      return react.createElement('div', { className: 'skh-trigger-wrap' },
        react.createElement('button', {
          type: 'button',
          className: 'skh-trigger' + (on ? ' skh-trigger-on' : ''),
          title: on ? '已启用技能: ' + view.selected.join(', ') : '选择会话技能（勾选即启用）',
          onClick: () => store.set({ open: !store.open }),
        },
          react.createElement('span', { className: 'skh-trigger-icon', 'aria-hidden': 'true' }, '\uD83E\uDDE9'),
          react.createElement('span', { className: 'skh-trigger-text' }, '技能'),
          on ? react.createElement('span', { className: 'skh-trigger-count' }, String(count)) : null))
    }

    // ---------- 2. 会话技能勾选浮层 ----------
    function SkillsPopup() {
      useStore()
      if (!store.open) return null
      const view = store.view
      const skills = view === null ? [] : view.skills
      const selectedNames = view === null ? [] : view.selected
      const selectedSet = {}
      for (let i = 0; i < selectedNames.length; i++) selectedSet[selectedNames[i]] = true
      const toggle = (name) => {
        const next = []
        for (let i = 0; i < selectedNames.length; i++) if (selectedNames[i] !== name) next.push(selectedNames[i])
        if (selectedSet[name] !== true) next.push(name)
        applySelection(next)
      }
      const emptyText = view === null || view.folder === ''
        ? '尚未配置技能文件夹：请到 设置 → 技能管理 中设置'
        : (view.scanError !== '' ? view.scanError : '技能文件夹中没有 .md 文件')
      return react.createElement('div', null,
        react.createElement('div', { className: 'skh-pop-backdrop', onClick: () => store.set({ open: false }) }),
        react.createElement('div', { className: 'skh-pop-card', role: 'dialog', 'aria-label': '会话技能选择' },
          react.createElement('div', { className: 'skh-pop-title' }, '会话技能（勾选即启用，未勾选不启用）'),
          skills.length === 0 ? react.createElement('div', { className: 'skh-pop-empty' }, emptyText) : null,
          react.createElement('div', { className: 'skh-pop-list' },
            skills.map((s) => react.createElement('label', { key: s.name, className: 'skh-pop-row' },
              react.createElement('input', { type: 'checkbox', className: 'skh-pop-check', checked: selectedSet[s.name] === true, onChange: () => toggle(s.name) }),
              react.createElement('div', { className: 'skh-pop-meta' },
                react.createElement('div', { className: 'skh-pop-name' }, s.name),
                react.createElement('div', { className: 'skh-pop-desc' }, s.description === null || s.description === '' ? s.rel : s.description))))),
          react.createElement('div', { className: 'skh-pop-foot' },
            react.createElement('span', { className: 'skh-pop-folder', title: view === null ? '' : view.folder }, view === null ? '' : view.folder),
            react.createElement('button', { type: 'button', className: 'skh-pop-done', onClick: () => store.set({ open: false }) }, '完成'))))
    }

    // ---------- 3. 设置页「技能管理」（无启用/停用开关） ----------
    function SkillsAdmin() {
      useStore()
      const view = store.view
      const [folderDraft, setFolderDraft] = react.useState(null)
      const [draftTouched, setDraftTouched] = react.useState(false)
      if (folderDraft === null && view !== null && !draftTouched) setFolderDraft(view.folder)
      const [fileDraft, setFileDraft] = react.useState('')
      const skills = view === null ? [] : view.skills
      const others = view === null ? [] : view.otherSkills
      const files = view === null ? [] : view.files
      const selectedSet = {}
      if (view !== null) for (let i = 0; i < view.selected.length; i++) selectedSet[view.selected[i]] = true
      let statusText = ''
      let statusErr = false
      if (store.loadError !== null) { statusText = '状态读取失败: ' + store.loadError; statusErr = true }
      else if (view === null) statusText = '正在读取状态…'
      else if (view.scanning) statusText = '正在扫描…'
      else if (!view.scanned) statusText = '尚未扫描'
      else if (view.scanError !== '') { statusText = view.scanError; statusErr = true }
      else statusText = '已加载 ' + skills.length + ' 个技能' + (view.scanTime === null || view.scanTime === '' ? '' : ' · ' + view.scanTime)
      const applyFolder = () => {
        api('/set-folder', { path: folderDraft === null ? '' : folderDraft }).then(refresh, refresh)
      }
      const reload = () => { api('/reload').then(refresh, refresh) }
      const setFiles = (next) => { api('/set-files', { files: next }).then(refresh, refresh) }
      const addFile = () => {
        const path = fileDraft.trim()
        if (path === '') return
        if (files.indexOf(path) >= 0) { setFileDraft(''); return }
        setFiles(files.concat([path]))
        setFileDraft('')
      }
      const removeFile = (path) => {
        const next = []
        for (let i = 0; i < files.length; i++) if (files[i] !== path) next.push(files[i])
        setFiles(next)
      }
      return react.createElement('div', { className: 'skh-admin' },
        react.createElement('div', { className: 'skh-title' }, '技能管理'),
        react.createElement('div', { className: 'skh-sub' }, '技能文件夹'),
        react.createElement('div', { className: 'skh-field' },
          react.createElement('input', {
            className: 'skh-input',
            value: folderDraft === null ? '' : folderDraft,
            placeholder: '技能文件夹绝对路径（递归扫描所有 .md）',
            onChange: (event) => { setDraftTouched(true); setFolderDraft(event.target.value) },
          }),
          react.createElement('button', { type: 'button', className: 'skh-btn', onClick: applyFolder }, '保存并加载'),
          react.createElement('button', { type: 'button', className: 'skh-btn', onClick: reload }, '重新扫描')),
        react.createElement('div', { className: 'skh-sub' }, '单个技能文件（可选，逐个指定加载）'),
        files.map((f) => react.createElement('div', { key: f, className: 'skh-file-row' },
          react.createElement('span', { className: 'skh-file-path', title: f }, f),
          react.createElement('button', { type: 'button', className: 'skh-file-x', onClick: () => removeFile(f) }, '移除'))),
        react.createElement('div', { className: 'skh-field' },
          react.createElement('input', {
            className: 'skh-input',
            value: fileDraft,
            placeholder: '单个 .md 技能文件的绝对路径（可放在任意位置）',
            onChange: (event) => setFileDraft(event.target.value),
          }),
          react.createElement('button', { type: 'button', className: 'skh-btn', onClick: addFile }, '添加并加载')),
        react.createElement('div', { className: statusErr ? 'skh-status skh-status-err' : 'skh-status' }, statusText),
        react.createElement('div', { className: 'skh-sub' }, '已加载技能（' + skills.length + '）'),
        skills.map((s) => react.createElement('div', { key: s.name, className: 'skh-row' },
          react.createElement('div', { className: 'skh-row-top' },
            react.createElement('span', { className: 'skh-row-name' }, s.name),
            s.origin === 'file' ? react.createElement('span', { className: 'skh-badge' }, '文件') : null,
            react.createElement('span', { className: selectedSet[s.name] === true ? 'skh-badge skh-badge-on' : 'skh-badge' }, selectedSet[s.name] === true ? '已选择' : '未选择')),
          react.createElement('div', { className: 'skh-row-desc' }, s.description === null || s.description === '' ? '(无描述)' : s.description),
          react.createElement('div', { className: 'skh-row-rel' }, s.rel))),
        react.createElement('div', { className: 'skh-sub' }, '会话中可见的其他技能（' + others.length + '）'),
        others.map((s) => react.createElement('div', { key: s.provider + '/' + s.name, className: 'skh-row' },
          react.createElement('div', { className: 'skh-row-top' },
            react.createElement('span', { className: 'skh-row-name' }, s.name),
            react.createElement('span', { className: 'skh-badge' }, s.provider)),
          react.createElement('div', { className: 'skh-row-desc' }, s.description === null || s.description === '' ? '(无描述)' : s.description))),
        react.createElement('div', { className: 'skh-note' }, '启用/停用请在输入框工具行「模式」选择器旁的「技能」选择器中勾选；本页仅管理与查看，不提供启用/停用开关。'))
    }

    const inject = ['slots']

    function apply(ctx) {
      const slots = ctx.slots
      slots.inject('conversation.input.left', () => slots.register({ name: 'conversation.input.left', id: 'skills-hub-trigger', order: 0 }, SkillsTrigger))
      slots.inject('conversation.input.overlay', () => slots.register({ name: 'conversation.input.overlay', id: 'skills-hub-popup', order: 2 }, SkillsPopup))
      slots.inject('settings.section', () => slots.register({ name: 'settings.section', id: 'skills-hub', order: 25, label: '技能管理' }, SkillsAdmin))
      refresh()
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
