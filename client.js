/**
 * dsh-become-human — 浏览器（client）半侧
 *
 * 三处界面，共用一套 locale：
 *   ① 设置页「大肥鱼变人」：思考总纲 + 改稿提示词，两块编辑器并排，各存各的；
 *   ② 插件中心 → 本组合包详情页（plugins.bundle.config，键 = 包名）；
 *   ③ 会话头右侧常驻小徽标：显示上一轮被退稿几次。
 *
 * 数据全走宿主那半（见 lib/index.js）：
 *   GET  /api/dsh-become-human/thoughtflow → 总纲正文 + 版本 + 字数/行数
 *   POST /api/dsh-become-human/thoughtflow → 存总纲（写前备份）
 *   GET  /api/dsh-become-human/prompt      → 当前生效的改稿提示词
 *   POST /api/dsh-become-human/prompt      → 存新的 / { reset: true } 恢复内置
 *   GET  /api/dsh-become-human/stats       → 上一轮退稿次数与命中规则
 *
 * 两处正文宿主每轮都从磁盘重新读取，保存后不用重启。
 */
window.__ModuleLoader__.load({
  id: 'dsh-become-human',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    'use strict'

    var React = require('react')
    var h = React.createElement

    var inject = ['slots', 'locale']
    var NS = 'become-human'
    var CONFIG_NS = 'dsh-become-human'
    var API_PROMPT = '/api/dsh-become-human/prompt'
    var API_THOUGHTFLOW = '/api/dsh-become-human/thoughtflow'
    var API_REMINDER = '/api/dsh-become-human/reminder'
    var API_STATS = '/api/dsh-become-human/stats'
    var API_WORKSPACES = '/api/dsh-become-human/workspaces'
    var API_CONFIG = '/api/dsh-become-human/config'
    var API_MODELS = '/api/dsh-become-human/models'
    var API_RULES = '/api/dsh-become-human/rules'
    var API_RULES_TRY = '/api/dsh-become-human/rules/try'
    var API_RULES_PREVIEW = '/api/dsh-become-human/rules/preview'
    var API_RULES_CHECK = '/api/dsh-become-human/rules/check'
    var API_RULES_APPLY = '/api/dsh-become-human/rules/apply'

    var zh = {
      nav: '大肥鱼变人',

      thoughtflow_title: '思考总纲',
      thoughtflow_intro: '这段正文原样注入系统提示词，位于人设卡之前。修改后保存，下一轮生效。',
      reminder_title: '本轮开口前',
      reminder_intro: '每轮贴在这一轮消息末尾的一小段，不进历史。改完保存，下一轮就按新的贴。',
      reminder_hint: '它附加在用户消息之后，位置比系统提示更近。关闭后整段不再附加，退稿检查照常进行。',
      reminder_toggle_title: '开启或关闭每轮注入',
      reminder_on: '每轮注入：开',
      reminder_off: '每轮注入：关',
      reminder_saved: '已保存，下一轮生效。',
      reminder_failed: '保存失败：{msg}',
      reminder_empty: '提醒不能是空的；想整段关掉，用上面那个开关。',
      reminder_toggle_failed: '切换失败：{msg}',
      thoughtflow_body_title: '总纲正文',
      thoughtflow_body_hint: '需保留两行锚点（<!-- BEGIN sansan:rules --> 与 <!-- END sansan:rules -->），用于标记规则段的位置。两行之间留空即可，保存时会填入下方「规则段」的内容。',
      thoughtflow_stale: '当前运行的插件版本较旧，识别不到新字段。请在插件中心关闭后重新启用本插件。',
      reload_title: '重新读取磁盘内容，未保存的修改将丢失',
      save_title: '把正文和规则段写回文件',
      thoughtflow_anchor_missing: '正文中未找到规则锚点，需保留 BEGIN / END 两行标记才能保存。',
      thoughtflow_rules_title: '规则段',
      thoughtflow_rules_intro: '本段由规则表自动生成，也可以直接编辑；手动编辑会覆盖生成结果，点下方的「恢复默认规则段」可按当前规则表重新生成。',
      thoughtflow_rules_regenerate: '恢复默认规则段',
      thoughtflow_rules_regenerated: '规则段已按当前规则表重新生成，点击保存后写入。',
      thoughtflow_rules_autofill: '锚点之间原为空，已按当前规则表填充；点击保存后写入文件。',
      thoughtflow_rules_empty: '规则段不能为空。审稿判定由「规则」页的规则表负责，这一段只是注入思考总纲的文本。',

      prompt_title: '改稿提示词',
      prompt_intro: '首稿被拦截并改写时，这段提示词会随请求一起下发。',
      prompt_hint: '本段拼在改稿请求的最后一条用户消息里，位于待改正文之前；修改内容即修改改稿要求。',
      prompt_empty: '提示词为空时，被拦截的稿件没有改稿依据。',

      file_label: '文件',
      source_label: '来源',
      source_custom: '自定义',
      source_default: '内置默认',
      lines: '行',
      chars: '字',
      version: '版本',
      loading: '正在读取…',
      load_failed: '读取失败：{msg}',
      save: '保存',
      saving: '正在保存…',
      saved: '已保存（{rev}），下一轮生效。',
      save_failed: '保存失败：{msg}',
      reload: '恢复已保存内容',
      reload_confirm: '放弃未保存的修改并重新读取？',
      reset: '恢复默认',
      reset_confirm: '恢复为内置默认内容？当前自定义内容将备份保存。',
      reset_done: '已恢复为内置默认内容。',
      dirty: '有未保存的修改',
      backup: '旧版本已备份至 {path}',

      stats_title: '上一轮退稿',
      stats_none: '暂无退稿记录。',
      stats_line: '上一轮退稿 {n} 次',
      stats_zero: '上一轮未退稿，首稿已直接发出。',
      stats_at: '时间 {t}',
      stats_hits: '首稿命中：{list}',
      stats_outcome_clean: '改写后通过检查并发出。',
      stats_outcome_giveup: '改写未通过检查：改到次数上限时发出最后一版，改稿请求失败时发出第一稿原文。',
      stats_loading: '正在读取…',
      stats_failed: '读取失败：{msg}',

      badge_nav: '退稿次数',
      badge_idle: '退稿 —',
      badge_zero: '退稿 0',
      badge_count: '退稿 {n}',
      badge_title: '上一轮退稿 {n} 次 · {t}',

      workspace_title: '不审稿的工作区',
      workspace_intro: '从下拉列表加入的工作区不做检查：回复原样发出，不检查语气与标点，也不做改写。适用于正文不进入聊天消息的会话。',
      workspace_none: '尚未排除任何工作区，所有会话均照常审稿。',
      workspace_pick: '选择要加入的工作区',
      workspace_empty: '当前没有可选的工作区。',
      workspace_remove: '移出',
      workspace_saved: '已保存，下一轮生效。',
      workspace_load_failed: '读取失败：{msg}',
      workspace_save_failed: '保存失败：{msg}',

      config_title: '模型选择',
      config_intro: '改稿请求使用哪个提供方、模型和思考强度。可选项从 DSH 读取，装了什么就能选什么；与主会话的选择互不影响。',
      route_label: '提供方',
      model_label: '模型',
      model_flash: 'V4.1 Flash（速度快、成本低）',
      model_pro: 'V4 Pro（速度较慢、效果更稳）',
      effort_label: '思考强度',
      effort_default_mark: '（默认）',
      config_catalog_loading: '正在读取模型目录…',
      config_catalog_failed: '读不到模型目录，暂时只有当前选中这一项；主程序那边装好之后刷新这页再来。',
      config_catalog_hint: '换了模型，可选的思考强度也跟着换。模型目录在宿主端缓存五分钟，主程序新增提供方或模型后，要等缓存过期再刷新这页才能看见。',
      config_load_failed: '读取失败：{msg}',
      config_save_failed: '保存失败：{msg}',
      config_saved: '已保存，下一轮生效。',
      config_attempts_label: '最高退稿次数',
      config_attempts_hint: '一轮最多改几遍；到这个次数还不合格，就发出最后一版，不再重试。填 1–10，超出范围的值不会保存。',
      config_recent_turns_label: '带上最近几轮',
      config_recent_turns_hint: '改稿时把最近几轮对话一起发给模型，让它知道刚才在聊什么；0 表示只带本轮。填 0–20，超出范围的值不会保存。',

      tab_settings: '设置',
      tab_rules: '规则',
      rules_title: '审稿规则',
      rules_intro: '命中这些词句与句式的回复会被拦截。每条规则一张卡片，块自左向右依次匹配，∧ 表示「且」，∨ 表示「或」。可在下方粘贴文本试跑，查看命中的规则。',
      rules_loading: '正在读取规则…',
      rules_failed: '规则读取失败：{msg}',
      rules_count: '共 {n} 条规则',
      rules_check_ok: '结构校验通过',
      rules_check_bad: '{n} 处校验未通过',
      rules_probe_hint: '粘贴一段文本，查看命中的规则。代码块、行内代码与表格会先被排除，与实际发送时的判定一致。',
      rules_probe_btn: '开始试跑',
      rules_probe_running: '正在试跑…',
      rules_probe_empty: '请先输入文本。',
      rules_probe_result: '{s} 句，命中 {h} 条',
      rules_probe_clean: '{s} 句，未命中任何规则。',
      rules_sev_red: '硬规则',
      rules_sev_yellow: '软规则',
      rules_dir_include: '包含',
      rules_dir_exclude: '不包含',
      rules_pos_head: '句首',
      rules_pos_tail: '句尾',
      rules_pos_boundary: '边界',
      rules_native: '原生正则',
      rules_wild_any: '任意字',
      rules_wild_range: '{a}~{b} 字',
      rules_wild_fixed: '整 {a} 字',
      rules_rate: '频率',
      rules_rate_none: '不设',
      rules_rate_by_percent: '按百分比',
      rules_rate_by_count: '按次数',
      rules_tag: '标签',
      rules_sev: '档位',
      rules_hint_label: '说明',
      rules_hint_placeholder: '显示在卡片底部，留空则不显示',
      rules_item_keyword: '关键词',
      rules_item_wordlist: '词表',
      rules_item_wildcard: '通配符',
      rules_words_hint: '每行一个词，命中任意一个即算命中',
      rules_and: '且',
      rules_or: '或',
      rules_new: '+ 新建规则',
      rules_delete_rule: '删除这条',
      rules_delete_confirm: '确定删除这条规则？保存后无法恢复。',
      rules_new_name: '新规则',
      rules_more: '等 {n} 个',
      rules_edit: '编辑',
      rules_close: '关闭',
      rules_ok: '确定',
      rules_item_edit: '模块设置',
      rules_dir: '判定逻辑',
      rules_pos: '位置',
      rules_pos_all: '全句',
      rules_add_keyword: '+ 关键词',
      rules_add_wordlist: '+ 词表',
      rules_add_wildcard: '+ 任意字',
      rules_stage: '暂存',
      rules_cancel: '撤销修改',
      rules_staged: '修改已暂存，点击保存后生效。',
      rules_saved: '已保存（{ms}ms），下一轮生效。',
      rules_save_failed: '保存失败：{msg}',
      rules_save: '保存',
      rules_saving: '正在保存…',
      rules_dirty: '有未保存的修改',
      rules_reset: '恢复默认',
      rules_reset_confirm: '恢复为内置规则？当前修改将丢失。',
      rules_reset_done: '已恢复为内置规则。',
      rules_clear_all: '全部清空',
      rules_clear_all_confirm: '清空全部规则？清空后点保存才生效，之后可用「恢复默认」找回。',
      rules_cleared: '已清空全部规则，点击保存后生效。',
      rules_modal_edit: '编辑规则',
      rules_modal_new: '新建规则',
      rules_desc_pos_head: '句首',
      rules_desc_pos_tail: '句尾',
      rules_desc_pos_boundary: '边界',
      rules_desc_include: '包含',
      rules_desc_exclude: '不包含',
      rules_desc_wordlist: '「{first}」等 {n} 个词',
      rules_desc_wordlist_rest: ' 等 {n} 个词',
      rules_desc_wildcard_any: '任意字',
      rules_desc_wildcard_range: '任意 {a}~{b} 个字',
      rules_desc_wildcard_fixed: '任意 {a} 个字',
      rules_desc_join_and: '且',
      rules_desc_join_or: '或',
      rules_desc_rate_none: '命中就报',
      rules_desc_rate_all: '每一句都要有才提醒',
      rules_desc_rate_whole_missing: '整段一处都没有才提醒',
      rules_desc_rate_zero: '一句都不许命中',
      rules_desc_rate_zero_missing: '一句都不许漏',
      rules_desc_rate_percent: '{a}%~{b}% 的句子都要有',
      rules_desc_rate_percent_missing: '{a}%~{b}% 的句子都不能有',
      rules_desc_rate_count_min: '整篇至少命中 {a} 句',
      rules_desc_rate_count: '整篇命中 {a}~{b} 句',
      rules_desc_sev_red: '判硬规则',
      rules_desc_sev_yellow: '判软规则',
      rules_sev_help: '硬规则：任何一遍命中都退稿。软规则：首稿命中即退稿，改写稿再命中只提醒、不退稿。',
      rules_preview: '生成提示词',
      rules_preview_title: '提示词预览',
      rules_preview_hint: '同一标签的规则归为一组。点击「写入思考总纲」后，本段内容会写入思考总纲的规则锚点之间。下方文本框只读，内容按当前规则表生成。',
      rules_preview_failed: '生成失败：{msg}',
      rules_exclude: '排除词',
      rules_exclude_hint: '每行一个词，句中出现任意一个即放过',
      rules_apply: '写入思考总纲',
      rules_applied: '已写入：{names}',
      rules_apply_failed: '写入失败：{msg}',
      rules_check_failed: '校验未通过：{msg}',
      rules_workspace_hint: '自左向右匹配：块之间的「且」「或」为连接关系，括号内为一组。点击关键词块可设置，按住可拖动排序；点击「且」「或」卡片会在两者之间切换。',
      rules_add_term: '+ 关键词块',
      rules_add_paren: '+ 左括号',
      rules_add_close: '+ 右括号',
      rules_add_and: '+ 且',
      rules_add_or: '+ 或',
      rules_term_title: '关键词块',
      rules_rule_settings: '规则设置',
      rules_module_empty: '（暂无模块）',
      rules_term_empty_hint: '点击填写',
      rules_term_edit: '关键词块设置',
      rules_keyword_placeholder: '按字面匹配，区分大小写，不支持正则',
      rules_wild_min_label: '最少',
      rules_wild_max_label: '最多',
      rules_wild_hint: '上限留空表示不限字数，此时下限不生效。',
      rules_rate_min_label: '下限',
      rules_rate_max_label: '上限',
      rules_rate_hint: '按百分比时按句数计算，按次数时按整篇计算；超出范围的值不会生效。',
      rules_pos_hint: '「边界」要求匹配内容的前后都是标点或空白。',
      rules_tag_hint: '标签同时是卡片标题和退稿反馈里的规则名。',
      rules_native_hint: '原生正则规则不能在界面上编辑。',
      rules_remove_term: '删除这一块',
    }

    var en = {
      nav: 'Become Human',

      thoughtflow_title: 'Thought flow',
      thoughtflow_intro: 'Injected verbatim into the system prompt, ahead of the persona card. Save to apply from the next turn.',
      reminder_title: 'Before you speak',
      reminder_intro: 'A few lines appended to the end of this turn\'s messages, never entering history. Save to use the new wording from the next turn.',
      reminder_hint: 'It is appended after the user message, closer than the system prompt. Turn it off and nothing is appended; the rewrite check still runs.',
      reminder_toggle_title: 'Turn per-turn injection on or off',
      reminder_on: 'Inject every turn: on',
      reminder_off: 'Inject every turn: off',
      reminder_saved: 'Saved; applies from the next turn.',
      reminder_failed: 'Save failed: {msg}',
      reminder_empty: 'The reminder cannot be empty; use the switch above to turn it off entirely.',
      reminder_toggle_failed: 'Switch failed: {msg}',
      thoughtflow_body_title: 'Body',
      thoughtflow_body_hint: 'Keep both anchor lines (<!-- BEGIN sansan:rules --> and <!-- END sansan:rules -->); they mark where the rules block goes. Leave the space between them empty: the box below is filled in on save.',
      thoughtflow_stale: 'An older version of this plugin is running and does not read the new fields. Disable and re-enable the plugin in the plugin center.',
      reload_title: 'Re-read from disk; unsaved edits in both boxes are lost',
      save_title: 'Write the body and the rules block back to the file',
      thoughtflow_anchor_missing: 'No rule anchor in the body. Keep both BEGIN and END lines to save.',
      thoughtflow_rules_title: 'Rules block',
      thoughtflow_rules_intro: 'Generated from the rule table and editable here; manual edits override the generated text, and "Restore default rules block" below rebuilds it from the current rules.',
      thoughtflow_rules_regenerate: 'Restore default rules block',
      thoughtflow_rules_regenerated: 'Rules block rebuilt from the current table; save to write it back.',
      thoughtflow_rules_autofill: 'The anchor was empty, so a block was laid out from the current table; save to write it in.',
      thoughtflow_rules_empty: 'The rules block cannot be empty. Review is decided by the rule table on the Rules tab; this block is only text injected into the thought flow.',

      prompt_title: 'Rewrite prompt',
      prompt_intro: 'Appended when a first draft is held back for a rewrite.',
      prompt_hint: 'Placed in the last user message of the rewrite request, ahead of the draft to rewrite.',
      prompt_empty: 'An empty prompt leaves a held-back draft with nothing to rewrite from.',

      file_label: 'File',
      source_label: 'Source',
      source_custom: 'custom',
      source_default: 'built-in',
      lines: 'lines',
      chars: 'chars',
      version: 'rev',
      loading: 'Loading…',
      load_failed: 'Load failed: {msg}',
      save: 'Save',
      saving: 'Saving…',
      saved: 'Saved ({rev}). Active from the next turn.',
      save_failed: 'Save failed: {msg}',
      reload: 'Restore saved content',
      reload_confirm: 'Discard unsaved edits and reload from disk?',
      reset: 'Restore default',
      reset_confirm: 'Restore the built-in default? Your custom copy is kept as a backup.',
      reset_done: 'Restored the built-in default.',
      dirty: 'Unsaved changes',
      backup: 'Previous version backed up to {path}',

      stats_title: 'Last turn',
      stats_none: 'Nothing has been held back yet.',
      stats_line: '{n} rewrite(s) last turn',
      stats_zero: 'No rewrites last turn; the first draft was sent.',
      stats_at: 'at {t}',
      stats_hits: 'First-draft hits: {list}',
      stats_outcome_clean: 'Passed the check after the rewrite and was sent.',
      stats_outcome_giveup: 'Did not pass the check: the last draft is sent when the rewrite limit is reached, and the original first draft is sent when the rewrite request fails.',
      stats_loading: 'Loading…',
      stats_failed: 'Load failed: {msg}',

      badge_nav: 'Rewrite count',
      badge_idle: 'rewrite —',
      badge_zero: 'rewrite 0',
      badge_count: 'rewrite {n}',
      badge_title: '{n} rewrite(s) last turn · {t}',

      workspace_title: 'Workspaces without review',
      workspace_intro: 'Workspaces added from the list skip the review: no tone check, no punctuation check, no rewrite. Sessions whose text never reaches the chat, such as QQ, belong here.',
      workspace_none: 'No workspace is skipped yet; every session here is still checked.',
      workspace_pick: 'Add a workspace',
      workspace_empty: 'No workspaces available.',
      workspace_remove: 'Remove',
      workspace_saved: 'Saved. Active from the next turn.',
      workspace_load_failed: 'Load failed: {msg}',
      workspace_save_failed: 'Save failed: {msg}',

      config_title: 'Model',
      config_intro: 'Which provider, model, and thinking level the rewrite request uses. Options are read from DSH, so whatever is installed can be picked; the main session keeps its own choice.',
      route_label: 'Provider',
      model_label: 'Model',
      model_flash: 'V4.1 Flash (faster, lower cost)',
      model_pro: 'V4 Pro (slower, more stable)',
      effort_label: 'Thinking',
      effort_default_mark: ' (default)',
      config_catalog_loading: 'Reading the model catalog…',
      config_catalog_failed: 'The catalog could not be read, so only the current pick is listed. Install it in the main app, then reload this page.',
      config_catalog_hint: 'Switching models changes the thinking levels offered. The catalog is cached for five minutes on the host side, so a provider or model added in the main app only shows up after the cache expires and this page is reloaded.',
      config_load_failed: 'Load failed: {msg}',
      config_save_failed: 'Save failed: {msg}',
      config_saved: 'Saved. Active from the next turn.',
      config_attempts_label: 'Max rewrites',
      config_attempts_hint: 'How many times one turn may be rewritten; at this count the last draft goes out. Enter 1–10; values outside the range are not saved.',
      config_recent_turns_label: 'Recent turns',
      config_recent_turns_hint: 'Include the last N rounds of dialogue so the rewriter knows what was being discussed; 0 means current message only. Enter 0–20; values outside the range are not saved.',

      tab_settings: 'Settings',
      tab_rules: 'Rules',
      rules_title: 'Review rules',
      rules_intro: 'These phrases and patterns are caught before sending. Each card is one rule, its blocks matched left to right; ∧ means "and", ∨ means "or". Paste a paragraph in the box below to see which rules fire.',
      rules_loading: 'Loading rules…',
      rules_failed: 'Failed to load rules: {msg}',
      rules_count: '{n} rules',
      rules_check_ok: 'Structure check passed',
      rules_check_bad: '{n} checks failed',
      rules_probe_hint: 'Paste a paragraph and see which rules fire. Code blocks, inline code and tables are stripped first, same as the real check.',
      rules_probe_btn: 'Run check',
      rules_probe_running: 'Running…',
      rules_probe_empty: 'Enter some text first.',
      rules_probe_result: '{s} sentences, {h} rules fired',
      rules_probe_clean: '{s} sentences, no rule fired.',
      rules_sev_red: 'hard',
      rules_sev_yellow: 'soft',
      rules_dir_include: 'has',
      rules_dir_exclude: 'lacks',
      rules_pos_head: 'start',
      rules_pos_tail: 'end',
      rules_pos_boundary: 'boundary',
      rules_native: 'native regex',
      rules_wild_any: 'any chars',
      rules_wild_range: '{a}~{b} chars',
      rules_wild_fixed: 'exactly {a} chars',
      rules_rate: 'rate',
      rules_rate_none: 'none',
      rules_rate_by_percent: 'by percent',
      rules_rate_by_count: 'by count',
      rules_tag: 'tag',
      rules_sev: 'level',
      rules_hint_label: 'note',
      rules_hint_placeholder: 'Shown at the bottom of the card. Leave empty to hide.',
      rules_item_keyword: 'keyword',
      rules_item_wordlist: 'word list',
      rules_item_wildcard: 'wildcard',
      rules_words_hint: 'One word per line; any one counts as a hit',
      rules_and: 'and',
      rules_or: 'or',
      rules_new: '+ new rule',
      rules_delete_rule: 'Delete this rule',
      rules_delete_confirm: 'Delete this rule? This cannot be undone after saving.',
      rules_new_name: 'new rule',
      rules_more: '+{n} more',
      rules_edit: 'Edit',
      rules_close: 'Close',
      rules_ok: 'OK',
      rules_item_edit: 'Module settings',
      rules_dir: 'Matching logic',
      rules_pos: 'Position',
      rules_pos_all: 'anywhere',
      rules_add_keyword: '+ keyword',
      rules_add_wordlist: '+ word list',
      rules_add_wildcard: '+ any chars',
      rules_stage: 'Stage',
      rules_cancel: 'Discard changes',
      rules_staged: 'Changes staged. They take effect after you click save.',
      rules_saved: 'Saved ({ms}ms). Active from the next turn.',
      rules_save_failed: 'Save failed: {msg}',
      rules_save: 'Save',
      rules_saving: 'Saving…',
      rules_dirty: 'Unsaved changes',
      rules_reset: 'Restore defaults',
      rules_reset_confirm: 'Restore the built-in rules? Your edits will be lost.',
      rules_reset_done: 'Restored the built-in rules.',
      rules_clear_all: 'Clear all',
      rules_clear_all_confirm: 'Clear every rule? Nothing takes effect until you save, and "Restore defaults" brings them back.',
      rules_cleared: 'All rules cleared; save to apply.',
      rules_modal_edit: 'Edit rule',
      rules_modal_new: 'New rule',
      rules_desc_pos_head: 'at start',
      rules_desc_pos_tail: 'at end',
      rules_desc_pos_boundary: 'at boundary',
      rules_desc_include: 'contains',
      rules_desc_exclude: 'does not contain',
      rules_desc_wordlist: '"{first}" and {n} more',
      rules_desc_wordlist_rest: ' and {n} more',
      rules_desc_wildcard_any: 'any chars',
      rules_desc_wildcard_range: 'any {a}~{b} chars',
      rules_desc_wildcard_fixed: 'any {a} chars',
      rules_desc_join_and: 'and',
      rules_desc_join_or: 'or',
      rules_desc_rate_none: 'fires on any hit',
      rules_desc_rate_all: 'only when every sentence has it',
      rules_desc_rate_whole_missing: 'only when the whole answer has none',
      rules_desc_rate_zero: 'must hit no sentence',
      rules_desc_rate_zero_missing: 'no sentence may miss it',
      rules_desc_rate_percent: '{a}%~{b}% of sentences must have it',
      rules_desc_rate_percent_missing: '{a}%~{b}% of sentences must not have it',
      rules_desc_rate_count_min: 'hits at least {a} sentences',
      rules_desc_rate_count: 'hits {a}~{b} sentences',
      rules_desc_sev_red: 'hard rule',
      rules_desc_sev_yellow: 'soft rule',
      rules_sev_help: 'Hard rule: a hit in any draft bounces the reply. Soft rule: a hit in the first draft bounces it; a hit in a rewritten draft only reminds and passes.',
      rules_preview: 'Generate prompt',
      rules_preview_title: 'Prompt preview',
      rules_preview_hint: 'Rules sharing a tag are grouped together. Click "Write to thought flow" to write this block between the rule anchors of the thought-flow body. The box below is read-only and generated from the current rule table.',
      rules_preview_failed: 'Generation failed: {msg}',
      rules_exclude: 'Exclude words',
      rules_exclude_hint: 'One word per line; a sentence containing any of them passes',
      rules_apply: 'Write to thought flow',
      rules_applied: 'Written: {names}',
      rules_apply_failed: 'Write failed: {msg}',
      rules_check_failed: 'Check failed: {msg}',
      rules_workspace_hint: 'Matched left to right: "and" / "or" between blocks join them, brackets hold a group. Click a keyword block for settings, hold and drag to reorder; clicking an "and" / "or" card switches it to the other.',
      rules_add_term: '+ keyword block',
      rules_add_paren: '+ (',
      rules_add_close: '+ )',
      rules_add_and: '+ and',
      rules_add_or: '+ or',
      rules_term_title: 'Keyword block',
      rules_rule_settings: 'Rule settings',
      rules_module_empty: '(no blocks)',
      rules_term_empty_hint: 'Click to fill',
      rules_term_edit: 'Keyword block settings',
      rules_keyword_placeholder: 'Matched literally, case-sensitive, no regex',
      rules_wild_min_label: 'Min',
      rules_wild_max_label: 'Max',
      rules_wild_hint: 'Leave the maximum empty for no upper limit; the minimum is ignored then.',
      rules_rate_min_label: 'Min',
      rules_rate_max_label: 'Max',
      rules_rate_hint: 'Percent is counted over sentences, count over the whole reply; values outside the range have no effect.',
      rules_pos_hint: '"Boundary" requires punctuation or whitespace on both sides of the match.',
      rules_tag_hint: 'The tag is both the card title and the rule name shown in rewrite feedback.',
      rules_native_hint: 'Native regex rules cannot be edited here.',
      rules_remove_term: 'Delete this block',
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
      cardHead: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
      toggle: {
        padding: '4px 10px',
        borderRadius: 999,
        border: '1px solid var(--dsw-alias-border-l3)',
        background: 'transparent',
        color: 'var(--dsw-alias-label-tertiary)',
        fontSize: 12,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      toggleOn: {
        padding: '4px 10px',
        borderRadius: 999,
        border: 'none',
        background: 'var(--dsw-alias-state-business-primary)',
        color: '#fff',
        fontSize: 12,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      },
      moduleCard: {
          display: 'flex',
          alignItems: 'center',
          gap: '6px',
          padding: '6px 8px',
          borderRadius: '8px',
          border: '1.5px solid rgba(255,255,255,0.28)',
          background: 'rgba(255,255,255,0.08)',
          boxShadow: '0 1px 2px rgba(0,0,0,0.18)',
          cursor: 'grab',
          userSelect: 'none',
        },
        moduleKind: { fontSize: '11px', opacity: 0.6 },
        moduleText: { fontSize: '13px' },
        bracket: { fontSize: '15px', opacity: 0.7 },
      modalMask: {
        position: 'fixed',
        inset: 0,
        background: 'rgba(15, 18, 24, 0.42)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        padding: '5vh 16px',
        zIndex: 1000,
        overflow: 'auto',
      },
      modalBox: {
        width: '100%',
        maxWidth: 780,
        maxHeight: '88vh',
        overflow: 'auto',
        border: '1px solid var(--dsw-alias-border-l3)',
        borderRadius: 'var(--dsw-radius-lg)',
        background: 'var(--dsw-alias-bg-layer-1)',
        boxShadow: '0 24px 64px rgba(0, 0, 0, 0.28)',
        padding: 16,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      },
      modalHead: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
      ruleDesc: { margin: 0, fontSize: 12, lineHeight: 1.6, color: 'var(--dsw-alias-label-secondary)' },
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
      counterChip: {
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
      numInput: {
        width: 72,
        padding: '6px 10px',
        borderRadius: 'var(--dsw-radius-md)',
        border: '1px solid var(--dsw-alias-border-l3)',
        background: 'var(--dsw-alias-bg-layer-3)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 13,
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

      tabs: {
        display: 'flex',
        gap: 6,
        borderBottom: '1px solid var(--dsw-alias-border-l3)',
        marginBottom: 16,
      },
      tab: {
        padding: '8px 16px',
        border: 'none',
        borderBottom: '2px solid transparent',
        background: 'transparent',
        color: 'var(--dsw-alias-label-tertiary)',
        fontSize: 13.5,
        cursor: 'pointer',
      },
      tabActive: {
        padding: '8px 16px',
        border: 'none',
        borderBottom: '2px solid var(--dsw-alias-state-business-primary)',
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 13.5,
        fontWeight: 600,
        cursor: 'pointer',
      },
      ruleCard: {
        padding: '12px 14px',
        borderRadius: 'var(--dsw-radius-md)',
        border: '1px solid var(--dsw-alias-border-l3)',
        background: 'var(--dsw-alias-bg-layer-3)',
      },
      ruleList: { display: 'flex', flexDirection: 'column', gap: 10 },
      stack: { display: 'flex', flexDirection: 'column', gap: 12 },
      ruleHead: {
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        marginBottom: 8,
        flexWrap: 'wrap',
      },
      ruleName: { fontSize: 13.5, fontWeight: 600, color: 'var(--dsw-alias-label-primary)' },
      ruleRate: { fontSize: 11.5, color: 'var(--dsw-alias-label-tertiary)' },
      ruleHint: { margin: '8px 0 0', fontSize: 12, color: 'var(--dsw-alias-label-tertiary)', lineHeight: 1.5 },
      sevRed: {
        padding: '1px 7px',
        borderRadius: 999,
        fontSize: 11,
        background: 'var(--dsw-alias-state-error-primary)',
        color: '#fff',
      },
      sevYellow: {
        padding: '1px 7px',
        borderRadius: 999,
        fontSize: 11,
        background: 'rgba(224, 146, 43, 0.16)',
        color: '#b36b00',
        fontWeight: 600,
      },
      chain: { display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6, lineHeight: 1.9 },
      chip: {
        padding: '2px 8px',
        borderRadius: 'var(--dsw-radius-sm)',
        border: '1px solid var(--dsw-alias-border-l3)',
        background: 'var(--dsw-alias-bg-layer-2)',
        fontSize: 12,
        color: 'var(--dsw-alias-label-primary)',
        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      },
      chipGap: {
        padding: '2px 6px',
        borderRadius: 'var(--dsw-radius-sm)',
        border: '1px dashed var(--dsw-alias-border-l3)',
        background: 'transparent',
        fontSize: 11,
        color: 'var(--dsw-alias-label-tertiary)',
      },
      arrow: { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)', userSelect: 'none' },
      probeBox: {
        padding: '12px 14px',
        borderRadius: 'var(--dsw-radius-md)',
        border: '1px solid var(--dsw-alias-border-l3)',
        background: 'var(--dsw-alias-bg-layer-2)',
        marginBottom: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      },      probeInput: {
        width: '100%',
        minHeight: 70,
        boxSizing: 'border-box',
        padding: '8px 10px',
        borderRadius: 'var(--dsw-radius-md)',
        border: '1px solid var(--dsw-alias-border-l3)',
        background: 'var(--dsw-alias-bg-layer-3)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 13,
        resize: 'vertical',
        fontFamily: 'inherit',
      },
      probeRow: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
      hitRow: {
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '4px 0',
        fontSize: 12.5,
        color: 'var(--dsw-alias-label-secondary)',
      },
      miniBtn: {
        padding: '2px 8px',
        borderRadius: 'var(--dsw-radius-sm)',
        border: '1px solid var(--dsw-alias-border-l3)',
        background: 'transparent',
        color: 'var(--dsw-alias-label-secondary)',
        fontSize: 11.5,
        cursor: 'pointer',
      },
      editBox: {
        marginTop: 10,
        paddingTop: 10,
        borderTop: '1px dashed var(--dsw-alias-border-l3)',
      },
      editRow: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 8 },
      editLabel: { fontSize: 11.5, color: 'var(--dsw-alias-label-tertiary)' },
      smallInput: {
        padding: '3px 6px',
        borderRadius: 'var(--dsw-radius-sm)',
        border: '1px solid var(--dsw-alias-border-l3)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 12,
        fontFamily: 'inherit',
      },
      wordArea: {
        flex: 1,
        minWidth: 260,
        minHeight: 104,
        padding: '6px 8px',
        borderRadius: 'var(--dsw-radius-sm)',
        border: '1px solid var(--dsw-alias-border-l3)',
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 12,
        fontFamily: 'inherit',
        lineHeight: 1.7,
        resize: 'vertical',
        overflowY: 'auto',
        whiteSpace: 'pre',
      },
      dangerBtn: {
        padding: '2px 6px',
        border: 'none',
        background: 'transparent',
        color: 'var(--dsw-alias-state-error-primary)',
        cursor: 'pointer',
        fontSize: 12,
      },
      footer: {
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        marginTop: 4,
        padding: '12px 0',
        borderTop: '1px solid var(--dsw-alias-border-l3)',
        flexWrap: 'wrap',
        position: 'sticky',
        bottom: 0,
        background: 'var(--dsw-alias-bg-layer-1)',
        zIndex: 5,
      },
      workspace: {
        display: 'flex',
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        alignContent: 'flex-start',
        gap: 8,
        padding: 10,
        marginTop: 8,
        border: '1px dashed var(--dsw-alias-border-l3)',
        borderRadius: 'var(--dsw-radius-md)',
        minHeight: 72,
      },
      moduleHead: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', width: '100%' },
      moduleSummary: { fontSize: 13, color: 'var(--dsw-alias-label-primary)' },
      moduleMeta: { fontSize: 11.5, color: 'var(--dsw-alias-label-tertiary)' },
      moduleBody: { display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 },
      addRow: { display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 10, alignItems: 'center' },
      dropHint: { fontSize: 11.5, color: 'var(--dsw-alias-label-tertiary)' },
      tokenCard: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '4px 6px',
        border: '1.5px solid var(--dsw-alias-border-l3)',
        borderRadius: '10px',
        background: 'var(--dsw-alias-bg-l1)',
        cursor: 'grab',
        userSelect: 'none',
        boxShadow: '0 1px 2px rgba(0,0,0,0.06)',
      },
      tokenCardTerm: { padding: '6px 8px' },
      tokenIndex: {
        fontSize: 10,
        lineHeight: '12px',
        color: 'var(--dsw-alias-label-tertiary, #98a0ab)',
        fontVariantNumeric: 'tabular-nums',
        marginRight: 2,
      },
      noticeBox: {
        margin: '8px 0 0',
        fontSize: 12,
        color: 'var(--dsw-alias-label-tertiary)',
        lineHeight: 1.6,
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        maxHeight: 168,
        overflowY: 'auto',
      },
      warnBox: {
        margin: '6px 0',
        fontSize: 12,
        color: 'var(--dsw-alias-status-danger, #d33)',
        lineHeight: 1.6,
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
      },
      sectionTitle: { margin: '18px 0 6px', fontSize: 13.5, fontWeight: 600 },
      sectionHead: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: 12,
        margin: '18px 0 6px',
        flexWrap: 'wrap',
      },
      sectionTitleFlat: { margin: 0, fontSize: 13.5, fontWeight: 600 },
      joinChipBig: {
        fontSize: 12,
        lineHeight: '18px',
        padding: '2px 10px',
        borderRadius: '999px',
        background: 'color-mix(in srgb, var(--dsw-alias-border-l3) 45%, transparent)',
        color: 'var(--dsw-alias-label-secondary)',
      },
      parenChip: {
        fontSize: 15,
        lineHeight: '18px',
        color: 'var(--dsw-alias-label-secondary)',
        padding: '0 3px',
      },
      topRow: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, flexWrap: 'wrap' },
      cardMinor: {
        border: '1px solid var(--dsw-alias-border-l3)',
        borderRadius: 'var(--dsw-radius-lg)',
        background: 'transparent',
        padding: '10px 14px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      },
      titleMinor: { margin: 0, fontSize: 13, fontWeight: 600, color: 'var(--dsw-alias-label-secondary)' },
      statsLine: { margin: 0, fontSize: 15, fontWeight: 600, color: 'var(--dsw-alias-label-primary)' },
      optRow: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
      optLabel: { fontSize: 12, color: 'var(--dsw-alias-label-tertiary)', minWidth: 64 },
      noteText: {
        margin: '6px 0 0',
        paddingLeft: 8,
        borderLeft: '2px solid var(--dsw-alias-border-l3)',
        fontSize: 12,
        color: 'var(--dsw-alias-label-tertiary)',
        lineHeight: 1.5,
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
          h('span', { key: 'lines', style: S.counterChip }, lines + ' ' + t('lines')),
          h('span', { key: 'chars', style: S.counterChip }, chars + ' ' + t('chars')),
          snap.revision ? h('span', { key: 'rev', style: S.counterChip }, t('version') + ' ' + snap.revision) : null,
        ]
        if (cfg.showSource) {
          counters.push(
            h(
              'span',
              { key: 'source', style: S.counterChip },
              t('source_label') + ' ' + (snap.source === 'custom' ? t('source_custom') : t('source_default')),
            ),
          )
        }
        if (ready && dirty) {
          counters.push(
            h(
              'span',
              { key: 'dirty', style: Object.assign({}, S.counterChip, { marginLeft: 'auto' }) },
              t('dirty'),
            ),
          )
        }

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
          h('p', { style: S.meta }, t(cfg.hintKey)),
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

    /**
     * 思考总纲：正文一框、规则段一框。
     * 规则段跟着规则表自动生成，也能直接改；锚点两行留在正文里，保存时把规则段填进去。
     */
    function createThoughtflowEditor(t) {
      var BEGIN_MARK = '<!-- BEGIN sansan:rules -->'
      var END_MARK = '<!-- END sansan:rules -->'

      function hasAnchor(text) {
        var begin = text.indexOf(BEGIN_MARK)
        var end = text.indexOf(END_MARK)
        return begin >= 0 && end > begin
      }

      return function ThoughtflowEditor() {
        var snapState = React.useState(null)
        var snap = snapState[0]
        var setSnap = snapState[1]

        var bodyState = React.useState('')
        var body = bodyState[0]
        var setBody = bodyState[1]

        var rulesState = React.useState('')
        var rules = rulesState[0]
        var setRules = rulesState[1]

        var busyState = React.useState(true)
        var busy = busyState[0]
        var setBusy = busyState[1]

        var noticeState = React.useState('')
        var notice = noticeState[0]
        var setNotice = noticeState[1]

        var errorState = React.useState('')
        var error = errorState[0]
        var setError = errorState[1]

        var staleState = React.useState(false)
        var stale = staleState[0]
        var setStale = staleState[1]

        var ready = snap !== null
        var dirty = ready && (body !== snap.body || rules !== snap.rules)
        var anchorOk = hasAnchor(body)

        function adopt(data) {
          var old = data.body == null && data.rules == null
          setStale(old)
          setSnap(data)
          setBody(data.body != null ? data.body : data.text || '')
          var next = data.rules || ''
          if (!next && data.defaultRules) {
            next = data.defaultRules
            setNotice(t('thoughtflow_rules_autofill'))
          }
          setRules(next)
        }

        function load() {
          setBusy(true)
          setError('')
          setNotice('')
          readJson(API_THOUGHTFLOW)
            .then(function (data) {
              if (!data || data.ok !== true) throw new Error((data && data.error) || 'bad response')
              adopt(data)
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

        function save() {
          if (!anchorOk) {
            setError(t('thoughtflow_anchor_missing'))
            return
          }
          if (rules.trim() === '') {
            setError(t('thoughtflow_rules_empty'))
            return
          }
          setBusy(true)
          setError('')
          setNotice('')
          fetch(API_THOUGHTFLOW, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ text: body, rules: rules }),
          })
            .then(function (res) {
              return res.json()
            })
            .then(function (data) {
              if (!data || data.ok !== true) throw new Error((data && data.error) || 'bad response')
              adopt(data)
              var text = fill(t('saved'), 'rev', data.revision)
              if (data.backup) text = text + ' ' + fill(t('backup'), 'path', data.backup)
              setNotice(text)
            })
            .catch(function (err) {
              setError(fill(t('save_failed'), 'msg', (err && err.message) || String(err)))
            })
            .then(function () {
              setBusy(false)
            })
        }

        function reload() {
          if (dirty && typeof window !== 'undefined' && !window.confirm(t('reload_confirm'))) return
          load()
        }

        function regenerate() {
          if (!ready) return
          setRules(snap.defaultRules || '')
          setNotice(t('thoughtflow_rules_regenerated'))
          setError('')
        }

        var bodyLines = body === '' ? 0 : body.split('\n').length
        var rulesLines = rules === '' ? 0 : rules.split('\n').length

        return h(
          'div',
          { style: S.card },
          h('h2', { style: S.title }, t('thoughtflow_title')),
          h('p', { style: S.sub }, t('thoughtflow_intro')),
          h('p', { style: S.meta }, t('file_label') + '：' + ((snap && snap.file) || '…')),
          h(
            'div',
            { style: S.row },
            h(
              'div',
              { style: S.counters },
              h('span', { key: 'bl', style: S.counterChip }, bodyLines + ' ' + t('lines')),
              h('span', { key: 'bc', style: S.counterChip }, body.length + ' ' + t('chars')),
              h('span', { key: 'rl', style: S.counterChip }, t('thoughtflow_rules_title') + ' ' + rulesLines + ' ' + t('lines')),
              snap && snap.revision
                ? h('span', { key: 'rev', style: S.counterChip }, t('version') + ' ' + snap.revision)
                : null,
              ready && dirty
                ? h(
                    'span',
                    { key: 'dirty', style: Object.assign({}, S.counterChip, { marginLeft: 'auto' }) },
                    t('dirty'),
                  )
                : null,
            ),
          ),
          h('h3', { style: S.sectionTitle }, t('thoughtflow_body_title')),
          h('p', { style: anchorOk ? S.meta : S.warnBox }, anchorOk ? t('thoughtflow_body_hint') : t('thoughtflow_anchor_missing')),
          h('textarea', {
            style: S.editor,
            spellCheck: false,
            value: body,
            disabled: busy && !ready,
            onChange: function (event) {
              setBody(event.target.value)
              setNotice('')
              setError('')
            },
          }),
          stale ? h('p', { style: S.warnBox }, t('thoughtflow_stale')) : null,
          h(
            'div',
            { style: S.sectionHead },
            h('h3', { style: S.sectionTitleFlat }, t('thoughtflow_rules_title')),
          ),
          h('p', { style: S.sub }, t('thoughtflow_rules_intro')),
          h('textarea', {
            style: Object.assign({}, S.editor, { minHeight: 260 }),
            spellCheck: false,
            value: rules,
            disabled: busy && !ready,
            onChange: function (event) {
              setRules(event.target.value)
              setNotice('')
              setError('')
            },
          }),
          h(
            'div',
            { style: { marginTop: 8 } },
            h(
              'button',
              { style: S.btn, onClick: regenerate, disabled: busy || !ready },
              t('thoughtflow_rules_regenerate'),
            ),
          ),
          h(
            'div',
            { style: S.row },
            error !== ''
              ? h('p', { style: S.err }, error)
              : notice !== ''
                ? h('p', { style: S.ok }, notice)
                : h('span', {}),
            h(
              'div',
              { style: { display: 'flex', gap: 8, alignItems: 'center' } },
              h('button', { style: S.btn, onClick: reload, title: t('reload_title'), disabled: busy }, t('reload')),
              h(
                'button',
                {
                  style: dirty ? S.btnPrimary : S.btn,
                  onClick: save,
                  title: t('save_title'),
                  disabled: busy || !dirty || body.trim() === '',
                },
                busy ? t('saving') : t('save'),
              ),
            ),
          ),
        )
      }
    }

    /**
     * 【本轮开口前】：一小段文本 + 一个「每轮注入」开关。
     * 文本存放在 lib/reminder.md，开关保存在插件配置的 injectReminder，两者各自独立。
     */
    function createReminderEditor(t) {
      return function ReminderEditor() {
        var snapState = React.useState(null)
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

        var onState = React.useState(null)
        var on = onState[0]
        var setOn = onState[1]

        var onBusyState = React.useState(false)
        var onBusy = onBusyState[0]
        var setOnBusy = onBusyState[1]

        var ready = snap !== null
        var dirty = ready && draft !== snap.text

        function adopt(data) {
          setSnap(data)
          setDraft(data.text || '')
        }

        function load() {
          setBusy(true)
          setError('')
          setNotice('')
          readJson(API_REMINDER)
            .then(function (data) {
              if (!data || data.ok !== true) throw new Error((data && data.error) || 'bad response')
              adopt(data)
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

        // 开关跟配置一起读，读不到就当开着。
        React.useEffect(function () {
          readJson(API_CONFIG)
            .then(function (data) {
              if (!data || data.ok !== true || !data.config) throw new Error('bad response')
              setOn(data.config.injectReminder !== false)
            })
            .catch(function () {
              setOn(true)
            })
        }, [])

        function toggleOn() {
          if (onBusy || on === null) return
          var next = !on
          setOnBusy(true)
          setError('')
          setNotice('')
          fetch(API_CONFIG, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ injectReminder: next }),
          })
            .then(function (res) {
              return res.json()
            })
            .then(function (data) {
              if (!data || data.ok !== true) throw new Error((data && data.error) || 'bad response')
              setOn(next)
              setNotice(t('reminder_saved'))
            })
            .catch(function (err) {
              setError(fill(t('reminder_toggle_failed'), 'msg', (err && err.message) || String(err)))
            })
            .then(function () {
              setOnBusy(false)
            })
        }

        function post(payload) {
          setBusy(true)
          setError('')
          setNotice('')
          fetch(API_REMINDER, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify(payload),
          })
            .then(function (res) {
              return res.json()
            })
            .then(function (data) {
              if (!data || data.ok !== true) throw new Error((data && data.error) || 'bad response')
              adopt(data)
              var text = t('reminder_saved')
              if (data.backup) text = text + ' ' + fill(t('backup'), 'path', data.backup)
              setNotice(text)
            })
            .catch(function (err) {
              setError(fill(t('reminder_failed'), 'msg', (err && err.message) || String(err)))
            })
            .then(function () {
              setBusy(false)
            })
        }

        function save() {
          if (draft.trim() === '') {
            setError(t('reminder_empty'))
            return
          }
          post({ text: draft })
        }

        function resetDefault() {
          if (typeof window !== 'undefined' && !window.confirm(t('reset_confirm'))) return
          post({ reset: true })
        }

        function reload() {
          if (dirty && typeof window !== 'undefined' && !window.confirm(t('reload_confirm'))) return
          load()
        }

        var lines = draft === '' ? 0 : draft.split('\n').length

        return h(
          'div',
          { style: S.card },
          h(
            'div',
            { style: S.cardHead },
            h(
              'div',
              { style: { display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0 } },
              h('h2', { style: S.title }, t('reminder_title')),
              h('p', { style: S.sub }, t('reminder_intro')),
            ),
            h(
              'button',
              {
                style: on ? S.toggleOn : S.toggle,
                onClick: toggleOn,
                disabled: onBusy || on === null,
                title: t('reminder_toggle_title'),
              },
              on === null ? t('loading') : on ? t('reminder_on') : t('reminder_off'),
            ),
          ),
          h('p', { style: S.meta }, t('file_label') + '：' + ((snap && snap.file) || '…')),
          h('p', { style: S.meta }, t('reminder_hint')),
          h('textarea', {
            style: Object.assign({}, S.editor, { minHeight: 140 }),
            spellCheck: false,
            value: draft,
            disabled: busy && !ready,
            onChange: function (event) {
              setDraft(event.target.value)
              setNotice('')
              setError('')
            },
          }),
          h(
            'div',
            { style: S.row },
            error !== ''
              ? h('p', { style: S.err }, error)
              : notice !== ''
                ? h('p', { style: S.ok }, notice)
                : h('span', { style: S.meta }, lines + ' ' + t('lines') + ' · ' + draft.length + ' ' + t('chars')),
            h(
              'div',
              { style: { display: 'flex', gap: 8, alignItems: 'center' } },
              h('button', { style: S.btn, onClick: reload, title: t('reload_title'), disabled: busy }, t('reload')),
              h('button', { style: S.btn, onClick: resetDefault, disabled: busy || !ready }, t('reset')),
              h(
                'button',
                {
                  style: dirty && draft.trim() !== '' && !busy ? S.btnPrimary : S.btn,
                  onClick: save,
                  title: t('save_title'),
                  disabled: busy || !dirty || draft.trim() === '',
                },
                busy ? t('saving') : t('save'),
              ),
            ),
          ),
        )
      }
    }

    /** 设置页里的统计卡：与会话头徽标读同一个接口，显示上一轮的退稿情况。 */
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

      var children = [h('h2', { key: 'title', style: S.titleMinor }, t('stats_title'))]
      if (view.loading) {
        children.push(h('p', { key: 'loading', style: S.sub }, t('stats_loading')))
      } else if (view.error) {
        children.push(h('p', { key: 'error', style: S.err }, fill(t('stats_failed'), 'msg', view.error)))
      } else if (!view.data || !view.data.at) {
        children.push(h('p', { key: 'none', style: S.sub }, t('stats_none')))
      } else {
        var n = view.data.rewrites || 0
        var chips = [h('span', { key: 'at', style: S.counterChip }, fill(t('stats_at'), 't', clock(view.data.at)))]
        if (view.data.hits && view.data.hits.length) {
          chips.push(h('span', { key: 'hits', style: S.counterChip }, fill(t('stats_hits'), 'list', view.data.hits.join('、'))))
        }
        children.push(
          h(
            'p',
            { key: 'line', style: n === 0 ? S.sub : S.statsLine },
            n === 0 ? t('stats_zero') : fill(t('stats_line'), 'n', n),
          ),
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
      return h('div', { style: S.cardMinor }, children)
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
              /* 读取失败时先留空，下一次轮询再试 */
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

    /** 设置页的「不审稿的工作区」卡片：从下拉列表添加一个，已添加的逐个移出。 */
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
            { style: S.cardMinor },
            h('h2', { style: S.titleMinor }, t('workspace_title')),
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
            { key: id, style: S.counterChip },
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
          h('h2', { key: 'title', style: S.titleMinor }, t('workspace_title')),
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

        return h('div', { style: S.cardMinor }, children)
      }
    }

    /** 设置页的模型选择卡：改稿请求使用哪个提供方、模型和思考强度。 */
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

        var catalogState = React.useState({ loading: true, providers: [] })
        var catalog = catalogState[0]
        var setCatalog = catalogState[1]

        // 可选项从 DSH 读取：主程序安装了什么，这里的下拉就能选什么。
        React.useEffect(function () {
          readJson(API_MODELS)
            .then(function (body) {
              if (!body || body.ok !== true) throw new Error((body && body.error) || 'bad response')
              setCatalog({
                loading: false,
                providers: Array.isArray(body.providers) ? body.providers : [],
              })
            })
            .catch(function () {
              setCatalog({ loading: false, providers: [] })
            })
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
        var attempts = typeof cfg.maxAttempts === 'number' ? cfg.maxAttempts : 3
        var recentTurns = typeof cfg.bypassRecentTurns === 'number' ? cfg.bypassRecentTurns : 2

        var MODEL_LABELS = { 'deepseek-flash': t('model_flash'), 'deepseek-v4-pro': t('model_pro') }

        // 目录读取失败时仍显示当前选中的那一项，避免下拉列表为空。
        var providers = catalog.providers.length
          ? catalog.providers
          : [{ id: route, label: route, models: [{ id: model, label: model, efforts: [] }] }]
        var current = providers[0]
        for (var pi = 0; pi < providers.length; pi += 1) {
          if (providers[pi].id === route) {
            current = providers[pi]
            break
          }
        }
        var models = current.models && current.models.length ? current.models : [{ id: model, label: model, efforts: [] }]
        var picked = models[0]
        for (var mi = 0; mi < models.length; mi += 1) {
          if (models[mi].id === model) {
            picked = models[mi]
            break
          }
        }
        var efforts = picked.efforts && picked.efforts.length ? picked.efforts : ['off', 'low', 'medium', 'high', 'max']
        // 思考强度的显示名用 DSH 给的名字（如 Low / High / Max），没有名字时显示 id。
        var effortNames = picked.effortNames || {}
        // 配置里的思考强度这个模型不支持时，下拉显示模型自己的默认档，没有默认档时显示第一档。
        var shownEffort =
          efforts.indexOf(effort) !== -1
            ? effort
            : picked.defaultEffort && efforts.indexOf(picked.defaultEffort) !== -1
              ? picked.defaultEffort
              : efforts[0]

        function findById(list, id) {
          for (var i = 0; i < list.length; i += 1) {
            if (list[i].id === id) return list[i]
          }
          return null
        }

        function picker(label, value, ids, labelOf, onChange) {
          return h(
            'div',
            { style: S.optRow },
            h('span', { style: S.optLabel }, label),
            h(
              'select',
              {
                style: S.select,
                value: value,
                disabled: view.busy || view.loading,
                onChange: function (event) {
                  onChange(event.target.value)
                },
              },
              ids.map(function (id) {
                return h('option', { key: id, value: id }, labelOf(id))
              }),
            ),
          )
        }

        // 换提供方时模型得跟着换，否则会留下一条「这条线上没有的模型」的配置。
        function pickProvider(id) {
          var next = findById(providers, id)
          var first = next && next.models && next.models.length ? next.models[0].id : ''
          save(first && first !== model ? { rewriteProvider: id, rewriteModel: first } : { rewriteProvider: id })
        }

        // 换模型时如果当前思考档这条模型不认，退到它自己的默认档，没有才用第一档。
        function pickModel(id) {
          var next = findById(models, id)
          var allowed = next && next.efforts && next.efforts.length ? next.efforts : null
          if (allowed && allowed.indexOf(effort) === -1) {
            var fallback =
              next.defaultEffort && allowed.indexOf(next.defaultEffort) !== -1 ? next.defaultEffort : allowed[0]
            save({ rewriteModel: id, rewriteReasoningEffort: fallback })
          } else {
            save({ rewriteModel: id })
          }
        }

        function pickEffort(id) {
          save({ rewriteReasoningEffort: id })
        }

        return h(
          'div',
          { style: S.cardMinor },
          h('h2', { style: S.titleMinor }, t('config_title')),
          h('p', { style: S.sub }, t('config_intro')),
          view.loading
            ? h('p', { style: S.meta }, t('loading'))
            : h(
                'div',
                { style: S.row },
                h(
                  'div',
                  { style: S.wraplines },
                  picker(
                    t('route_label'),
                    current.id,
                    providers.map(function (item) {
                      return item.id
                    }),
                    function (id) {
                      var hit = findById(providers, id)
                      return (hit && hit.label) || id
                    },
                    pickProvider,
                  ),
                  picker(
                    t('model_label'),
                    picked.id,
                    models.map(function (item) {
                      return item.id
                    }),
                    function (id) {
                      var hit = findById(models, id)
                      return (hit && hit.label) || MODEL_LABELS[id] || id
                    },
                    pickModel,
                  ),
                  picker(
                    t('effort_label'),
                    shownEffort,
                    efforts,
                    function (id) {
                      var label = effortNames[id] || id
                      return id === picked.defaultEffort ? label + t('effort_default_mark') : label
                    },
                    pickEffort,
                  ),
                  h(
                    'div',
                    { style: S.optRow },
                    h('span', { style: S.optLabel }, t('config_attempts_label')),
                    h('input', {
                      type: 'number',
                      min: 1,
                      max: 10,
                      step: 1,
                      style: S.numInput,
                      value: attempts,
                      disabled: view.busy || view.loading,
                      onChange: function (event) {
                        var n = Number.parseInt(event.target.value, 10)
                        if (!Number.isFinite(n) || n < 1 || n > 10) return
                        save({ maxAttempts: n })
                      },
                    }),
                    h('span', { style: S.meta }, t('config_attempts_hint')),
                  ),
                  h(
                    'div',
                    { style: S.optRow },
                    h('span', { style: S.optLabel }, t('config_recent_turns_label')),
                    h('input', {
                      type: 'number',
                      min: 0,
                      max: 20,
                      step: 1,
                      style: S.numInput,
                      value: recentTurns,
                      disabled: view.busy || view.loading,
                      onChange: function (event) {
                        var n = Number.parseInt(event.target.value, 10)
                        if (!Number.isFinite(n) || n < 0 || n > 20) return
                        save({ bypassRecentTurns: n })
                      },
                    }),
                    h('span', { style: S.meta }, t('config_recent_turns_hint')),
                  ),
                  catalog.loading
                    ? h('p', { style: S.meta }, t('config_catalog_loading'))
                    : catalog.providers.length === 0
                      ? h('p', { style: S.meta }, t('config_catalog_failed'))
                      : h('p', { style: S.meta }, t('config_catalog_hint')),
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

    /** 一个全新的最小单块：包含、全句、一个空关键词。 */
    function blankTerm() {
      return {
        type: 'term',
        setting: { direction: 'include', position: 'anywhere', items: [{ kind: 'keyword', text: '' }] },
      }
    }

    /** 规则页：列出全部规则，每条展开成一串模块；上方可以粘贴文本试跑。 */
    function createRulesPanel(t) {
      function posLabel(position) {
        if (position === 'sentenceHead') return t('rules_pos_head')
        if (position === 'sentenceTail') return t('rules_pos_tail')
        if (position === 'boundary') return t('rules_pos_boundary')
        return ''
      }

      /** 把规则里的一个元素写成说明文字：关键词、词表或通配符。 */
      function itemText(item) {
        if (!item) return '?'
        if (item.kind === 'keyword') return '「' + item.text + '」'
        if (item.kind === 'wordlist') {
          var head = item.words.slice(0, 3).join(' / ')
          var more = item.words.length > 3 ? ' ' + fill(t('rules_more'), 'n', item.words.length - 3) : ''
          return (item.label || '词表') + '：' + head + more
        }
        if (item.kind === 'wildcard') {
          if (item.max === 0) return '∅'
          if (item.max === null) return t('rules_wild_any')
          if (item.min === item.max) return fill(t('rules_wild_fixed'), 'a', item.min)
          return fill(fill(t('rules_wild_range'), 'a', item.min), 'b', item.max)
        }
        return '?'
      }

      /** 把规则表达式展开成一串 token：chip 是模块，gap 是判定说明，arrow 是连接符。 */
      function exprTokens(expr) {
        if (!expr) return []
        if (expr.type === 'term') {
          var setting = expr.setting || {}
          var tokens = []
          if (setting.direction === 'exclude') tokens.push({ kind: 'gap', text: t('rules_dir_exclude') })
          if (setting.position && setting.position !== 'anywhere') {
            tokens.push({ kind: 'gap', text: posLabel(setting.position) })
          }
          var items = setting.items || []
          for (var i = 0; i < items.length; i += 1) {
            if (i > 0) tokens.push({ kind: 'arrow', text: '→' })
            tokens.push({ kind: 'chip', text: itemText(items[i]) })
          }
          return tokens
        }
        var children = expr.children || []
        var join = expr.type === 'or' ? '∨' : '∧'
        var out = []
        for (var j = 0; j < children.length; j += 1) {
          if (j > 0) out.push({ kind: 'arrow', text: join })
          out = out.concat(exprTokens(children[j]))
        }
        return out
      }

      function describeItem(item, listSome) {
        if (!item) return ''
        if (item.kind === 'keyword') return '「' + item.text + '」'
        if (item.kind === 'wordlist') {
          var words = Array.isArray(item.words) ? item.words : []
          if (listSome && words.length) {
            var head = words
              .slice(0, 3)
              .map(function (word) { return '「' + word + '」' })
              .join('')
            return words.length > 3 ? head + fill(t('rules_desc_wordlist_rest'), 'n', words.length - 3) : head
          }
          var first = words[0] || ''
          return fill(fill(t('rules_desc_wordlist'), 'first', first), 'n', words.length)
        }
        if (item.kind === 'wildcard') {
          if (item.max == null) return t('rules_desc_wildcard_any')
          if (item.max === item.min) return fill(t('rules_desc_wildcard_fixed'), 'a', item.min)
          return fill(fill(t('rules_desc_wildcard_range'), 'a', item.min), 'b', item.max)
        }
        return ''
      }

      function describeNode(node) {
        if (!node) return ''
        if (node.type === 'and' || node.type === 'or') {
          var join = node.type === 'and' ? t('rules_desc_join_and') : t('rules_desc_join_or')
          return '(' + (node.children || []).map(describeNode).join(' ' + join + ' ') + ')'
        }
        var setting = node.setting || {}
        var dir = setting.direction === 'exclude' ? t('rules_desc_exclude') : t('rules_desc_include')
        var pos = ''
        if (setting.position === 'sentenceHead') pos = t('rules_desc_pos_head') + ' '
        else if (setting.position === 'sentenceTail') pos = t('rules_desc_pos_tail') + ' '
        else if (setting.position === 'boundary') pos = t('rules_desc_pos_boundary') + ' '
        var items = (setting.items || [])
          .map(function (item) { return describeItem(item, setting.direction === 'exclude') })
          .join(' · ')
        return pos + dir + ' ' + items
      }

      function describeRate(rate, exclude) {
        if (!rate) return t('rules_desc_rate_none')
        if (rate.kind === 'count') {
          var min = rate.min == null ? 0 : rate.min
          var max = rate.max == null ? null : rate.max
          if (min === 0 && max === 0) {
            return exclude ? t('rules_desc_rate_zero_missing') : t('rules_desc_rate_zero')
          }
          if (max == null) return fill(t('rules_desc_rate_count_min'), 'a', min)
          return fill(fill(t('rules_desc_rate_count'), 'a', min), 'b', max)
        }
        var lo = rate.min == null ? 0 : rate.min
        var hi = rate.max == null ? 100 : rate.max
        if (lo === 100 && hi === 100) {
          return exclude ? t('rules_desc_rate_whole_missing') : t('rules_desc_rate_all')
        }
        return fill(fill(t(exclude ? 'rules_desc_rate_percent_missing' : 'rules_desc_rate_percent'), 'a', lo), 'b', hi)
      }

      function describeDirection(node) {
        if (!node) return false
        if (node.type === 'and' || node.type === 'or') return describeDirection((node.children || [])[0])
        return !!(node.setting && node.setting.direction === 'exclude')
      }

      function describeRule(rule) {
        if (!rule) return ''
        var sev = rule.severity === 'red' ? t('rules_desc_sev_red') : t('rules_desc_sev_yellow')
        if (rule.native) return t('rules_native') + ' · ' + sev
        return (
          describeNode(rule.expr) +
          ' · ' +
          describeRate(rule.rate, describeDirection(rule.expr)) +
          ' · ' +
          sev
        )
      }

      return function RulesPanel() {
        var statusState = React.useState('loading')
        var status = statusState[0]
        var setStatus = statusState[1]

        var rulesState = React.useState([])
        var rules = rulesState[0]
        var setRules = rulesState[1]

        var checkState = React.useState(null)
        var check = checkState[0]
        var setCheck = checkState[1]

        var errorState = React.useState('')
        var error = errorState[0]
        var setError = errorState[1]

        var probeState = React.useState('')
        var probe = probeState[0]
        var setProbe = probeState[1]

        var triedState = React.useState({ busy: false, summary: '', hits: [], error: '' })
        var itemEditState = React.useState(null)
        var itemEdit = itemEditState[0]
        var setItemEdit = itemEditState[1]
        var termEditState = React.useState(null)
        var termEdit = termEditState[0]
        var setTermEdit = termEditState[1]
        var settingsOpenState = React.useState(false)
        var settingsOpen = settingsOpenState[0]
        var setSettingsOpen = settingsOpenState[1]
        var dragRef = React.useRef(null)
        var dragHoverRef = React.useRef(null)
        var hoverState = React.useState(null)
        var dragHover = hoverState[0]
        var setDragHover = hoverState[1]
        var commitDragRef = React.useRef(null)

        var tokensState = React.useState([])
        var tokens = tokensState[0]
        var setTokens = tokensState[1]
        var tokensRef = React.useRef([])
        var uidRef = React.useRef(1)

        /** 生成一个带固定 uid 的 token，React 列表和拖拽都靠它定位。 */
        function makeToken(seed) {
          var uid = uidRef.current
          uidRef.current += 1
          return Object.assign({ uid: uid, kind: 'term' }, seed)
        }

        function setTokenList(next) {
          setTokens(next)
          tokensRef.current = next
        }

        var tried = triedState[0]
        var setTried = triedState[1]

        var savedState = React.useState([])
        var saved = savedState[0]
        var setSaved = savedState[1]

        var editState = React.useState(null)
        var editingId = editState[0]
        var setEditingId = editState[1]

        var backupState = React.useState(null)
        var backup = backupState[0]
        var setBackup = backupState[1]

        var busyState = React.useState(false)
        var busy = busyState[0]
        var setBusy = busyState[1]

        var noticeState = React.useState('')
        var notice = noticeState[0]
        var setNotice = noticeState[1]

        var previewState = React.useState(null)
        var preview = previewState[0]
        var setPreview = previewState[1]

        var dirty = JSON.stringify(rules) !== JSON.stringify(saved)

        function load() {
          setStatus('loading')
          readJson(API_RULES)
            .then(function (body) {
              setRules(body.rules || [])
              setSaved(body.rules || [])
              setCheck(body.check || null)
              setStatus('ready')
            })
            .catch(function (err) {
              setError(String(err && err.message ? err.message : err))
              setStatus('failed')
            })
        }

        React.useEffect(function () {
          load()
        }, [])

        /* 拖拽用指针事件实现，不使用浏览器原生 drag：
           原生 drag 在桌面壳里会被窗口拖动区拦截，卡片无法移动。 */
        React.useEffect(function () {
          function clearHover() {
            dragHoverRef.current = null
            setDragHover(null)
          }

          function onMove(event) {
            var drag = dragRef.current
            if (!drag) return
            var dx = event.clientX - drag.x0
            var dy = event.clientY - drag.y0
            if (!drag.active) {
              if (Math.abs(dx) + Math.abs(dy) < 7) return
              drag.active = true
              document.body.style.cursor = 'grabbing'
              document.body.style.userSelect = 'none'
            }
            var el = document.elementFromPoint(event.clientX, event.clientY)
            var node = el && el.closest ? el.closest('[data-drop]') : null
            var next = null
            if (node) {
              var level = node.getAttribute('data-drop')
              var pathKey = node.getAttribute('data-path') || ''
              var index = Number(node.getAttribute('data-index'))
              if (level === drag.level && pathKey === drag.path.join('.')) {
                var rect = node.getBoundingClientRect()
                var axis = node.getAttribute('data-axis') || 'y'
                var before =
                  axis === 'x'
                    ? event.clientX < rect.left + rect.width / 2
                    : event.clientY < rect.top + rect.height / 2
                next = {
                  key: level + '|' + pathKey + '|' + index,
                  level: level,
                  path: pathKey,
                  index: index,
                  before: before,
                  axis: axis,
                }
              }
            }
            var prev = dragHoverRef.current
            var same =
              (!prev && !next) ||
              (prev && next && prev.key === next.key && prev.before === next.before)
            if (!same) {
              dragHoverRef.current = next
              setDragHover(next)
            }
          }

          function onUp() {
            var drag = dragRef.current
            var hover = dragHoverRef.current
            dragRef.current = null
            clearHover()
            document.body.style.cursor = ''
            document.body.style.userSelect = ''
            if (!drag || !drag.active) return
            // 拖拽结束后屏蔽紧随的 click，避免同时打开设置弹窗
            var stop = function (event) {
              event.stopPropagation()
              event.preventDefault()
            }
            window.addEventListener('click', stop, true)
            setTimeout(function () {
              window.removeEventListener('click', stop, true)
            }, 0)
            if (hover && commitDragRef.current) commitDragRef.current(drag, hover)
          }

          window.addEventListener('pointermove', onMove)
          window.addEventListener('pointerup', onUp)
          window.addEventListener('pointercancel', onUp)
          return function () {
            window.removeEventListener('pointermove', onMove)
            window.removeEventListener('pointerup', onUp)
            window.removeEventListener('pointercancel', onUp)
          }
        }, [])

        function run() {
          if (probe.trim() === '') {
            setTried({ busy: false, summary: '', hits: [], error: t('rules_probe_empty') })
            return
          }
          setTried({ busy: true, summary: '', hits: [], error: '' })
          fetch(API_RULES_TRY, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ text: probe }),
          })
            .then(function (res) {
              return res.json()
            })
            .then(function (body) {
              if (!body.ok) throw new Error(body.error || 'failed')
              var hits = body.hits || []
              var summary =
                hits.length === 0
                  ? fill(t('rules_probe_clean'), 's', body.sentences)
                  : fill(fill(t('rules_probe_result'), 's', body.sentences), 'h', hits.length)
              setTried({ busy: false, summary: summary, hits: hits, error: '' })
            })
            .catch(function (err) {
              setTried({ busy: false, summary: '', hits: [], error: String(err && err.message ? err.message : err) })
            })
        }

        function findRule(id) {
          for (var i = 0; i < rules.length; i += 1) if (rules[i].id === id) return rules[i]
          return null
        }

        function replaceRule(id, next) {
          setRules(
            rules.map(function (item) {
              return item.id === id ? next : item
            }),
          )
        }

        function patchRule(id, patch) {
          setRules(
            rules.map(function (item) {
              return item.id === id ? Object.assign({}, item, patch) : item
            }),
          )
        }

        /** 改一串 token 里某一个；改完立刻同步 ref，拖拽和暂存读到的都是最新的。 */
        function patchToken(index, fn) {
          var next = tokens.slice()
          if (!next[index]) return
          next[index] = fn(next[index])
          setTokens(next)
          tokensRef.current = next
        }

        function appendToken(seed) {
          var next = tokens.concat([makeToken(seed)])
          setTokens(next)
          tokensRef.current = next
        }

        function removeToken(index) {
          var next = tokens.filter(function (tk, i) {
            return i !== index
          })
          setTokens(next)
          tokensRef.current = next
        }

        function patchTermSetting(index, patch) {
          patchToken(index, function (tk) {
            return Object.assign({}, tk, { setting: Object.assign({}, tk.setting, patch) })
          })
        }

        function patchTermItem(index, itemIndex, patch) {
          patchToken(index, function (tk) {
            var items = ((tk.setting || {}).items || []).map(function (item, i) {
              return i === itemIndex ? Object.assign({}, item, patch) : item
            })
            return Object.assign({}, tk, { setting: Object.assign({}, tk.setting, { items: items }) })
          })
        }

        function addTermItem(index, kind) {
          var item =
            kind === 'keyword'
              ? { kind: 'keyword', text: '' }
              : kind === 'wordlist'
                ? { kind: 'wordlist', words: [], label: '' }
                : { kind: 'wildcard', min: 0, max: 2 }
          patchToken(index, function (tk) {
            return Object.assign({}, tk, {
              setting: Object.assign({}, tk.setting, { items: ((tk.setting || {}).items || []).concat([item]) }),
            })
          })
        }

        function removeTermItem(index, itemIndex) {
          patchToken(index, function (tk) {
            return Object.assign({}, tk, {
              setting: Object.assign({}, tk.setting, {
                items: ((tk.setting || {}).items || []).filter(function (item, i) {
                  return i !== itemIndex
                }),
              }),
            })
          })
        }

        /** 一个新的空关键词块设置。 */
        function blankSetting() {
          return { direction: 'include', position: 'anywhere', items: [] }
        }

        /** 把表达式树拍平成一串 token：关键词块、且/或、左右括号。最外层那组不包括号。 */
        function flattenExpr(expr, isRoot, mk) {
          if (!expr) return []
          if (expr.type === 'term') return [mk({ kind: 'term', setting: expr.setting || blankSetting() })]
          var kids = expr.children || []
          var out = []
          kids.forEach(function (child, i) {
            if (i > 0) out.push(mk({ kind: 'join', type: expr.type }))
            out = out.concat(flattenExpr(child, false, mk))
          })
          if (!isRoot) {
            out.unshift(mk({ kind: 'paren' }))
            out.push(mk({ kind: 'close' }))
          }
          return out
        }

        /** 保存前清理排除词：去掉首尾空白，丢掉空行。 */
        function cleanRule(rule) {
          var next = Object.assign({}, rule)
          if (Array.isArray(next.exclude)) {
            next.exclude = next.exclude
              .map(function (word) {
                return String(word == null ? '' : word).trim()
              })
              .filter(function (word) {
                return word !== ''
              })
          }
          return next
        }

        /** 这个关键词块里有没有真词（关键词或词表），光有通配符不算。 */
        function termHasWord(setting) {
          var items = (setting && setting.items) || []
          return items.some(function (item) {
            if (!item) return false
            if (item.kind === 'keyword') return String(item.text == null ? '' : item.text).trim() !== ''
            if (item.kind === 'wordlist')
              return (item.words || []).some(function (word) {
                return String(word == null ? '' : word).trim() !== ''
              })
            return false
          })
        }

        /** 只检查 token 串的结构，一次列出全部结构问题，不在第一处错误处停下。 */
        function checkTokens(tokens) {
          var errors = []
          var stack = []
          var expectItem = true
          for (var i = 0; i < tokens.length; i += 1) {
            var tk = tokens[i]
            if (expectItem) {
              if (tk.kind === 'term') {
                expectItem = false
                continue
              }
              if (tk.kind === 'paren') {
                stack.push(i)
                continue
              }
              if (tk.kind === 'close') {
                if (!stack.length) errors.push('第 ' + (i + 1) + ' 块的右括号没配上左括号')
                else errors.push('第 ' + (stack.pop() + 1) + ' 块的括号里空着')
                expectItem = false
                continue
              }
              errors.push('第 ' + (i + 1) + ' 块多了一个连接词')
              continue
            }
            if (tk.kind === 'join') {
              expectItem = true
              continue
            }
            if (tk.kind === 'close') {
              if (!stack.length) errors.push('第 ' + (i + 1) + ' 块的右括号没配上左括号')
              else {
                stack.pop()
                expectItem = false
              }
              continue
            }
            errors.push('第 ' + (i + 1) + ' 块前面没有连接词')
            if (tk.kind === 'paren') {
              stack.push(i)
              expectItem = true
              continue
            }
            expectItem = false
          }
          if (expectItem) {
            if (stack.length) errors.push('第 ' + (stack.pop() + 1) + ' 块的括号里空着')
            else errors.push('末尾空着')
          }
          while (stack.length) errors.push('第 ' + (stack.pop() + 1) + ' 块的左括号没配上右括号')
          var hasTerm = false
          for (var j = 0; j < tokens.length; j += 1) {
            if (tokens[j].kind !== 'term') continue
            hasTerm = true
            if (!termHasWord(tokens[j].setting)) errors.push('第 ' + (j + 1) + ' 块里没有词')
          }
          if (!hasTerm && tokens.length) errors.push('这条规则里没有关键词块')
          return errors
        }

        /** 把 token 串解析回表达式树，语法问题累积到 errors。 */
        function parseTokens(tokens) {
          var i = 0
          var errors = []
          function fail(msg) {
            if (errors.indexOf(msg) < 0) errors.push(msg)
          }
          function posOf(pos) {
            return pos >= tokens.length ? '末尾' : '第 ' + (pos + 1) + ' 块'
          }
          function parseItem() {
            var tk = tokens[i]
            if (!tk) {
              fail('末尾空着')
              return null
            }
            if (tk.kind === 'term') {
              i += 1
              return { type: 'term', setting: tk.setting || blankSetting() }
            }
            if (tk.kind === 'paren') {
              var start = i
              i += 1
              var inner = parseExpr(true)
              if (!inner) {
                fail('第 ' + (start + 1) + ' 块的括号里空着')
                return null
              }
              if (!tokens[i] || tokens[i].kind !== 'close') {
                fail('第 ' + (start + 1) + ' 块的左括号没配上右括号')
                return inner
              }
              i += 1
              return inner
            }
            if (tk.kind === 'close') fail('第 ' + (i + 1) + ' 块的右括号没配上左括号')
            else fail('第 ' + (i + 1) + ' 块多了一个连接词')
            return null
          }
          function parseExpr(inParen) {
            var first = parseItem()
            if (!first) return null
            var items = [first]
            var joins = []
            while (true) {
              var tk = tokens[i]
              if (!tk) break
              if (tk.kind === 'close') {
                if (!inParen) fail('第 ' + (i + 1) + ' 块的右括号没配上左括号')
                break
              }
              if (tk.kind === 'join') {
                i += 1
                joins.push(tk.type)
                var next = parseItem()
                if (!next) break
                items.push(next)
                continue
              }
              fail('第 ' + (i + 1) + ' 块前面没有连接词')
              var loose = parseItem()
              if (!loose) break
              items.push(loose)
            }
            if (items.length === 1) return items[0]
            var mixed = false
            joins.forEach(function (jt) {
              if (jt !== joins[0]) mixed = true
            })
            if (mixed) fail('同一层里混着「且」和「或」')
            return { type: joins[0] || 'and', children: items }
          }
          if (!tokens.length) {
            fail('一个块都还没有')
            return { expr: null, errors: errors }
          }
          var expr = parseExpr(false)
          if (i < tokens.length) fail(posOf(i) + ' 之后多出来内容')
          return { expr: expr, errors: errors }
        }

        function addRule() {
          var id = 'custom-' + Date.now().toString(36)
          var tag = t('rules_new_name')
          var fresh = { id: id, tag: tag, severity: 'yellow', hint: '', rate: null, expr: blankTerm() }
          setRules(rules.concat([fresh]))
          setEditingId(id)
          setBackup(null)
          setNotice('')
          setSettingsOpen(false)
          setTermEdit(null)
          setItemEdit(null)
          setTokenList(flattenExpr(fresh.expr, true, makeToken))
        }

        function openPreview() {
          setPreview({ loading: true })
          fetch(API_RULES_PREVIEW, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ rules: rules }),
          })
            .then(function (res) {
              return res.json()
            })
            .then(function (data) {
              if (!data || data.ok === false) throw new Error((data && data.error) || 'preview failed')
              setPreview({ text: data.text })
            })
            .catch(function (err) {
              setPreview({ error: String((err && err.message) || err) })
            })
        }

        function applyPreview() {
          var text = preview && preview.text != null ? preview.text : ''
          setPreview({ text: text, applying: true })
          fetch(API_RULES_APPLY, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ rules: rules }),
          })
            .then(function (res) {
              return res.json()
            })
            .then(function (data) {
              if (!data || data.ok === false) throw new Error((data && data.error) || 'apply failed')
              setPreview(null)
              setNotice(fill(t('rules_applied'), 'names', (data.wrote || []).join('、')))
            })
            .catch(function (err) {
              setPreview({ text: text, error: String((err && err.message) || err), errorKind: 'apply' })
            })
        }

        function removeRule(id) {
          if (typeof window !== 'undefined' && window.confirm && !window.confirm(t('rules_delete_confirm'))) return
          setRules(
            rules.filter(function (item) {
              return item.id !== id
            }),
          )
          if (editingId === id) {
            setEditingId(null)
            setBackup(null)
          }
        }

        function openEdit(rule) {
          setEditingId(rule.id)
          setBackup(JSON.parse(JSON.stringify(rule)))
          setNotice('')
          setSettingsOpen(false)
          setTermEdit(null)
          setItemEdit(null)
          setTokenList(flattenExpr(rule.expr, true, makeToken))
        }

        function stageRule() {
          var rule = findRule(editingId)
          if (!rule) {
            setEditingId(null)
            setBackup(null)
            return
          }
          var structural = checkTokens(tokensRef.current || [])
          if (structural.length) {
            setNotice(fill(t('rules_check_failed'), 'msg', structural.join('\n')))
            return
          }
          var parsed = parseTokens(tokensRef.current || [])
          if (parsed.errors.length) {
            setNotice(fill(t('rules_check_failed'), 'msg', parsed.errors.join('\n')))
            return
          }
          var nextRule = cleanRule(Object.assign({}, rule, { expr: parsed.expr }))
          replaceRule(rule.id, nextRule)
          setEditingId(null)
          setBackup(null)
          setNotice(t('rules_staged'))
          fetch(API_RULES_CHECK, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ rule: nextRule }),
          })
            .then(function (res) {
              return res.json()
            })
            .then(function (data) {
              if (data && data.ok === false) {
                setNotice(fill(t('rules_check_failed'), 'msg', (data.errors || []).join('\n')))
              }
            })
            .catch(function () {})
        }

        function cancelEdit() {
          if (backup) replaceRule(backup.id, backup)
          else if (editingId) {
            var dropped = editingId
            setRules(
              rules.filter(function (item) {
                return item.id !== dropped
              }),
            )
          }
          setEditingId(null)
          setBackup(null)
          setNotice('')
        }

        function resetAll() {
          if (typeof window !== 'undefined' && window.confirm && !window.confirm(t('rules_reset_confirm'))) return
          setBusy(true)
          setNotice('')
          fetch(API_RULES, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ reset: true }),
          })
            .then(function (res) {
              return res.json()
            })
            .then(function (body) {
              setBusy(false)
              if (!body.ok) throw new Error(body.error || 'reset failed')
              setRules(body.rules || [])
              setSaved(body.rules || [])
              setEditingId(null)
              setBackup(null)
              setNotice(t('rules_reset_done'))
            })
            .catch(function (err) {
              setBusy(false)
              setNotice(fill(t('rules_save_failed'), 'msg', String(err && err.message ? err.message : err)))
            })
        }

        function clearAll() {
          if (typeof window !== 'undefined' && window.confirm && !window.confirm(t('rules_clear_all_confirm'))) return
          setRules([])
          setEditingId(null)
          setBackup(null)
          setTermEdit(null)
          setItemEdit(null)
          setNotice(t('rules_cleared'))
        }

        function saveAll() {
          setBusy(true)
          setNotice('')
          var outgoing = rules.map(cleanRule)
          fetch(API_RULES, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({ rules: outgoing }),
          })
            .then(function (res) {
              return res.json()
            })
            .then(function (body) {
              setBusy(false)
              if (!body.ok) throw new Error(body.error || 'save failed')
              setSaved(outgoing)
              setNotice(fill(t('rules_saved'), 'ms', body.ms))
            })
            .catch(function (err) {
              setBusy(false)
              setNotice(fill(t('rules_save_failed'), 'msg', String(err && err.message ? err.message : err)))
            })
        }

        /** 一个下拉框，选项收在控件内部。 */
        function selectBox(key, value, options, onChange) {
          return h(
            'select',
            {
              key: key,
              style: Object.assign({}, S.smallInput, { minWidth: 110 }),
              value: value,
              onChange: function (event) {
                onChange(event.target.value)
              },
            },
            options.map(function (opt) {
              return h('option', { key: opt.value, value: opt.value }, opt.label)
            }),
          )
        }

        /** 模块卡片上的类型名。 */
        function itemKindLabel(item) {
          return item.kind === 'keyword'
            ? t('rules_item_keyword')
            : item.kind === 'wordlist'
              ? t('rules_item_wordlist')
              : t('rules_item_wildcard')
        }

        /** 模块卡片上的摘要。 */
        function itemSummary(item) {
          if (item.kind === 'keyword') return item.text || '（空）'
          if (item.kind === 'wordlist') {
            var words = item.words || []
            if (!words.length) return '（空）'
            return words.slice(0, 3).join('、') + (words.length > 3 ? '…' : '')
          }
          if (item.max == null) return item.min + ' 字以上'
          if (item.min === item.max) return item.min + ' 字'
          return item.min + '~' + item.max + ' 字'
        }

        /** 编辑一条规则：编辑区只显示模块卡片，点开后才显示设置。 */
        function renderEditor(rule) {
          var rate = rule.rate || null
          var rateMode = rate == null ? 'none' : rate.kind === 'count' ? 'count' : 'percent'
          var minValue = rate == null || rate.min == null ? '' : rate.min
          var maxValue = rate == null || rate.max == null ? '' : rate.max

          function settingOf(node) {
            return (node && node.setting) || {}
          }

          function termDir(setting) {
            return setting.direction === 'exclude' ? t('rules_dir_exclude') : t('rules_dir_include')
          }

          function termPos(setting) {
            var posKey =
              {
                anywhere: 'rules_pos_all',
                sentenceHead: 'rules_pos_head',
                sentenceTail: 'rules_pos_tail',
                boundary: 'rules_pos_boundary',
              }[setting.position || 'anywhere'] || 'rules_pos_all'
            return t(posKey)
          }

          function dropStyle(level, path, index, axis) {
            if (!dragHover || dragHover.key !== level + '|' + path.join('.') + '|' + index) return null
            var color = '#5aa9ff'
            if (axis === 'x') {
              return { boxShadow: dragHover.before ? 'inset 3px 0 0 ' + color : 'inset -3px 0 0 ' + color }
            }
            return { boxShadow: dragHover.before ? 'inset 0 3px 0 ' + color : 'inset 0 -3px 0 ' + color }
          }

          function beginDrag(event, level, path, index) {
            if (event.button !== 0) return
            var target = event.target
            if (target && target.closest && target.closest('button')) return
            dragRef.current = {
              level: level,
              path: path.slice(),
              index: index,
              x0: event.clientX,
              y0: event.clientY,
              active: false,
            }
          }

          commitDragRef.current = function (drag, target) {
            var list = tokensRef.current || []
            var from = drag.index
            var insert = target.before ? target.index : target.index + 1
            if (insert > from) insert -= 1
            if (insert === from) return
            if (drag.level === 'item') {
              var termIndex = drag.path[0]
              var tk = list[termIndex]
              if (!tk) return
              var items = ((tk.setting || {}).items || []).slice()
              var movedItem = items.splice(from, 1)[0]
              items.splice(insert, 0, movedItem)
              var nextList = list.slice()
              nextList[termIndex] = Object.assign({}, tk, {
                setting: Object.assign({}, tk.setting, { items: items }),
              })
              setTokenList(nextList)
              return
            }
            var next = list.slice()
            var moved = next.splice(from, 1)[0]
            if (!moved) return
            next.splice(insert, 0, moved)
            setTokenList(next)
          }

          /** 渲染一个 token：关键词块、且/或、左右括号，都是同一层能拖的卡片。 */
          function renderToken(tk, index) {
            var style = Object.assign({}, S.tokenCard)
            if (tk.kind === 'term') Object.assign(style, S.tokenCardTerm)
            Object.assign(style, dropStyle('token', [], index, 'x') || {})
            var body
            if (tk.kind === 'join') {
              body = h('span', { style: S.joinChipBig }, tk.type === 'or' ? t('rules_or') : t('rules_and'))
            } else if (tk.kind === 'paren' || tk.kind === 'close') {
              body = h('span', { style: S.parenChip }, tk.kind === 'paren' ? '（' : '）')
            } else {
              var setting = settingOf(tk)
              var items = setting.items || []
              var summary = items.length ? items.map(itemSummary).join(' → ') : t('rules_term_empty_hint')
              body = h(
                'div',
                { style: S.moduleHead },
                h('span', { style: S.moduleMeta }, termDir(setting)),
                h('span', { style: S.moduleKind }, t('rules_term_title')),
                h('span', { style: S.moduleSummary }, summary),
                h('span', { style: S.moduleMeta }, termPos(setting)),
              )
            }
            return h(
              'div',
              {
                key: 'tok-' + tk.uid,
                style: style,
                onClick: function (event) {
                  event.stopPropagation()
                  if (tk.kind === 'term') {
                    setTermEdit({ ruleId: rule.id, index: index })
                  } else if (tk.kind === 'join') {
                    patchToken(index, function (old) {
                      return Object.assign({}, old, { type: old.type === 'or' ? 'and' : 'or' })
                    })
                  }
                },
                onPointerDown: function (event) {
                  event.stopPropagation()
                  beginDrag(event, 'token', [], index)
                },
                'data-drop': 'token',
                'data-path': '',
                'data-index': index,
                'data-axis': 'x',
              },
              h('span', { style: S.tokenIndex }, String(index + 1)),
              body,
              h(
                'button',
                {
                  style: S.dangerBtn,
                  title: t('rules_remove_term'),
                  onClick: function (event) {
                    event.stopPropagation()
                    removeToken(index)
                  },
                },
                '×',
              ),
            )
          }

          function modalBox(title, children, close) {
            return h(
              'div',
              { style: S.modalMask, onClick: close },
              h(
                'div',
                {
                  style: S.modalBox,
                  onClick: function (event) {
                    event.stopPropagation()
                  },
                },
                h(
                  'div',
                  { style: S.modalHead },
                  h('h3', { style: S.title }, title),
                  h('button', { style: S.miniBtn, onClick: close }, '×'),
                ),
                children,
              ),
            )
          }

          function renderTermModal() {
            if (!termEdit || termEdit.ruleId !== rule.id) return null
            var tk = tokens[termEdit.index]
            if (!tk || tk.kind !== 'term') return null
            var setting = settingOf(tk)
            var items = setting.items || []
            var cards = items.map(function (item, i) {
              var style = Object.assign({}, S.moduleCard)
              Object.assign(style, dropStyle('item', [termEdit.index], i, 'x') || {})
              return h(
                'div',
                Object.assign(
                  {
                    key: 'ti' + i,
                    style: style,
                    onClick: function () {
                      setItemEdit({
                        ruleId: rule.id,
                        termIndex: termEdit.index,
                        index: i,
                        draft: Object.assign({}, item),
                      })
                    },
                    onPointerDown: function (event) {
                      event.stopPropagation()
                      beginDrag(event, 'item', [termEdit.index], i)
                    },
                  },
                  {
                    'data-drop': 'item',
                    'data-path': String(termEdit.index),
                    'data-index': i,
                    'data-axis': 'x',
                  },
                ),
                h('span', { style: S.moduleKind }, itemKindLabel(item)),
                h('span', { style: S.moduleText }, itemSummary(item)),
                h(
                  'button',
                  {
                    style: S.dangerBtn,
                    onClick: function (event) {
                      event.stopPropagation()
                      removeTermItem(termEdit.index, i)
                    },
                  },
                  '×',
                ),
              )
            })
            return modalBox(
              t('rules_term_edit'),
              h(
                'div',
                {},
                h(
                  'div',
                  { style: S.editRow },
                  h('span', { style: S.editLabel }, t('rules_dir')),
                  selectBox(
                    'tdir',
                    setting.direction === 'exclude' ? 'exclude' : 'include',
                    [
                      { value: 'include', label: t('rules_dir_include') },
                      { value: 'exclude', label: t('rules_dir_exclude') },
                    ],
                    function (value) {
                      patchTermSetting(termEdit.index, { direction: value })
                    },
                  ),
                  h('span', { style: S.editLabel }, t('rules_pos')),
                  selectBox(
                    'tpos',
                    setting.position || 'anywhere',
                    [
                      { value: 'anywhere', label: t('rules_pos_all') },
                      { value: 'sentenceHead', label: t('rules_pos_head') },
                      { value: 'sentenceTail', label: t('rules_pos_tail') },
                      { value: 'boundary', label: t('rules_pos_boundary') },
                    ],
                    function (value) {
                      patchTermSetting(termEdit.index, { position: value })
                    },
                  ),
                ),
                h('p', { style: S.ruleHint }, t('rules_pos_hint')),
                h('div', { style: S.moduleBody }, cards.length ? cards : h('span', { style: S.dropHint }, t('rules_module_empty'))),
                h(
                  'div',
                  { style: S.addRow },
                  h(
                    'button',
                    {
                      style: S.miniBtn,
                      onClick: function () {
                        addTermItem(termEdit.index, 'keyword')
                      },
                    },
                    t('rules_add_keyword'),
                  ),
                  h(
                    'button',
                    {
                      style: S.miniBtn,
                      onClick: function () {
                        addTermItem(termEdit.index, 'wordlist')
                      },
                    },
                    t('rules_add_wordlist'),
                  ),
                  h(
                    'button',
                    {
                      style: S.miniBtn,
                      onClick: function () {
                        addTermItem(termEdit.index, 'wildcard')
                      },
                    },
                    t('rules_add_wildcard'),
                  ),
                ),
                h(
                  'div',
                  { style: S.editRow },
                  h('button', { style: S.btn, onClick: function () { setTermEdit(null) } }, t('rules_close')),
                ),
              ),
              function () {
                setTermEdit(null)
              },
            )
          }


          function renderItemModal() {
            if (!itemEdit || itemEdit.ruleId !== rule.id) return null
            var draft = itemEdit.draft
            return modalBox(
              t('rules_item_edit'),
              h(
                'div',
                {},
                h('div', { style: S.editRow }, h('span', { style: S.editLabel }, itemKindLabel(draft))),
                draft.kind === 'wildcard' ? h('p', { style: S.ruleHint }, t('rules_wild_hint')) : null,
                draft.kind === 'keyword'
                  ? h('input', {
                      style: Object.assign({}, S.smallInput, { minWidth: 260 }),
                      placeholder: t('rules_keyword_placeholder'),
                      value: draft.text || '',
                      onChange: function (event) {
                        setItemEdit(
                          Object.assign({}, itemEdit, {
                            draft: Object.assign({}, itemEdit.draft, { text: event.target.value }),
                          }),
                        )
                      },
                    })
                  : draft.kind === 'wordlist'
                    ? h('textarea', {
                        style: S.wordArea,
                        placeholder: t('rules_words_hint'),
                        value: (draft.words || []).join('\n'),
                        onChange: function (event) {
                          var rows = event.target.value.split('\n')
                          setItemEdit(
                            Object.assign({}, itemEdit, {
                              draft: Object.assign({}, itemEdit.draft, {
                                words: rows.filter(function (word, idx) {
                                  return word.trim() !== '' || idx === rows.length - 1
                                }),
                              }),
                            }),
                          )
                        },
                      })
                    : h(
                        'div',
                        { style: S.editRow },
                        h('span', { style: S.editLabel }, t('rules_wild_min_label')),
                        h('input', {
                          type: 'number',
                          min: 0,
                          style: Object.assign({}, S.smallInput, { width: 64 }),
                          value: draft.min,
                          onChange: function (event) {
                            setItemEdit(
                              Object.assign({}, itemEdit, {
                                draft: Object.assign({}, itemEdit.draft, {
                                  min: Number(event.target.value) || 0,
                                }),
                              }),
                            )
                          },
                        }),
                        h('span', { style: S.editLabel }, '~'),
                        h('span', { style: S.editLabel }, t('rules_wild_max_label')),
                        h('input', {
                          type: 'number',
                          min: 0,
                          style: Object.assign({}, S.smallInput, { width: 64 }),
                          value: draft.max == null ? '' : draft.max,
                          placeholder: '∞',
                          onChange: function (event) {
                            var raw = event.target.value.trim()
                            setItemEdit(
                              Object.assign({}, itemEdit, {
                                draft: Object.assign({}, itemEdit.draft, {
                                  max: raw === '' ? null : Number(raw) || 0,
                                }),
                              }),
                            )
                          },
                        }),
                      ),
                h(
                  'div',
                  { style: S.editRow },
                  h(
                    'button',
                    {
                      style: S.btnPrimary,
                      onClick: function () {
                        var draft = itemEdit.draft
                        if (draft.kind === 'wordlist') {
                          draft = Object.assign({}, draft, {
                            words: (draft.words || [])
                              .map(function (word) {
                                return String(word == null ? '' : word).trim()
                              })
                              .filter(function (word) {
                                return word !== ''
                              }),
                          })
                        } else if (draft.kind === 'keyword') {
                          draft = Object.assign({}, draft, {
                            text: String(draft.text == null ? '' : draft.text).trim(),
                          })
                        }
                        patchTermItem(itemEdit.termIndex, itemEdit.index, draft)
                        setItemEdit(null)
                      },
                    },
                    t('rules_ok'),
                  ),
                  h('button', { style: S.btn, onClick: function () { setItemEdit(null) } }, t('rules_close')),
                ),
              ),
              function () {
                setItemEdit(null)
              },
            )
          }

          function workspaceBody() {
            if (!tokens.length) return h('span', { style: S.dropHint }, t('rules_module_empty'))
            return tokens.map(function (tk, index) {
              return renderToken(tk, index)
            })
          }

          var head = h(
            'div',
            { style: S.editRow },
            h('span', { style: S.editLabel }, t('rules_tag')),
            h('input', {
              style: Object.assign({}, S.smallInput, { minWidth: 150 }),
              value: rule.tag || '',
              onChange: function (event) {
                patchRule(rule.id, { tag: event.target.value })
              },
            }),
            h('span', { style: S.editLabel }, t('rules_sev')),
            selectBox(
              'sev',
              rule.severity === 'red' ? 'red' : 'yellow',
              [
                { value: 'yellow', label: t('rules_sev_yellow') },
                { value: 'red', label: t('rules_sev_red') },
              ],
              function (value) {
                patchRule(rule.id, { severity: value })
              },
            ),
            h(
              'button',
              {
                style: S.miniBtn,
                onClick: function () {
                  setSettingsOpen(!settingsOpen)
                },
              },
              (settingsOpen ? '▾ ' : '▸ ') + t('rules_rule_settings'),
            ),
          )

          var moreSettings = settingsOpen
            ? h(
                'div',
                {},
                h('p', { style: S.ruleHint }, t('rules_sev_help')),
                h(
                  'div',
                  { style: S.editRow },
                  h('span', { style: S.editLabel }, t('rules_rate')),
                  selectBox(
                    'rate',
                    rateMode,
                    [
                      { value: 'none', label: t('rules_rate_none') },
                      { value: 'percent', label: t('rules_rate_by_percent') },
                      { value: 'count', label: t('rules_rate_by_count') },
                    ],
                    function (value) {
                      if (value === 'none') patchRule(rule.id, { rate: null })
                      else if (value === 'percent')
                        patchRule(rule.id, { rate: { kind: 'percent', min: null, max: 100 } })
                      else patchRule(rule.id, { rate: { kind: 'count', min: null, max: null } })
                    },
                  ),
                  rateMode === 'none' ? null : h('span', { style: S.editLabel }, t('rules_rate_min_label')),
                  rateMode === 'none'
                    ? null
                    : h('input', {
                        type: 'number',
                        min: 0,
                        style: Object.assign({}, S.smallInput, { width: 64 }),
                        value: minValue,
                        onChange: function (event) {
                          var raw = event.target.value.trim()
                          patchRule(rule.id, {
                            rate: Object.assign({}, rate, { min: raw === '' ? null : Number(raw) }),
                          })
                        },
                      }),
                  rateMode === 'none' ? null : h('span', { style: S.editLabel }, '~'),
                  rateMode === 'none' ? null : h('span', { style: S.editLabel }, t('rules_rate_max_label')),
                  rateMode === 'none'
                    ? null
                    : h('input', {
                        type: 'number',
                        min: 0,
                        style: Object.assign({}, S.smallInput, { width: 64 }),
                        value: maxValue,
                        placeholder: rateMode === 'percent' ? '100' : '∞',
                        onChange: function (event) {
                          var raw = event.target.value.trim()
                          patchRule(rule.id, {
                            rate: Object.assign({}, rate, { max: raw === '' ? null : Number(raw) }),
                          })
                        },
                      }),
                ),
                rateMode === 'none' ? null : h('p', { style: S.ruleHint }, t('rules_rate_hint')),
                h(
                  'div',
                  { style: S.editRow },
                  h('span', { style: S.editLabel }, t('rules_hint_label')),
                  h('input', {
                    style: Object.assign({}, S.smallInput, { flex: 1, minWidth: 220 }),
                    value: rule.hint || '',
                    placeholder: t('rules_hint_placeholder'),
                    onChange: function (event) {
                      patchRule(rule.id, { hint: event.target.value })
                    },
                  }),
                ),
                h(
                  'div',
                  { style: S.editRow },
                  h('span', { style: S.editLabel }, t('rules_exclude')),
                  h('textarea', {
                    style: S.wordArea,
                    placeholder: t('rules_exclude_hint'),
                    value: (rule.exclude || []).join('\n'),
                    onChange: function (event) {
                      var rows = event.target.value.split('\n')
                      patchRule(rule.id, {
                        exclude: rows.filter(function (word, idx) {
                          return word.trim() !== '' || idx === rows.length - 1
                        }),
                      })
                    },
                  }),
                ),
              )
            : null

          return h(
            'div',
            { style: S.editBox },
            head,
            h('p', { style: S.ruleHint }, t('rules_tag_hint')),
            notice ? h('p', { style: S.noticeBox }, notice) : null,
            moreSettings,
            h('p', { style: S.ruleHint }, t('rules_workspace_hint')),
            h(
              'div',
              { style: S.workspace },
              workspaceBody(),
            ),
            h(
              'div',
              { style: S.addRow },
              h('button', { style: S.miniBtn, onClick: function () { appendToken({ kind: 'term', setting: blankSetting() }) } }, t('rules_add_term')),
              h('button', { style: S.miniBtn, onClick: function () { appendToken({ kind: 'join', type: 'and' }) } }, t('rules_add_and')),
              h('button', { style: S.miniBtn, onClick: function () { appendToken({ kind: 'join', type: 'or' }) } }, t('rules_add_or')),
              h('button', { style: S.miniBtn, onClick: function () { appendToken({ kind: 'paren' }) } }, t('rules_add_paren')),
              h('button', { style: S.miniBtn, onClick: function () { appendToken({ kind: 'close' }) } }, t('rules_add_close')),
            ),
            h(
              'div',
              { style: S.editRow },
              h('button', { style: S.btnPrimary, onClick: stageRule }, t('rules_stage')),
              h('button', { style: S.btn, onClick: cancelEdit }, t('rules_cancel')),
              h('button', { style: S.dangerBtn, onClick: function () { removeRule(rule.id) } }, t('rules_delete_rule')),
            ),
            renderTermModal(),
            renderItemModal(),
          )
        }
        var probeBox = h(
          'div',
          { style: S.probeBox },
          h('p', { style: S.sub }, t('rules_probe_hint')),
          h('textarea', {
            style: S.probeInput,
            value: probe,
            onChange: function (event) {
              setProbe(event.target.value)
            },
          }),
          h(
            'div',
            { style: S.probeRow },
            h(
              'button',
              { style: S.btnPrimary, onClick: run, disabled: tried.busy },
              tried.busy ? t('rules_probe_running') : t('rules_probe_btn'),
            ),
            tried.summary ? h('span', { style: S.ok }, tried.summary) : null,
            tried.error ? h('span', { style: S.err }, tried.error) : null,
          ),
          tried.hits.length > 0
            ? h(
                'div',
                {},
                tried.hits.map(function (hit) {
                  return h(
                    'div',
                    { key: hit.id, style: S.hitRow },
                    h(
                      'span',
                      { style: hit.severity === 'red' ? S.sevRed : S.sevYellow },
                      hit.severity === 'red' ? t('rules_sev_red') : t('rules_sev_yellow'),
                    ),
                    h('span', {}, hit.label),
                    h('span', { style: S.ruleRate }, '×' + hit.count),
                  )
                }),
              )
            : null,
        )

        var list = rules.map(function (rule) {
          var parts = []
          exprTokens(rule.expr).forEach(function (token, index) {
            var key = rule.id + '-' + index
            if (token.kind === 'chip') parts.push(h('span', { key: key, style: S.chip }, token.text))
            else if (token.kind === 'gap') parts.push(h('span', { key: key, style: S.chipGap }, token.text))
            else parts.push(h('span', { key: key, style: S.arrow }, token.text))
          })
          return h(
            'div',
            { key: rule.id, style: S.ruleCard },
            h(
              'div',
              { style: S.ruleHead },
              h('span', { style: rule.severity === 'red' ? S.sevRed : S.sevYellow },
                rule.severity === 'red' ? t('rules_sev_red') : t('rules_sev_yellow')),
              h('span', { style: S.ruleName }, rule.tag || rule.name || t('rules_new_name')),
              rule.native
                ? h('span', { style: Object.assign({}, S.ruleRate, { marginLeft: 'auto' }), title: t('rules_native_hint') }, t('rules_native'))
                : h(
                    'button',
                    {
                      style: Object.assign({}, S.miniBtn, { marginLeft: 'auto' }),
                      onClick: function () {
                        openEdit(rule)
                      },
                    },
                    t('rules_edit'),
                  ),
            ),
            h('div', { style: S.chain }, parts),
            h('p', { style: S.ruleDesc }, describeRule(rule)),
            rule.hint ? h('p', { style: S.noteText }, rule.hint) : null,
          )
        })

        var headText =
          status === 'ready'
            ? fill(t('rules_count'), 'n', rules.length) +
              ' · ' +
              (check && check.ok ? t('rules_check_ok') : fill(t('rules_check_bad'), 'n', (check && check.errors ? check.errors.length : 0)))
            : status === 'loading'
              ? t('rules_loading')
              : fill(t('rules_failed'), 'msg', error)

        return h(
          'div',
          {},
          h(
            'div',
            { style: S.card },
            h(
              'div',
              { style: S.topRow },
              h('h2', { style: S.title }, t('rules_title')),
              h(
                'button',
                { style: S.btnPrimary, onClick: addRule, disabled: status !== 'ready' },
                t('rules_new'),
              ),
            ),
            h('p', { style: S.sub }, t('rules_intro')),
            h('p', { style: status === 'failed' ? S.err : S.meta }, headText),
            notice ? h('p', { style: S.noticeBox }, notice) : null,
          ),
          status === 'ready' ? probeBox : null,
          status === 'ready' ? h('div', { style: S.ruleList }, list) : null,
          status === 'ready' && editingId && findRule(editingId)
            ? h(
                'div',
                {
                  style: S.modalMask,
                  onClick: function (event) {
                    if (event.target === event.currentTarget) stageRule()
                  },
                },
                h(
                  'div',
                  { style: S.modalBox },
                  h(
                    'div',
                    { style: S.modalHead },
                    h('h3', { style: S.title }, backup ? t('rules_modal_edit') : t('rules_modal_new')),
                    h('button', { style: S.miniBtn, onClick: cancelEdit, title: t('rules_close') }, '×'),
                  ),
                  renderEditor(findRule(editingId)),
                ),
              )
            : null,
          preview
            ? h(
                'div',
                {
                  style: S.modalMask,
                  onClick: function (event) {
                    if (event.target === event.currentTarget) setPreview(null)
                  },
                },
                h(
                  'div',
                  { style: S.modalBox },
                  h(
                    'div',
                    { style: S.modalHead },
                    h('h3', { style: S.title }, t('rules_preview_title')),
                    h('button', { style: S.miniBtn, onClick: function () { setPreview(null) } }, '×'),
                  ),
                  h('p', { style: S.ruleHint }, t('rules_preview_hint')),
                  preview.error
                    ? h('p', {
                        style: Object.assign({}, S.ruleHint, { color: 'var(--dsw-alias-status-danger, #d33)' }),
                      }, fill(t(preview.errorKind === 'apply' ? 'rules_apply_failed' : 'rules_preview_failed'), 'msg', preview.error))
                    : null,
                  preview.loading ? h('p', { style: S.ruleHint }, '…') : null,
                  preview.text != null
                    ? h('textarea', {
                        style: Object.assign({}, S.editor, { minHeight: 260 }),
                        value: preview.text,
                        readOnly: true,
                      })
                    : null,
                  h(
                    'div',
                    { style: S.editRow },
                    h(
                      'button',
                      { style: S.btnPrimary, onClick: applyPreview, disabled: preview.applying },
                      t('rules_apply'),
                    ),
                  ),
                ),
              )
            : null,
          status === 'ready'
            ? h(
                'div',
                { style: S.footer },
                h(
                  'button',
                  { style: S.btnPrimary, onClick: saveAll, disabled: busy || !dirty },
                  busy ? t('rules_saving') : t('rules_save'),
                ),
                h('button', { style: S.btn, onClick: resetAll, disabled: busy }, t('rules_reset')),
                h(
                  'button',
                  { style: S.btn, onClick: clearAll, disabled: busy || rules.length === 0 },
                  t('rules_clear_all'),
                ),
                h('button', { style: S.btn, onClick: openPreview, disabled: busy }, t('rules_preview')),
                dirty ? h('span', { style: S.ruleRate }, t('rules_dirty')) : null,
              )
            : null,
        )
      }
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh: zh, en: en }), 'dsh-become-human: dictionaries')
      var t = ctx.locale.bind(NS)

      var ThoughtflowEditor = createThoughtflowEditor(t)
      var ReminderEditor = createReminderEditor(t)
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
      var RulesPanel = createRulesPanel(t)

      function Page() {
        var tabState = React.useState('settings')
        var tab = tabState[0]
        var setTab = tabState[1]

        var tabBtn = function (key, label) {
          return h(
            'button',
            { key: key, style: tab === key ? S.tabActive : S.tab, onClick: function () { setTab(key) } },
            label,
          )
        }

        var body =
          tab === 'rules'
            ? h(RulesPanel, {})
            : h(
                'div',
                { style: S.stack },
                h(StatsCard, {}),
                h(ConfigCard, {}),
                h(WorkspaceCard, {}),
                h(ThoughtflowEditor, {}),
                h(ReminderEditor, {}),
                h(PromptEditor, {}),
              )

        return h(
          'div',
          { style: S.wrap },
          h('div', { style: S.tabs }, tabBtn('settings', t('tab_settings')), tabBtn('rules', t('tab_rules'))),
          body,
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
            id: 'dsh-become-human-stats',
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


