/**
 * dsh-sansan-humanize — 浏览器（client）半侧
 *
 * 三块东西，一套 locale：
 *   ① 设置页「出口检查」：思考总纲 + 改稿提示词，两块编辑器并排，各存各的；
 *   ② 插件中心 → 本组合包详情页（plugins.bundle.config，键 = 包名）；
 *   ③ 会话头右侧常驻小徽标：显示上一轮被退稿几次。
 *
 * 数据全走宿主那半（见 lib/index.js）：
 *   GET  /api/dsh-sansan-humanize/thoughtflow → 总纲正文 + 版本 + 字数/行数
 *   POST /api/dsh-sansan-humanize/thoughtflow → 存总纲（写前备份）
 *   GET  /api/dsh-sansan-humanize/prompt      → 当前生效的改稿提示词
 *   POST /api/dsh-sansan-humanize/prompt      → 存新的 / { reset: true } 恢复内置
 *   GET  /api/dsh-sansan-humanize/stats       → 上一轮退稿次数与命中规则
 *
 * 两处正文宿主都是每轮现读磁盘，保存完不用重启。
 */
window.__ModuleLoader__.load({
  id: 'dsh-sansan-humanize',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    'use strict'

    var React = require('react')
    var h = React.createElement

    var inject = ['slots', 'locale']
    var NS = 'sansan-humanize'
    var CONFIG_NS = 'dsh-sansan-humanize'
    var API_PROMPT = '/api/dsh-sansan-humanize/prompt'
    var API_THOUGHTFLOW = '/api/dsh-sansan-humanize/thoughtflow'
    var API_STATS = '/api/dsh-sansan-humanize/stats'
    var API_WORKSPACES = '/api/dsh-sansan-humanize/workspaces'
    var API_CONFIG = '/api/dsh-sansan-humanize/config'

    var zh = {
      nav: '出口检查',
      page_title: '三三出口检查',
      page_intro: '这里管两件事。上面是思考总纲，三三每轮开口前走的六步就排在人设卡前面；下面是改稿提示词，第一稿被拦下来重说时递给它看。两边各存各的，保存完下一轮说话就按新的走，不用重启。',

      thoughtflow_title: '思考总纲',
      thoughtflow_intro: '这段正文原样注进系统提示词，位置在人设卡之前。改它就是改流程，改完点保存，下一轮说话就用新的。',
      thoughtflow_hint: '这是原样注进系统提示词的正文，改字就是改规矩。',
      thoughtflow_empty: '总纲不能空着，这片是它唯一的内容。',

      prompt_title: '改稿提示词',
      prompt_intro: '三三的第一稿被拦下来重说时，这段话就跟在后面递给它看。想让它多带点人味、少犯哪些词，改这里就行。',
      prompt_hint: '这段话是原样接在系统提示后面的，改字就是改要求。',
      prompt_empty: '提示词不能空着，不然拦下来的稿子没话可听。',

      file_label: '文件',
      source_label: '来源',
      source_custom: '自定义',
      source_default: '内置默认',
      lines: '行',
      chars: '字',
      version: '版本',
      loading: '正在读…',
      load_failed: '读不到：{msg}',
      save: '保存',
      saving: '正在存…',
      saved: '存好了（{rev}）。下一轮就是这一份。',
      save_failed: '存不进：{msg}',
      reload: '重新载入',
      reload_confirm: '丢掉没保存的修改，回到磁盘上那份？',
      reset: '恢复默认',
      reset_confirm: '回到内置那份？你自己写的那份会挪去备份。',
      reset_done: '已经回到内置那份。',
      reset_failed: '恢复不了：{msg}',
      dirty: '有没保存的修改',
      clean: '和磁盘上一致',
      backup: '旧版已备份到 {path}',

      stats_title: '上一轮退稿',
      stats_none: '还没有退过稿，或者插件刚起来还没轮到你说话。',
      stats_line: '上一轮被退 {n} 次',
      stats_zero: '上一轮一次没退，第一稿就放出去了。',
      stats_at: '时间 {t}',
      stats_hits: '最后一次挑中的是 {list}',
      stats_outcome_clean: '结果改到干净放出去了。',
      stats_outcome_giveup: '结果改不动了，放的是比较干净的那一版。',
      stats_loading: '正在问宿主…',
      stats_failed: '问不到：{msg}',

      badge_nav: '退稿次数',
      badge_idle: '退稿 —',
      badge_zero: '退稿 0',
      badge_count: '退稿 {n}',
      badge_title: '上一轮被退 {n} 次 · {t}',

      workspace_title: '不审稿的工作区',
      workspace_intro: '勾掉的工作区里，三三的回复原样放出去，不查语气、不查标点，也不改稿。qq 聊天这种正文根本不会发进消息的会话，就适合放进来。',
      workspace_none: '还没有勾掉任何工作区，这里的会话都照常审稿。',
      workspace_pick: '选一个工作区加进来',
      workspace_empty: '还没有工作区，或者这个 dsh 里一个都没建。',
      workspace_sessions: '{n} 个会话',
      workspace_remove: '移出',
      workspace_saved: '存好了，下一轮就按这份名单走。',
      workspace_load_failed: '读不到：{msg}',
      workspace_save_failed: '存不进：{msg}',

      config_title: '改稿走的路线',
      config_intro: '插件自己发的那次改稿请求走哪条线、哪个模型、想多深。默认 DeepSeek 官方 api key + Flash + 低，不跟主会话的路由走；主会话挂在转售路由上时，改稿也不会跟着哑。',
      route_label: '路线',
      route_official: 'DeepSeek API Key',
      route_account: 'DeepSeek 账号',
      model_label: '模型',
      model_flash: 'V4.1 Flash（便宜快）',
      model_pro: 'V4 Pro（贵，更能啃）',
      effort_label: '思考强度',
      effort_off: '关掉思考',
      effort_low: '低（默认）',
      effort_high: '高',
      effort_max: '最高',
      config_load_failed: '读不到：{msg}',
      config_save_failed: '存不进：{msg}',
      config_saved: '存好了，下一轮就按这个走。',
    }

    var en = {
      nav: 'Output check',
      page_title: 'Output check',
      page_intro: 'Two things live here. The thought-flow body is injected ahead of the persona card on every turn; the rewrite prompt is handed to the model when a first draft is held back. Each saves on its own and applies on the next turn — no restart.',

      thoughtflow_title: 'Thought flow',
      thoughtflow_intro: 'Injected verbatim into the system prompt, ahead of the persona card.',
      thoughtflow_hint: 'This text goes into the system prompt as-is.',
      thoughtflow_empty: 'The body cannot be empty.',

      prompt_title: 'Rewrite prompt',
      prompt_intro: 'Appended when a first draft is held back for a rewrite.',
      prompt_hint: 'Appended verbatim to the system prompt.',
      prompt_empty: 'The prompt cannot be empty.',

      file_label: 'File',
      source_label: 'Source',
      source_custom: 'custom',
      source_default: 'built-in',
      lines: 'lines',
      chars: 'chars',
      version: 'rev',
      loading: 'Loading…',
      load_failed: 'Cannot load: {msg}',
      save: 'Save',
      saving: 'Saving…',
      saved: 'Saved ({rev}). Active from the next turn.',
      save_failed: 'Cannot save: {msg}',
      reload: 'Reload',
      reload_confirm: 'Discard unsaved edits and reload from disk?',
      reset: 'Restore default',
      reset_confirm: 'Go back to the built-in text? Your custom copy is moved to backups.',
      reset_done: 'Back to the built-in text.',
      reset_failed: 'Cannot restore: {msg}',
      dirty: 'Unsaved changes',
      clean: 'In sync with disk',
      backup: 'Previous version backed up to {path}',

      stats_title: 'Last turn',
      stats_none: 'Nothing has been held back yet.',
      stats_line: '{n} rewrite(s) last turn',
      stats_zero: 'Nothing held back last turn.',
      stats_at: 'at {t}',
      stats_hits: 'Last hit: {list}',
      stats_outcome_clean: 'Released after the rewrite.',
      stats_outcome_giveup: 'Gave up and released the cleanest draft.',
      stats_loading: 'Asking the host…',
      stats_failed: 'Cannot ask: {msg}',

      badge_nav: 'Rewrite count',
      badge_idle: 'rewrite —',
      badge_zero: 'rewrite 0',
      badge_count: 'rewrite {n}',
      badge_title: '{n} rewrite(s) last turn · {t}',

      workspace_title: 'Workspaces without review',
      workspace_intro: 'Replies from the workspaces checked here are released as-is: no tone check, no punctuation check, no rewrite. Sessions whose text never reaches the chat, like QQ, belong here.',
      workspace_none: 'No workspace is skipped yet; every session here is still checked.',
      workspace_pick: 'Add a workspace',
      workspace_empty: 'No workspaces yet, or none registered in this dsh.',
      workspace_sessions: '{n} session(s)',
      workspace_remove: 'Remove',
      workspace_saved: 'Saved. Effective from the next turn.',
      workspace_load_failed: 'Cannot load: {msg}',
      workspace_save_failed: 'Cannot save: {msg}',

      config_title: 'Rewrite route',
      config_intro: 'Which route, model, and thinking level the plugin uses for its own rewrite request. Defaults to the DeepSeek API key + Flash + low, independent of the main session route, so a reseller route without reasoning support cannot silence the rewrite.',
      route_label: 'Route',
      route_official: 'DeepSeek API key',
      route_account: 'DeepSeek account',
      model_label: 'Model',
      model_flash: 'V4.1 Flash (cheap, fast)',
      model_pro: 'V4 Pro (costlier, stronger)',
      effort_label: 'Thinking',
      effort_off: 'Off',
      effort_low: 'Low (default)',
      effort_high: 'High',
      effort_max: 'Max',
      config_load_failed: 'Cannot load: {msg}',
      config_save_failed: 'Cannot save: {msg}',
      config_saved: 'Saved. Effective from the next turn.',
    }

    var S = {
      wrap: { display: 'flex', flexDirection: 'column', gap: 14, padding: '4px 2px', maxWidth: 860 },
      card: {
        border: '1px solid var(--dsw-alias-border-l3)',
        borderRadius: 'var(--dsw-radius-lg)',
        background: 'var(--dsw-alias-bg-layer-1)',
        padding: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      },
      title: { margin: 0, fontSize: 14, fontWeight: 600, color: 'var(--dsw-alias-label-primary)' },
      sub: { margin: 0, fontSize: 12, lineHeight: 1.6, color: 'var(--dsw-alias-label-tertiary)' },
      meta: { margin: 0, fontSize: 11.5, color: 'var(--dsw-alias-label-tertiary)', wordBreak: 'break-all' },
      editor: {
        padding: '10px 12px',
        borderRadius: 'var(--dsw-radius-md)',
        border: '1px solid var(--dsw-alias-border-l3)',
        background: 'var(--dsw-alias-bg-layer-3)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 13,
        lineHeight: 1.7,
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
        width: '100%',
        boxSizing: 'border-box',
        minHeight: 360,
        resize: 'vertical',
      },
      row: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'space-between' },
      counters: { display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' },
      wraplines: { display: 'flex', flexDirection: 'column', gap: 10, width: '100%' },
      chip: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '2px 8px',
        borderRadius: 999,
        fontSize: 12,
        background: 'var(--dsw-alias-bg-layer-3)',
        color: 'var(--dsw-alias-label-secondary)',
      },
      btn: {
        padding: '6px 12px',
        borderRadius: 'var(--dsw-radius-md)',
        border: '1px solid var(--dsw-alias-border-l3)',
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 13,
        cursor: 'pointer',
      },
      btnPrimary: {
        padding: '6px 14px',
        borderRadius: 'var(--dsw-radius-md)',
        border: 'none',
        background: 'var(--dsw-alias-state-business-primary)',
        color: '#fff',
        fontSize: 13,
        cursor: 'pointer',
      },
      select: {
        padding: '6px 10px',
        borderRadius: 'var(--dsw-radius-md)',
        border: '1px solid var(--dsw-alias-border-l3)',
        background: 'var(--dsw-alias-bg-layer-3)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 13,
        maxWidth: 520,
      },
      chipBtn: {
        border: 'none',
        background: 'transparent',
        color: 'var(--dsw-alias-label-tertiary)',
        cursor: 'pointer',
        fontSize: 14,
        padding: 0,
        lineHeight: 1,
      },
      err: { margin: 0, fontSize: 12, color: 'var(--dsw-alias-state-error-primary)' },
      ok: { margin: 0, fontSize: 12, color: 'var(--dsw-alias-state-business-primary)' },
      badgeIdle: {
        display: 'inline-flex',
        alignItems: 'center',
        padding: '1px 8px',
        borderRadius: 999,
        fontSize: 11.5,
        lineHeight: '18px',
        background: 'var(--dsw-alias-bg-layer-3)',
        color: 'var(--dsw-alias-label-tertiary)',
        whiteSpace: 'nowrap',
        userSelect: 'none',
      },
      badgeZero: {
        display: 'inline-flex',
        alignItems: 'center',
        padding: '1px 8px',
        borderRadius: 999,
        fontSize: 11.5,
        lineHeight: '18px',
        background: 'var(--dsw-alias-bg-layer-3)',
        color: 'var(--dsw-alias-label-secondary)',
        whiteSpace: 'nowrap',
        userSelect: 'none',
      },
      badgeWarn: {
        display: 'inline-flex',
        alignItems: 'center',
        padding: '1px 8px',
        borderRadius: 999,
        fontSize: 11.5,
        lineHeight: '18px',
        background: 'rgba(224, 146, 43, 0.16)',
        color: '#b36b00',
        fontWeight: 600,
        whiteSpace: 'nowrap',
        userSelect: 'none',
      },
    }

    function fill(tpl, key, value) {
      return String(tpl).split('{' + key + '}').join(String(value))
    }

    function clock(at) {
      try {
        return new Date(at).toLocaleTimeString([], { hour12: false })
      } catch (e) {
        return String(at)
      }
    }

    function readJson(url) {
      return fetch(url, { headers: { accept: 'application/json' } }).then(function (res) {
        return res.json()
      })
    }

    /** 一块编辑器：自己加载、自己保存；canReset 时多一个恢复默认。 */
    function createEditor(t, cfg) {
      return function Editor() {
        var snapState = React.useState({ text: '', revision: '', file: '', lines: 0, bytes: 0, source: 'default' })
        var snap = snapState[0]
        var setSnap = snapState[1]

        var draftState = React.useState('')
        var draft = draftState[0]
        var setDraft = draftState[1]

        var busyState = React.useState(true)
        var busy = busyState[0]
        var setBusy = busyState[1]

        var noticeState = React.useState('')
        var notice = noticeState[0]
        var setNotice = noticeState[1]

        var errorState = React.useState('')
        var error = errorState[0]
        var setError = errorState[1]

        var readyState = React.useState(false)
        var ready = readyState[0]
        var setReady = readyState[1]

        var dirty = ready && draft !== snap.text
        var chars = draft.length
        var lines = draft === '' ? 0 : draft.split('\n').length

        function adopt(body) {
          setSnap({
            text: body.text || '',
            revision: body.revision || '',
            file: body.file || '',
            lines: body.lines || 0,
            bytes: body.bytes || 0,
            source: body.source || 'default',
          })
          setDraft(body.text || '')
          setReady(true)
        }

        function load() {
          setBusy(true)
          setError('')
          setNotice('')
          readJson(cfg.api)
            .then(function (body) {
              if (!body || body.ok !== true) throw new Error((body && body.error) || 'bad response')
              adopt(body)
            })
            .catch(function (err) {
              setError(fill(t('load_failed'), 'msg', (err && err.message) || String(err)))
            })
            .then(function () {
              setBusy(false)
            })
        }

        React.useEffect(function () {
          load()
        }, [])

        function post(payload, onOk) {
          setBusy(true)
          setError('')
          setNotice('')
          fetch(cfg.api, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify(payload),
          })
            .then(function (res) {
              return res.json()
            })
            .then(function (body) {
              if (!body || body.ok !== true) throw new Error((body && body.error) || 'bad response')
              adopt(body)
              onOk(body)
            })
            .catch(function (err) {
              setError(fill(t('save_failed'), 'msg', (err && err.message) || String(err)))
            })
            .then(function () {
              setBusy(false)
            })
        }

        function save() {
          post({ text: draft }, function (body) {
            var text = fill(t('saved'), 'rev', body.revision)
            if (body.backup) text = text + ' ' + fill(t('backup'), 'path', body.backup)
            setNotice(text)
          })
        }

        function resetDefault() {
          if (typeof window !== 'undefined' && !window.confirm(t('reset_confirm'))) return
          post({ reset: true }, function (body) {
            var text = t('reset_done')
            if (body.backup) text = text + ' ' + fill(t('backup'), 'path', body.backup)
            setNotice(text)
          })
        }

        function reload() {
          if (dirty && typeof window !== 'undefined' && !window.confirm(t('reload_confirm'))) return
          load()
        }

        var counters = [
          h('span', { key: 'lines', style: S.chip }, lines + ' ' + t('lines')),
          h('span', { key: 'chars', style: S.chip }, chars + ' ' + t('chars')),
          snap.revision ? h('span', { key: 'rev', style: S.chip }, t('version') + ' ' + snap.revision) : null,
        ]
        if (cfg.showSource) {
          counters.push(
            h(
              'span',
              { key: 'source', style: S.chip },
              t('source_label') + ' ' + (snap.source === 'custom' ? t('source_custom') : t('source_default')),
            ),
          )
        }
        if (ready) counters.push(h('span', { key: 'dirty', style: S.chip }, dirty ? t('dirty') : t('clean')))

        var buttons = [h('button', { key: 'reload', style: S.btn, onClick: reload, disabled: busy }, t('reload'))]
        if (cfg.canReset) buttons.push(h('button', { key: 'reset', style: S.btn, onClick: resetDefault, disabled: busy }, t('reset')))
        buttons.push(
          h(
            'button',
            {
              key: 'save',
              style: dirty && draft.trim() !== '' && !busy ? S.btnPrimary : S.btn,
              onClick: save,
              disabled: busy || !dirty || draft.trim() === '',
            },
            busy ? t('saving') : t('save'),
          ),
        )

        return h(
          'div',
          { style: S.card },
          h('h2', { style: S.title }, t(cfg.titleKey)),
          h('p', { style: S.sub }, t(cfg.introKey)),
          h('p', { style: S.meta }, t('file_label') + '：' + (snap.file || '…')),
          h('div', { style: S.row }, h('div', { style: S.counters }, counters)),
          h('textarea', {
            style: S.editor,
            spellCheck: false,
            value: draft,
            disabled: busy && !ready,
            onChange: function (event) {
              setDraft(event.target.value)
              setNotice('')
              setError('')
            },
          }),
          h('p', { style: S.meta }, t(cfg.hintKey)),
          h(
            'div',
            { style: S.row },
            error !== ''
              ? h('p', { style: S.err }, error)
              : notice !== ''
                ? h('p', { style: S.ok }, notice)
                : draft.trim() === ''
                  ? h('p', { style: S.err }, t(cfg.emptyKey))
                  : h('span', {}),
            h('div', { style: { display: 'flex', gap: 8, alignItems: 'center' } }, buttons),
          ),
        )
      }
    }

    /** 设置页里那块统计：跟会话头同一个数据源，展开说清上一轮怎么回事。 */
    function createStatsCard(t) {
      return function StatsCard() {
      var state = React.useState({ loading: true, data: null, error: '' })
      var view = state[0]
      var setView = state[1]

      React.useEffect(function () {
        var alive = true
        function tick() {
          readJson(API_STATS)
            .then(function (body) {
              if (!alive) return
              if (!body || body.ok !== true) throw new Error((body && body.error) || 'bad response')
              setView({ loading: false, data: body, error: '' })
            })
            .catch(function (err) {
              if (!alive) return
              setView({ loading: false, data: null, error: (err && err.message) || String(err) })
            })
        }
        tick()
        var timer = setInterval(tick, 4000)
        return function () {
          alive = false
          clearInterval(timer)
        }
      }, [])

      var children = [h('h2', { key: 'title', style: S.title }, t('stats_title'))]
      if (view.loading) {
        children.push(h('p', { key: 'loading', style: S.sub }, t('stats_loading')))
      } else if (view.error) {
        children.push(h('p', { key: 'error', style: S.err }, fill(t('stats_failed'), 'msg', view.error)))
      } else if (!view.data || !view.data.at) {
        children.push(h('p', { key: 'none', style: S.sub }, t('stats_none')))
      } else {
        var n = view.data.rewrites || 0
        var chips = [h('span', { key: 'at', style: S.chip }, fill(t('stats_at'), 't', clock(view.data.at)))]
        if (view.data.hits && view.data.hits.length) {
          chips.push(h('span', { key: 'hits', style: S.chip }, fill(t('stats_hits'), 'list', view.data.hits.join('、'))))
        }
        children.push(
          h('p', { key: 'line', style: S.sub }, n === 0 ? t('stats_zero') : fill(t('stats_line'), 'n', n)),
        )
        children.push(h('div', { key: 'chips', style: S.counters }, chips))
        children.push(
          h(
            'p',
            { key: 'outcome', style: S.sub },
            view.data.outcome === 'giveup' ? t('stats_outcome_giveup') : t('stats_outcome_clean'),
          ),
        )
      }
      return h('div', { style: S.card }, children)
      }
    }

    /** 会话头右侧那个常驻徽标。 */
    function createHeaderBadge(t) {
      return function HeaderBadge(props) {
      var sessionId = props && typeof props.sessionId === 'string' ? props.sessionId : ''
      var statsUrl = sessionId === '' ? API_STATS : API_STATS + '?sessionId=' + encodeURIComponent(sessionId)
      var state = React.useState(null)
      var stat = state[0]
      var setStat = state[1]

      React.useEffect(function () {
        var alive = true
        function tick() {
          readJson(statsUrl)
            .then(function (body) {
              if (alive && body && body.ok === true) setStat(body)
            })
            .catch(function () {
              /* 拿不到就先空着，next tick 再试 */
            })
        }
        tick()
        var timer = setInterval(tick, 3000)
        return function () {
          alive = false
          clearInterval(timer)
        }
      }, [statsUrl])

      if (!stat || !stat.at) {
        return h('span', { style: S.badgeIdle, title: t('badge_nav') }, t('badge_idle'))
      }
      var n = stat.rewrites || 0
      var label = n === 0 ? t('badge_zero') : fill(t('badge_count'), 'n', n)
      var tip = fill(t('badge_title'), 't', clock(stat.at))
      tip = fill(tip, 'n', n)
      return h('span', { style: n === 0 ? S.badgeZero : S.badgeWarn, title: tip }, label)
      }
    }

    /** 设置页那块「不审稿的工作区」：下拉加一个，已选的逐个移出。 */
    function createWorkspaceCard(t) {
      return function WorkspaceCard() {
        var state = React.useState({ loading: true, workspaces: [], selected: [], error: '', notice: '', busy: false })
        var view = state[0]
        var setView = state[1]

        function adopt(body) {
          setView({
            loading: false,
            workspaces: Array.isArray(body.workspaces) ? body.workspaces : [],
            selected: Array.isArray(body.selected) ? body.selected : [],
            error: '',
            notice: '',
            busy: false,
          })
        }

        function load() {
          readJson(API_WORKSPACES)
            .then(function (body) {
              if (!body || body.ok !== true) throw new Error((body && body.error) || 'bad response')
              adopt(body)
            })
            .catch(function (err) {
              setView({
                loading: false,
                workspaces: [],
                selected: [],
                error: fill(t('workspace_load_failed'), 'msg', (err && err.message) || String(err)),
                notice: '',
                busy: false,
              })
            })
        }

        React.useEffect(function () {
          load()
        }, [])

        function save(next) {
          setView(function (prev) {
            return Object.assign({}, prev, { busy: true, error: '', notice: '' })
          })
          fetch(API_WORKSPACES, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ selected: next }),
          })
            .then(function (res) {
              return res.json()
            })
            .then(function (body) {
              if (!body || body.ok !== true) throw new Error((body && body.error) || 'bad response')
              adopt(body)
              setView(function (prev) {
                return Object.assign({}, prev, { notice: t('workspace_saved') })
              })
            })
            .catch(function (err) {
              setView(function (prev) {
                return Object.assign({}, prev, {
                  busy: false,
                  error: fill(t('workspace_save_failed'), 'msg', (err && err.message) || String(err)),
                })
              })
            })
        }

        function add(id) {
          if (!id || view.selected.indexOf(id) !== -1) return
          save(view.selected.concat([id]))
        }

        function remove(id) {
          save(
            view.selected.filter(function (item) {
              return item !== id
            }),
          )
        }

        if (view.loading) {
          return h(
            'div',
            { style: S.card },
            h('h2', { style: S.title }, t('workspace_title')),
            h('p', { style: S.sub }, t('loading')),
          )
        }

        var byId = {}
        view.workspaces.forEach(function (item) {
          byId[item.id] = item
        })

        var chips = view.selected.map(function (id) {
          var item = byId[id]
          var label = item ? item.title || item.path : id
          return h(
            'span',
            { key: id, style: S.chip },
            label,
            h(
              'button',
              {
                style: S.chipBtn,
                disabled: view.busy,
                title: t('workspace_remove'),
                onClick: function () {
                  remove(id)
                },
              },
              '×',
            ),
          )
        })

        var options = view.workspaces
          .filter(function (item) {
            return view.selected.indexOf(item.id) === -1
          })
          .map(function (item) {
            return h('option', { key: item.id, value: item.id }, item.title || item.path)
          })

        var children = [
          h('h2', { key: 'title', style: S.title }, t('workspace_title')),
          h('p', { key: 'intro', style: S.sub }, t('workspace_intro')),
        ]
        children.push(
          view.selected.length === 0
            ? h('p', { key: 'none', style: S.sub }, t('workspace_none'))
            : h('div', { key: 'chips', style: S.counters }, chips),
        )
        if (options.length === 0 && view.selected.length === 0) {
          children.push(h('p', { key: 'empty', style: S.meta }, t('workspace_empty')))
        } else if (options.length > 0) {
          children.push(
            h(
              'select',
              {
                key: 'pick',
                style: S.select,
                value: '',
                disabled: view.busy,
                onChange: function (event) {
                  var value = event.target.value
                  event.target.value = ''
                  add(value)
                },
              },
              [h('option', { key: 'ph', value: '' }, t('workspace_pick'))].concat(options),
            ),
          )
        }
        if (view.error !== '') children.push(h('p', { key: 'err', style: S.err }, view.error))
        else if (view.notice !== '') children.push(h('p', { key: 'ok', style: S.ok }, view.notice))

        return h('div', { style: S.card }, children)
      }
    }

    /** 设置页那张卡：改稿请求走哪条线、哪个模型、想多深。 */
    function createConfigCard(t) {
      return function ConfigCard() {
        var state = React.useState({ loading: true, config: null, error: '', notice: '', busy: false })
        var view = state[0]
        var setView = state[1]

        function adopt(body) {
          setView({
            loading: false,
            config: body.config && typeof body.config === 'object' ? body.config : null,
            error: '',
            notice: '',
            busy: false,
          })
        }

        function load() {
          readJson(API_CONFIG)
            .then(function (body) {
              if (!body || body.ok !== true) throw new Error((body && body.error) || 'bad response')
              adopt(body)
            })
            .catch(function (err) {
              setView({
                loading: false,
                config: null,
                error: fill(t('config_load_failed'), 'msg', (err && err.message) || String(err)),
                notice: '',
                busy: false,
              })
            })
        }

        React.useEffect(function () {
          load()
        }, [])

        function save(patch) {
          setView(function (prev) {
            return Object.assign({}, prev, { busy: true, error: '', notice: '' })
          })
          fetch(API_CONFIG, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(patch),
          })
            .then(function (res) {
              return res.json()
            })
            .then(function (body) {
              if (!body || body.ok !== true) throw new Error((body && body.error) || 'bad response')
              setView(function (prev) {
                var merged = Object.assign({}, prev.config, patch)
                return {
                  loading: false,
                  config: body.config && typeof body.config === 'object' ? body.config : merged,
                  error: '',
                  notice: t('config_saved'),
                  busy: false,
                }
              })
            })
            .catch(function (err) {
              setView(function (prev) {
                return Object.assign({}, prev, {
                  busy: false,
                  error: fill(t('config_save_failed'), 'msg', (err && err.message) || String(err)),
                })
              })
            })
        }

        var cfg = view.config || {}
        var route = typeof cfg.rewriteProvider === 'string' ? cfg.rewriteProvider : 'deepseek-official'
        var model = typeof cfg.rewriteModel === 'string' ? cfg.rewriteModel : 'deepseek-flash'
        var effort = typeof cfg.rewriteReasoningEffort === 'string' ? cfg.rewriteReasoningEffort : 'low'

        function choice(key, active, label, onClick) {
          return h(
            'button',
            {
              key: key,
              style: active ? S.btnPrimary : S.btn,
              disabled: view.busy || view.loading,
              onClick: function () {
                if (!active) onClick()
              },
            },
            label,
          )
        }

        function line(label, buttons) {
          return h('div', { style: S.counters }, h('span', { style: S.meta }, label), buttons)
        }

        return h(
          'div',
          { style: S.card },
          h('h2', { style: S.title }, t('config_title')),
          h('p', { style: S.sub }, t('config_intro')),
          view.loading
            ? h('p', { style: S.meta }, t('loading'))
            : h(
                'div',
                { style: S.row },
                h(
                  'div',
                  { style: S.wraplines },
                  line(
                    t('route_label'),
                    [
                      choice('route-official', route === 'deepseek-official', t('route_official'), function () {
                        save({ rewriteProvider: 'deepseek-official' })
                      }),
                      choice('route-account', route === 'deepseek-account', t('route_account'), function () {
                        save({ rewriteProvider: 'deepseek-account' })
                      }),
                    ],
                  ),
                  line(
                    t('model_label'),
                    [
                      choice('model-flash', model === 'deepseek-flash', t('model_flash'), function () {
                        save({ rewriteModel: 'deepseek-flash' })
                      }),
                      choice('model-pro', model === 'deepseek-v4-pro', t('model_pro'), function () {
                        save({ rewriteModel: 'deepseek-v4-pro' })
                      }),
                    ],
                  ),
                  line(
                    t('effort_label'),
                    [
                      choice('effort-off', effort === 'off', t('effort_off'), function () {
                        save({ rewriteReasoningEffort: 'off' })
                      }),
                      choice('effort-low', effort === 'low', t('effort_low'), function () {
                        save({ rewriteReasoningEffort: 'low' })
                      }),
                      choice('effort-high', effort === 'high', t('effort_high'), function () {
                        save({ rewriteReasoningEffort: 'high' })
                      }),
                      choice('effort-max', effort === 'max', t('effort_max'), function () {
                        save({ rewriteReasoningEffort: 'max' })
                      }),
                    ],
                  ),
                ),
                view.error !== ''
                  ? h('p', { style: S.err }, view.error)
                  : view.notice !== ''
                    ? h('p', { style: S.ok }, view.notice)
                    : h('span', {}),
              ),
        )
      }
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: zh, en: en }), 'dsh-sansan-humanize: dictionaries')
      var t = ctx.locale.bind(NS)

      var ThoughtflowEditor = createEditor(t, {
        api: API_THOUGHTFLOW,
        titleKey: 'thoughtflow_title',
        introKey: 'thoughtflow_intro',
        hintKey: 'thoughtflow_hint',
        emptyKey: 'thoughtflow_empty',
        canReset: false,
        showSource: false,
      })
      var PromptEditor = createEditor(t, {
        api: API_PROMPT,
        titleKey: 'prompt_title',
        introKey: 'prompt_intro',
        hintKey: 'prompt_hint',
        emptyKey: 'prompt_empty',
        canReset: true,
        showSource: true,
      })

      var StatsCard = createStatsCard(t)
      var HeaderBadge = createHeaderBadge(t)
      var WorkspaceCard = createWorkspaceCard(t)
      var ConfigCard = createConfigCard(t)

      function Page() {
        return h(
          'div',
          { style: S.wrap },
          h(
            'div',
            { style: S.card },
            h('h2', { style: S.title }, t('page_title')),
            h('p', { style: S.sub }, t('page_intro')),
          ),
          h(ThoughtflowEditor, {}),
          h(PromptEditor, {}),
          h(ConfigCard, {}),
          h(WorkspaceCard, {}),
          h(StatsCard, {}),
        )
      }

      ctx.slots.inject('plugins.bundle.config', () =>
        ctx.slots.register({ name: 'plugins.bundle.config', key: CONFIG_NS, locale: NS }, Page),
      )
      ctx.slots.inject('settings.section', () =>
        ctx.slots.register({ name: 'settings.section', id: CONFIG_NS, order: 62, label: () => t('nav'), locale: NS }, Page),
      )
      ctx.slots.inject('conversation.session.header.utilities', () =>
        ctx.slots.register(
          {
            name: 'conversation.session.header.utilities',
            id: 'dsh-sansan-humanize-stats',
            order: 90,
            label: () => t('badge_nav'),
            locale: NS,
            inject: (sessionId) => ({ sessionId }),
          },
          HeaderBadge,
        ),
      )
    }

    module.exports = { apply: apply, inject: inject }
    return module.exports
  },
})
