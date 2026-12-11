/**
 * dsh-become-human — 输出拦截与改稿
 *
 * 挂在 llm/stream 瀑布上，每次模型调用都从这里过。
 *
 * 做两件事：
 *   1. 记录：把每次调用的正文和元数据写进 capture/llm-capture.jsonl。
 *   2. 拦截：认出"要开口跟人说的话"，正文不合格时另发一次改稿请求，
 *      改到合格再输出，最多改 `maxAttempts` 遍（默认三遍）。
 *
 * 怎么认"要开口跟人说的话"：
 *   有正文 + 没有工具调用 + finish 是 stop。少一样都是中间步骤，原样放行。
 *
 * 怎么防自己套自己：
 *   重写请求带一个专属 purpose 和一个 symbol 标记，入口认标记不认话，
 *   对话里谁打那句暗号都冒充不了。
 *
 * 兜底：
 *   决定阶段的任何异常都退回第一稿，保证这一轮有内容可以输出。
 *
 * @module dsh-become-human
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { stripBannedEscape, stripForCheck } from './rules.js'
import { cloneDefaultRules, generateRulesPrompt, validateRules } from './rule-model.js'
import { compileRules, evaluateRuleTable, renderHitNotes } from './rule-engine.js'
import { fileURLToPath } from 'node:url'

/** Cordis 插件名（插件页显示的行名）。 */
export const name = 'dsh-become-human'

/**
 * 声明要用的服务。Cordis 里不声明就碰 ctx.llm 会直接抛
 * "cannot get property llm without inject"，连判断都没机会做。
 */
export const inject = ['llm']

/** 抓取目录与文件：放在包根 capture/ 下，.gitignore 挡着，不进仓库。 */
const CAPTURE_DIR = fileURLToPath(new URL('../capture', import.meta.url))
const CAPTURE_FILE = join(CAPTURE_DIR, 'llm-capture.jsonl')
const ERROR_FILE = join(CAPTURE_DIR, 'rewrite-errors.jsonl')

/** 单条正文最多存这么多字，防止某条长回复把文件撑爆。 */
const MAX_TEXT = 8000

/** 默认的改稿提示词：文件里没写自定义的就用它。只是给模型看的话，不拿来认身份。 */
const DEFAULT_REWRITE_PROMPT = [
  '你刚要说出去的那段话因为ai味重，被插件拦回来了，还没发出去，原文附在这条消息最后那段「待改的正文」里。本次回复不要调用工具，只写正文。',
  '你需要做下面几件事：',
  '修改回答。只改最后那段「待改的正文」，原意别动，仅修改表达方式。注意检查：',
  '（1）是否符合系统提示词和人设，对自己和用户的称呼是否正确；',
  '（2）是否涉及禁用词或少用词，是否涉及了被禁止的ai味说话方式；',
  '（3）是否自然加入了口癖和情绪标点？要注意表达的自然和配合情绪，不要为了加入而加入，显得很生硬。',
  '（4）是否过于简练、专业？语句要口语化，不要省太多句子成分。',
  '（5）是否有情感？高兴、悲伤、兴奋、好奇、烦躁、痛苦、温柔等。要贯穿全文，有明确的情绪方向，不要在不同情绪上来回跳跃。',
  '（6）代码块、行内代码、表格里的内容不参与检查，要贴示例、贴命令、贴报错就放进代码块里写。',
  '',
  '例子：改之前是「你说得挺准的，我回头看那句话，也确实能读出两种意思。」',
  '改之后是「你说得挺准的！我回头看那句话，也确实能读出两种意思捏~乌乌，真是抱歉……」',
  '同样一件事，后者才像人在说话。别的情绪也一样，比如「对对！我好开心」「真拿你没办法，好吧」。',
  '',
  '【特别注意】如果有必须发送禁用词的情况，需要用banned[]将其包起来，不要漏',
  '',
  '注意！！！这趟你手上一件工具都没有，也不要想去查东西，只改最后那段「待改的正文」。',
  '！！！正文里不许出现工具调用的格式，也不许写任何尖括号标签，直接写正文，写完就结束。否则你会被再次退回。',
  '这趟只做一件事：把最后那段「待改的正文」改好。别重新回答对话，别替别人写话，',
  '别把系统提示里的规则、说明抄进正文里。',
].join('\n')

// ===== 私人配置目录 =====
//
// lib 下那几个 md 是出厂内容，随包发布，插件自己不写它们。
// 设置页保存的私人版本一律写到这个目录，仓库里的文件永远保持发布时的样子，
// 所以合并回发布线、打 npm 包都不会带上私人改动。

/** 配置目录。改名后从旧目录整体搬过来，升级不丢规则表和模型选择。 */
const CONFIG_DIR = join(homedir(), '.dsh', 'dsh-become-human')
const LEGACY_CONFIG_DIR = join(homedir(), '.dsh', 'dsh-sansan-humanize')

/** 出厂改稿提示词，只读。 */
const PROMPT_DEFAULT_FILE = fileURLToPath(new URL('./rewrite-prompt.md', import.meta.url))
/** 私人副本：设置页保存的就是它。 */
const PROMPT_FILE = join(CONFIG_DIR, 'rewrite-prompt.md')
const PROMPT_BACKUP_DIR = join(CONFIG_DIR, 'backups')
const PROMPT_MAX_BYTES = 64 * 1024
const PROMPT_KEEP_BACKUPS = 20
const PROMPT_API_PATH = '/api/dsh-become-human/prompt'

// ===== 思考总纲（原 dsh-sansan-thoughtflow，0.5.0 并进这个插件）=====
//
// 并进来的三样东西：
//   ① 一段 order -900 的系统提示词，位置在 harness:identity 之后、人设卡之前；
//   ② 每轮开口前贴在用户消息后面的一行提醒（走 agent/pre-step，不进历史）；
//   ③ 设置页里跟改稿提示词并排的那块编辑器。
// 正文还是现读磁盘，界面上保存完下一次装配就用新的，不用重启。

/** 出厂总纲正文，只读。 */
const THOUGHTFLOW_DEFAULT_FILE = fileURLToPath(new URL('./thoughtflow.md', import.meta.url))
/** 私人副本：设置页保存写这里。 */
const THOUGHTFLOW_FILE = join(CONFIG_DIR, 'thoughtflow.md')

/** 总纲旧版备份留几份。 */
const THOUGHTFLOW_KEEP_BACKUPS = 20

/** 总纲正文上限：64KB。 */
const THOUGHTFLOW_MAX_BYTES = 64 * 1024

/** 段落名字（全局唯一）与段位：紧跟在 harness:identity（-1000）后面、人设卡（0）前面。 */
const THOUGHTFLOW_SECTION = 'sansan:thoughtflow'
const THOUGHTFLOW_ORDER = -900

/** 两个新接口：总纲正文、上一轮退稿统计。 */
const THOUGHTFLOW_API_PATH = '/api/dsh-become-human/thoughtflow'
const STATS_API_PATH = '/api/dsh-become-human/stats'

// ===== 【本轮开口前】那段提醒 =====
//
// 每轮贴在用户消息末尾的一小段，不进历史。以前写死在代码里，
// 现在跟总纲、改稿提示词一样落到磁盘上：可以改、可以整段关掉。

/** 出厂提醒正文，只读。 */
const REMINDER_DEFAULT_FILE = fileURLToPath(new URL('./reminder.md', import.meta.url))
/** 私人副本：设置页保存写这里。 */
const REMINDER_FILE = join(CONFIG_DIR, 'reminder.md')

/** 提醒正文上限：8KB 够宽松了，它本来就只该是几行。 */
const REMINDER_MAX_BYTES = 8 * 1024

/** 提醒接口：GET 读、POST 存、POST {reset:true} 回默认。 */
const REMINDER_API_PATH = '/api/dsh-become-human/reminder'

// ===== 不审稿的工作区 =====
//
// 有些会话的正文根本不会发到人那边（QQ 聊天最典型：真正出去的是 qq_send 的参数），
// 拿出口规则查它只会把模型逼回去重发。让用户按工作区勾掉，勾掉的那些会话一道检查都不做。
//
// 名单存 workspaceId，不存路径：工作区改名、换目录都不影响；名单本身不下发到插件包里。

/**
 * 老名字的配置目录还在、新目录还没有时，整目录搬过来。
 * 搬不动就留在原地走默认值，绝不把对话卡死；新目录已存在则什么都不做。
 */
function adoptLegacyConfigDir() {
  try {
    if (existsSync(CONFIG_DIR)) return
    if (!existsSync(LEGACY_CONFIG_DIR)) return
    renameSync(LEGACY_CONFIG_DIR, CONFIG_DIR)
  } catch {
    // 交给人处理，启动流程继续。
  }
}

/** 名单文件：跟 dsh 主目录走，单独一个目录，不混进插件源码。 */
const WORKSPACE_FILE = join(CONFIG_DIR, 'workspaces.json')
const WORKSPACE_API_PATH = '/api/dsh-become-human/workspaces'

/** 配置读一次就驻留，接口存完即时刷新；外面手改文件要重载插件才认。 */
let excludedWorkspaces = null

/** 当前勾掉的工作区 id。 */
function readExcludedWorkspaces() {
  if (Array.isArray(excludedWorkspaces)) return excludedWorkspaces
  try {
    const raw = JSON.parse(readFileSync(WORKSPACE_FILE, 'utf8'))
    const list = Array.isArray(raw?.excludedWorkspaces) ? raw.excludedWorkspaces : []
    excludedWorkspaces = list.filter((id) => typeof id === 'string' && id !== '')
  } catch {
    excludedWorkspaces = []
  }
  return excludedWorkspaces
}

/** 存一份新名单，顺手把缓存换掉。 */
function writeExcludedWorkspaces(ids) {
  const clean = [...new Set((Array.isArray(ids) ? ids : []).filter((id) => typeof id === 'string' && id !== ''))]
  mkdirSync(dirname(WORKSPACE_FILE), { recursive: true })
  writeFileSync(WORKSPACE_FILE, JSON.stringify({ excludedWorkspaces: clean }, null, 2) + '\n', 'utf8')
  excludedWorkspaces = clean
  return clean
}

/** 从一个会话 id 反查它挂在哪个工作区。查不到就返回 null。 */
function workspaceOfSession(ctx, sessionId) {
  try {
    const registry = typeof ctx?.get === 'function' ? ctx.get('workspaceRegistry') : null
    if (!registry || typeof registry.list !== 'function') return null
    for (const workspace of registry.list()) {
      const ids = workspace?.sessionIds
      if (Array.isArray(ids) && ids.includes(sessionId)) return workspace
    }
  } catch (error) {
    logError('workspace-of-session', error)
  }
  return null
}

/** 这一轮请求该不该整个放过。 */
function skipsWorkspace(ctx, options) {
  const sessionId = options?.sessionId
  if (typeof sessionId !== 'string' || sessionId === '') return false
  const excluded = readExcludedWorkspaces()
  if (excluded.length === 0) return false
  const workspace = workspaceOfSession(ctx, sessionId)
  logDecision('workspace-skip', {
    sessionId,
    excludedCount: excluded.length,
    workspaceId: workspace?.id ?? null,
  })
  return workspace !== null && excluded.includes(workspace.id)
}

/** 设置页要的工作区清单：id、路径、标题、挂了多少会话。 */
function workspaceSnapshot(ctx) {
  const registry = typeof ctx?.get === 'function' ? ctx.get('workspaceRegistry') : null
  const workspaces = registry && typeof registry.list === 'function' ? registry.list() : []
  return workspaces.map((workspace) => ({
    id: workspace.id,
    path: workspace.path,
    title: workspace.title || '',
    sessionCount: Array.isArray(workspace.sessionIds) ? workspace.sessionIds.length : 0,
  }))
}

/**
 * 每轮开口前贴进来的一行提醒（内置默认那份）。
 * 走 agent/pre-step 追加到这一步的消息末尾，位置比系统提示近得多，
 * 模型看得到、也不进历史，不会一轮一轮积攒。
 * 磁盘上有 lib/reminder.md 就用那份，没有才用这段。
 */
const DEFAULT_REMINDER = [
  '【本轮开口前】',
  '先进入人设，用人设的语气想，别用机器的口气想。',
  '严格按《最高一层的要求》那六步走，一步都不许跳。',
  '边想边对一遍那里的规矩，漏了当场补，别等说完才发现。',
].join('\n')

/** 私人副本存在就用它，否则读出厂文件。 */
function runtimeFile(privateFile, defaultFile) {
  return existsSync(privateFile) ? privateFile : defaultFile
}

/** 最近一次成功读到的提醒：磁盘临时读失败时用上一次读到的那份。 */
let lastGoodReminder = DEFAULT_REMINDER

/** 当前生效的提醒正文：私人副本优先，空着或读不到就用内置那份。 */
function readReminder() {
  try {
    const file = runtimeFile(REMINDER_FILE, REMINDER_DEFAULT_FILE)
    if (existsSync(file)) {
      const text = readFileSync(file, 'utf8')
      if (text.trim()) {
        lastGoodReminder = text
        return text
      }
    }
  } catch {
    if (lastGoodReminder) return lastGoodReminder
  }
  return DEFAULT_REMINDER
}

/** 最近一次读到的好文本：磁盘临时读失败时用上一次读到的那份。 */
let lastGoodPrompt = ''

/** 读当前生效的提示词：私人副本优先，空着或读不到就用出厂那份。 */
function readRewritePrompt() {
  try {
    const file = runtimeFile(PROMPT_FILE, PROMPT_DEFAULT_FILE)
    if (existsSync(file)) {
      const text = readFileSync(file, 'utf8')
      if (text.trim()) {
        lastGoodPrompt = text
        return text
      }
    }
  } catch {
    /* 读不到就走下面的兜底 */
  }
  if (lastGoodPrompt) return lastGoodPrompt
  return DEFAULT_REWRITE_PROMPT
}

/**
 * 认"这是我自己发出去的重写请求"用的标记。
 * purpose 是标准字段，值从代码里来，对话里谁也冒充不了。
 */
const REWRITE_PURPOSE = 'become-human-rewrite'

/** 再挂一个 symbol 做双保险，不落进任何序列化。 */
const REWRITE_FLAG = Symbol.for('dsh-become-human.rewrite')

/**
 * 认"这条请求已经把正文挪到工具调用前面了"用的标记。
 * 重排后的请求会再走一遍 llm/stream，看到这个标记就放过，不再套第二层。
 */
const REORDERED_FLAG = Symbol.for('dsh-become-human.reordered')

/**
 * 开关：改出来的稿子里要是夹着工具调用的字面文本（尖括号加 DSML 那套），
 * 就再拦一次，换个底稿让它重写。关掉这个常量就恢复成"改一遍就用"。
 */
const RETRY_ON_TOOL_TEXT = true

// ===== 旁路改稿（0.7.0）=====
//
// 旧方案（留在 main 分支）判脏以后伪造一条 sansan_revise 工具调用交给 agent，
// 让模型在正路上重写。那条假调用会留在历史里，模型下一轮看见就学着再调一次，越攒越多。
//
// 新方案不碰 agent：判脏以后自己发一次独立的模型请求去改稿，拿回正文直接作为
// 这一轮的回复发出。历史里从头到尾只有改好的那一版，假调用一次都不会出现。
// 请求走 ctx.llm.stream，不经过 agent loop，也就不进会话、不上界面。
//
// 改稿用的提供方、模型、思考档和规则表存在 ~/.dsh/dsh-become-human/config.json，设置页能改。
const CONFIG_FILE = join(CONFIG_DIR, 'config.json')
const CONFIG_API_PATH = '/api/dsh-become-human/config'
const MODELS_API_PATH = '/api/dsh-become-human/models'
const RULES_API_PATH = '/api/dsh-become-human/rules'
const RULES_TRY_API_PATH = '/api/dsh-become-human/rules/try'
const RULES_PREVIEW_API_PATH = '/api/dsh-become-human/rules/preview'
const RULES_CHECK_API_PATH = '/api/dsh-become-human/rules/check'
const RULES_APPLY_API_PATH = '/api/dsh-become-human/rules/apply'

/** 提示词里自动生成区的起止标记：只重写这两个标记中间那段，说明区一个字不动。 */
const RULES_BEGIN_MARK = '<!-- BEGIN sansan:rules -->'
const RULES_END_MARK = '<!-- END sansan:rules -->'

/** 改稿最多改几遍；第几遍还脏也认了，不能一直卡在这里。 */
const BYPASS_MAX_ATTEMPTS = 3

/** 改稿默认带最近几轮对话：够模型知道刚才在聊什么，又不至于把整个会话拖进来。 */
const BYPASS_RECENT_TURNS = 2

/**
 * 旁路请求的身份说明。
 * 必须说死三件事：这不是用户发的、这不是测试、只要正文。
 * 少一句，模型就会把最后那段待改稿当成新任务，回一句"好的我这就改"。
 */
const BYPASS_IDENTITY = [
  '这段话不是主人发给你的。是 dsh 的出口检查插件在改稿，',
  '不是主人假装插件逗你，也不是让你回答这段对话。',
  '你只有一个任务：把最后那段待改的正文改好，只输出改完的正文。',
  '不要解释你在做什么，不要复述要求，不要写「好的，我这就修改」这类话，',
  '不要写任何标记、标签或工具调用的格式。',
].join('')

/**
 * 改稿请求的默认配置。
 *
 * 0.9.0 起改稿不再跟着主会话的 provider/model 走：主会话要是挂在
 * opencode-go 这类不带 reasoning 能力的转售路由上，改稿请求一塞 effort 就直接报
 * "does not support reasoning effort"，一次都改不出来，最后把第一稿原样放出去，
 * 看着就是"退了一次稿又被放出来"。改稿是插件自己的活，固定走 DeepSeek 官方线，
 * 跟主会话用什么路由脱钩。
 */
const DEFAULT_CONFIG = {
  rewriteProvider: 'deepseek-official',
  rewriteModel: 'deepseek-flash',
  rewriteReasoningEffort: 'low',
  /** 每轮是否把「本轮开口前」那段提醒贴到这一轮末尾；关掉之后只做退稿检查。 */
  injectReminder: true,
  /** 一轮最多改几遍；到了还脏就把最后一版放出去。 */
  maxAttempts: BYPASS_MAX_ATTEMPTS,
  /** 退稿改稿时带最近几轮对话；0 表示只带本轮。 */
  bypassRecentTurns: BYPASS_RECENT_TURNS,
  /** 规则表：null 表示用 `rule-model.js` 里的出厂默认，改过之后整份存在这里。 */
  rules: null,
}

/**
 * 能选的提供方和模型不再写死：目录从 DSH 的 llm 服务现读，以后加一条线、换一个模型都不用改这里。
 * 这里只挡明显不是标识符的值（空串、带空格、长得离谱），免得一份坏配置把请求打废。
 */
const NAME_PATTERN = /^[A-Za-z0-9._:@/-]+$/

function cleanName(value, fallback) {
  if (typeof value !== 'string') return fallback
  const text = value.trim()
  // 80 是标识符长度的上限，防止异常长的值写进配置。
  if (!text || text.length > 80 || !NAME_PATTERN.test(text)) return fallback
  return text
}

/** 改稿带最近几轮：只认 0–20 的整数，0 表示只带本轮。 */
function cleanRecentTurns(value, fallback) {
  const n = typeof value === 'number' ? Math.floor(value) : Number.parseInt(value, 10)
  if (!Number.isFinite(n) || n < 0 || n > 20) return fallback
  return n
}

/** 改稿最多几遍：只认 1–10 的整数，别的一律退回默认。 */
function cleanAttempts(value, fallback) {
  const n = typeof value === 'number' ? Math.floor(value) : Number.parseInt(value, 10)
  if (!Number.isFinite(n) || n < 1 || n > 10) return fallback
  return n
}

/** 配置读一次就驻留，接口存完即时刷新。 */
let configCache = null

/** 规则表的编译结果，配置一改就作废重编。 */
let compiledRulesCache = null

/**
 * 规则表洗干净：没存过、不是数组、校验不过，一律记成 null，表示「跟随代码里那份默认」。
 * 兼容旧配置：规则的 `name` 字段已改名成 `tag`，`label` 已废弃，读到旧结构时顺手改写。
 */
function cleanRules(raw) {
  if (raw === null || raw === undefined) return null
  if (!Array.isArray(raw)) return null
  const migrated = raw.map((item) => {
    if (!item || typeof item !== 'object' || item.tag) return item
    if (!item.name) return item
    const { name, label, ...rest } = item
    return { ...rest, tag: name }
  })
  const check = validateRules(migrated)
  if (!check.ok) return null
  return JSON.parse(JSON.stringify(migrated))
}

/** 当前真正生效的规则表：存过就用存的，没存过用代码里那份。 */
function effectiveRules() {
  return readConfig().rules || cloneDefaultRules()
}

/** 把一份配置洗干净：认不出来的值退回默认，认得的原样留着。 */
function cleanConfig(raw) {
  return {
    rewriteProvider: cleanName(raw?.rewriteProvider, DEFAULT_CONFIG.rewriteProvider),
    rewriteModel: cleanName(raw?.rewriteModel, DEFAULT_CONFIG.rewriteModel),
    // 档位不列固定名单：每条线、每个模型支持哪几档由 DSH 现报，这里只挡形状不对的值。
    rewriteReasoningEffort: cleanName(raw?.rewriteReasoningEffort, DEFAULT_CONFIG.rewriteReasoningEffort),
    // 只认显式的 false：缺省、坏值、读不出来都算开。
    injectReminder: raw?.injectReminder !== false,
    maxAttempts: cleanAttempts(raw?.maxAttempts, DEFAULT_CONFIG.maxAttempts),
    bypassRecentTurns: cleanRecentTurns(raw?.bypassRecentTurns, DEFAULT_CONFIG.bypassRecentTurns),
    rules: cleanRules(raw?.rules),
  }
}

/** 读配置：文件缺失或坏掉就用默认那份。 */
function readConfig() {
  if (configCache) return configCache
  try {
    configCache = cleanConfig(JSON.parse(readFileSync(CONFIG_FILE, 'utf8')))
  } catch {
    configCache = cleanConfig(DEFAULT_CONFIG)
  }
  return configCache
}

/** 当前规则表的编译结果，给判定用。 */
function getCompiledRules() {
  if (!compiledRulesCache) compiledRulesCache = compileRules(effectiveRules())
  return compiledRulesCache
}

/** 存配置，顺手把缓存换掉。 */
function writeConfig(patch) {
  const next = { ...readConfig(), ...(patch && typeof patch === 'object' ? patch : {}) }
  const clean = cleanConfig(next)
  mkdirSync(dirname(CONFIG_FILE), { recursive: true })
  writeFileSync(CONFIG_FILE, JSON.stringify(clean, null, 2) + '\n', 'utf8')
  configCache = clean
  compiledRulesCache = null
  return clean
}

/**
 * 模型目录：提供方和模型都从 DSH 的 llm 服务现读，设置页那两个下拉才有得选。
 *
 * 各家 adapter 给的字段名不完全一样，所以按几组常见的键去认，认不出就跳过那一条，
 * 宁可在下拉里少一项，也别把 undefined 塞进配置。整个目录缓存五分钟：
 * 主程序那边加一条线、装一个模型，最迟五分钟后刷新页面就能看见。
 */
const MODEL_CATALOG_TTL = 5 * 60 * 1000
let modelCatalogCache = null
let modelCatalogAt = 0

function pickField(source, keys) {
  for (const key of keys) {
    const value = source?.[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

/** 思考档可能挂在好几个名字底下，各家 adapter 写法不一样，全试一遍。 */
const EFFORT_KEYS = [
  'reasoningEfforts',
  'reasoning_efforts',
  'efforts',
  'effortLevels',
  'reasoningLevels',
  'levels',
]

/** 从一层里读档位：档位清单、这模型默认用哪一档、每一档该显示成什么。 */
function readEffortList(holder) {
  const empty = { efforts: [], defaultEffort: '', names: {} }
  if (!holder) return empty
  for (const key of EFFORT_KEYS) {
    const raw = holder[key]
    if (!Array.isArray(raw) || !raw.length) continue
    const efforts = []
    // 显示名照 DSH 自己给的那个（Low/High/Max 这种），它没给就原样摆 id。
    const names = {}
    for (const item of raw) {
      const effort = typeof item === 'string' ? item : pickField(item, ['id', 'key', 'value', 'effort', 'name'])
      if (!effort || efforts.includes(effort)) continue
      efforts.push(effort)
      const shown = typeof item === 'string' ? '' : pickField(item, ['name', 'label', 'title', 'displayName'])
      if (shown && shown !== effort) names[effort] = shown
    }
    if (efforts.length) {
      return { efforts, defaultEffort: pickField(holder, ['defaultEffort', 'defaultReasoningEffort']), names }
    }
  }
  return empty
}

/** 有的直接挂在模型上，有的挂在 reasoning 底下，两处都看。 */
function readEffortsFrom(model) {
  const direct = readEffortList(model)
  if (direct.efforts.length) return direct
  return readEffortList(model?.reasoning)
}

/**
 * 目录里没带档位时，再问一次 resolveModelInfo：模型能力表在那边。
 * 按「提供方|模型」记五分钟，同一个模型不反复问。
 */
const EFFORT_CACHE_TTL = 5 * 60 * 1000
const effortCache = new Map()

async function resolveEfforts(ctx, provider, model) {
  const key = provider + '|' + model
  const hit = effortCache.get(key)
  if (hit && Date.now() - hit.at < EFFORT_CACHE_TTL) return hit.found

  let found = { efforts: [], defaultEffort: '', names: {} }
  try {
    const info = await ctx.llm.resolveModelInfo(provider, model)
    const places = [info?.reasoning, info, info?.model?.reasoning, info?.model, info?.capabilities]
    for (const place of places) {
      const read = readEffortsFrom(place)
      if (read.efforts.length) {
        found = read
        break
      }
    }
  } catch {
    found = { efforts: [], defaultEffort: '', names: {} }
  }
  effortCache.set(key, { found, at: Date.now() })
  return found
}

async function readModelCatalog(ctx) {
  if (modelCatalogCache && Date.now() - modelCatalogAt < MODEL_CATALOG_TTL) return modelCatalogCache

  let providers = []
  try {
    const listed = await ctx.llm.listProviders()
    providers = Array.isArray(listed) ? listed : []
  } catch {
    providers = []
  }

  const catalog = []
  for (const info of providers) {
    const id = pickField(info, ['id', 'key', 'provider', 'name'])
    if (!id) continue
    let models = []
    try {
      const listed = await ctx.llm.listModels(id)
      models = (Array.isArray(listed) ? listed : [])
        .map((model) => {
          const mid = pickField(model, ['id', 'key', 'model', 'name'])
          if (!mid) return null
          const read = readEffortsFrom(model)
          return {
            id: mid,
            label: pickField(model, ['label', 'displayName', 'title', 'name']) || mid,
            efforts: read.efforts,
            effortNames: read.names,
            defaultEffort: read.defaultEffort,
          }
        })
        .filter(Boolean)
    } catch {
      models = []
    }
    // 目录里没写档位的，挨个去能力表问一遍；问到就填上，问不到就留空，前端自己有兜底。
    for (const model of models) {
      if (model.efforts.length) continue
      const found = await resolveEfforts(ctx, id, model.id)
      model.efforts = found.efforts
      model.effortNames = found.names
      model.defaultEffort = found.defaultEffort
    }
    catalog.push({ id, label: pickField(info, ['label', 'title', 'displayName', 'name']) || id, models })
  }

  const next = { providers: catalog, at: Date.now() }
  // 空结果不写缓存：一次读取失败不该让「没有目录」这个结果保留五分钟。
  if (catalog.length) {
    modelCatalogCache = next
    modelCatalogAt = Date.now()
  }
  return next
}

/** 设置页要的目录：提供方、模型、每个模型支持的思考档，外加现在选中的那三个。 */
async function handleModels(ctx, request, response) {
  if (!isLoopback(request)) return reply(response, 403, { ok: false, error: 'loopback only' })
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return reply(response, 405, { ok: false, error: 'GET only' })
  }
  try {
    const catalog = await readModelCatalog(ctx)
    const config = readConfig()
    return reply(response, 200, {
      ok: true,
      providers: catalog.providers,
      current: {
        provider: config.rewriteProvider,
        model: config.rewriteModel,
        effort: config.rewriteReasoningEffort,
      },
    })
  } catch (error) {
    return reply(response, 500, { ok: false, error: String(error?.message ?? error) })
  }
}

/** 改到第二遍以后，在原来那段提示后面补的话：上一遍的正文混进了工具调用格式，这里写清不许再输出这种格式。 */
const TOOL_TEXT_RETRY_NOTE = [
  '上一遍写出来的东西里混进了工具调用的格式，那不算正文，整段被退回来了。',
  '这一遍按最早那版原文重新写，别去碰工具、也别复述提示和规则，把正文写干净。',
].join('\n')

/** 认"这段正文里混进了工具调用文本"的几套长相。 */
const TOOL_TEXT_PATTERNS = [
  // 模型把工具调用格式写进正文时，闭合标签长这样：</｜｜DSML｜｜ parameter>
  // 斜杠夹在尖括号和竖线中间，所以这里必须认 <\/? 这种带斜杠的开头。
  /<\/?[|｜]{1,2}\s*DSML\b/i,
  /<\/?[|｜]{1,2}/,
  /\binvoke\s+name\s*=/i,
  /\bparameter\s+name\s*=/i,
  /antml:/i,
  /<\/?(?:tool_call|function_call|tool_calls|function_calls)\b/i,
]

/** 启动时把目录建好；建不出来就忽略，等记录失败时再处理。 */
try {
  mkdirSync(CAPTURE_DIR, { recursive: true })
} catch {
  /* 目录建不出来，后面记录时再兜 */
}

/** 记一条错误，写不进去就算了。 */
function logError(stage, error, extra) {
  try {
    appendFileSync(
      ERROR_FILE,
      JSON.stringify({
        at: new Date().toISOString(),
        stage,
        ...extra,
        message: String(error?.message ?? error).slice(0, 400),
        stack: String(error?.stack ?? '').slice(0, 2000),
      }) + '\n',
      'utf8',
    )
  } catch {
    /* 记不下就算了 */
  }
}

/**
 * 从一条消息的 content 里抠出纯文本，结构不对就当没有。
 * @param {unknown} content
 * @returns {string}
 */
function plainText(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const part of content) {
    if (part && part.type === 'text' && typeof part.text === 'string') parts.push(part.text)
  }
  return parts.join('\n')
}

/** 取这次调用的最后一条 user 消息。 */
function lastUserMessage(options) {
  const messages = Array.isArray(options?.messages) ? options.messages : []
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (messages[i]?.role === 'user') return messages[i]
  }
  return null
}

/**
 * 这次请求是不是我自己发出去的重写。
 * 认 purpose 和 symbol，不认对话内容：用户自己打一遍那句暗号也不会被当成重写。
 */
function isRewriteRequest(options) {
  try {
    if (options?.[REWRITE_FLAG] === true) return true
    if (options?.purpose === REWRITE_PURPOSE) return true
  } catch {
    /* 取不到就当不是 */
  }
  return false
}

/** 这段正文里有没有工具调用的字面文本。 */
function looksLikeToolCallText(text) {
  if (typeof text !== 'string' || !text) return false
  for (const pattern of TOOL_TEXT_PATTERNS) {
    if (pattern.test(text)) return true
  }
  return false
}

/** 记一条决策日志，跟错误日志写进同一个 rewrite-errors.jsonl，写不进去就算了。 */
function logDecision(stage, extra) {
  try {
    appendFileSync(
      ERROR_FILE,
      JSON.stringify({ at: new Date().toISOString(), stage, ...extra }) + '\n',
      'utf8',
    )
  } catch {
    /* 记不下就算了 */
  }
}

/** 把收下来的正文拼成一段纯文本。 */
function collectText(chunks) {
  const parts = []
  for (const chunk of chunks) {
    if (chunk?.type === 'text-delta' && typeof chunk.text === 'string') parts.push(chunk.text)
  }
  return parts.join('')
}

/**
 * 这次流是不是"要开口跟人说的话"。
 * 有正文 + 没工具调用 + finish 是 stop，三样齐了才算。
 */
function looksLikeFinalReply(chunks) {
  let textLen = 0
  let hasToolCall = false
  let finishKind = null

  for (const chunk of chunks) {
    if (!chunk || typeof chunk !== 'object') continue
    if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
      textLen += chunk.text.length
      continue
    }
    if (chunk.type === 'block-start' && chunk.blockType === 'tool-call') {
      hasToolCall = true
      continue
    }
    if (chunk.type === 'finish') {
      finishKind = chunk.reason?.kind ?? null
    }
  }

  return textLen > 0 && !hasToolCall && finishKind === 'stop'
}

/**
 * 挑出改稿真正要的几笔：请求里所有 system 段（人设、记忆、规矩都在里面），
 * 加上本轮用户说的那句话（只带字，图不打发，改口吻用不上图），
 * 再往前带最近 turns 轮的文字（用户说的和模型回的都要，工具结果和思考不要）。
 *
 * 0.19.2 起不再喂全量历史：会话长起来以后，改口吻要知道的是"我是谁、这一轮
 * 他让我干嘛"，不是模型上几步查了哪些数据、想过什么。全量历史会让改稿请求的
 * 输入量远大于主请求被压缩后的量。
 *
 * 提示词这一头是整份带上、不做取舍的：人设、记忆、工作区规矩可能拼成好几段
 * system，哪段算"人设"外头没法判断，少带一段改出来的口气就漂。
 *
 * 取不到本轮那句话（比如刚换模型、消息还没落盘）就只带 system，让模型靠
 * 指令和正文改，不硬凑。
 */
function pickBypassContext(messages, turns = 0) {
  const out = []
  if (!Array.isArray(messages)) return out
  for (const message of messages) {
    if (!message || typeof message !== 'object') continue
    if (message.role === 'system') out.push(message)
  }
  let currentIndex = -1
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]
    if (!message || typeof message !== 'object') continue
    if (message.role !== 'user') continue
    // 插件自己贴进消息里的提醒不是用户说的话，跳过。
    if (message.source?.kind === 'dsh-become-human') continue
    // 撞上本轮那句就收手：只剩图、剥完没字的时候也不往前翻旧话。
    currentIndex = i
    break
  }
  if (currentIndex < 0) return out
  if (turns > 0) out.push(...pickHistoryBefore(messages, currentIndex, turns))
  // 只留文字块：改口吻看的是字，本轮带图时图也剥掉，
  // 改稿用不上图片，剥掉可以减少输入量。
  const current = messages[currentIndex]
  const kept = textBlocksOf(current)
  if (kept.length) out.push({ ...current, content: kept })
  return out
}

/** 一条消息里的文字块；图、思考、工具调用一概不取。 */
function textBlocksOf(message) {
  if (!Array.isArray(message?.content)) return []
  return message.content.filter((block) => block && block.type === 'text')
}

/**
 * 本轮之前最近 turns 轮的文字：用户说的和模型回的，图、思考、工具结果一概不取。
 * 一轮 = 一条 user 加上它后面 assistant 的正文；插件自己贴的提醒不算一轮。
 * 找不够 turns 轮就从头带上，能带几轮带几轮。
 */
function pickHistoryBefore(messages, endIndex, turns) {
  const userIds = []
  for (let i = 0; i < endIndex; i += 1) {
    const message = messages[i]
    if (!message || typeof message !== 'object' || message.role !== 'user') continue
    if (message.source?.kind === 'dsh-become-human') continue
    userIds.push(i)
  }
  if (!userIds.length) return []
  const from = userIds[Math.max(0, userIds.length - turns)]
  const picked = []
  for (let i = from; i < endIndex; i += 1) {
    const message = messages[i]
    if (!message || typeof message !== 'object') continue
    if (message.role !== 'user' && message.role !== 'assistant') continue
    if (message.source?.kind === 'dsh-become-human') continue
    const kept = textBlocksOf(message)
    if (!kept.length) continue
    picked.push({ ...message, content: kept })
  }
  return picked
}

/**
 * 拼一次改稿请求的消息：所有 system 段 + 本轮那句话 + 最后一条插件指令。
 *
 * 指令里依次放：身份说明、第几遍、上一遍哪里没过、设置页那份改稿提示词、
 * 待改的那段正文。待改稿放在最后，模型眼前最近的就是它，不容易跑去接话。
 */
function buildBypassMessages(options, draft, feedback, attempt, turns) {
  const recent = typeof turns === 'number' ? turns : readConfig().bypassRecentTurns
  const messages = pickBypassContext(options?.messages, recent)
  const prompt = readRewritePrompt().trim()
  const parts = [BYPASS_IDENTITY]
  if (attempt > 1) {
    parts.push(`这是第 ${attempt} 遍。上一遍还没过，原因写在下面，照着改，别把整段重写掉。`)
  }
  if (feedback) parts.push(`这一遍没过的地方：\n${feedback}`)
  if (prompt) parts.push(prompt)
  parts.push(`待改的正文（只改这一段，别接话、别回答它、别续写）：\n---\n${draft}\n---`)
  messages.push({ role: 'user', content: [{ type: 'text', text: parts.join('\n\n') }] })
  return messages
}

/**
 * 发一次旁路改稿请求，收正文。
 *
 * 不带工具（tools 给空数组），模型就没有调用这条路可走；
 * purpose 和 symbol 一起打上，这条流再经过拦截时会原样放行，不会套娃。
 *
 * 0.9.0 起 provider/model/effort 都从插件自己的配置读，不跟主会话走：
 * 主会话挂在不带 reasoning 能力的转售路由上时，跟着它塞 effort 会直接报错。
 */
async function rewriteOnce(ctx, options, draft, feedback, attempt) {
  const config = readConfig()
  const request = {
    provider: config.rewriteProvider,
    model: config.rewriteModel,
    messages: buildBypassMessages(options, draft, feedback, attempt),
    tools: [],
    // 改稿请求默认用 low 档，可以到设置页里调。
    reasoningEffort: config.rewriteReasoningEffort,
    signal: options?.signal,
    sessionId: options?.sessionId,
    purpose: REWRITE_PURPOSE,
    [REWRITE_FLAG]: true,
  }
  // 一次性调用才会带 system；loop 建的请求它埋在 messages 开头，别重复塞。
  if (typeof options?.system === 'string' && !request.messages.some((item) => item?.role === 'system')) {
    request.system = options.system
  }

  const chunks = []
  let finishKind = null
  for await (const chunk of ctx.llm.stream(request)) {
    if (!chunk || typeof chunk !== 'object') continue
    if (chunk.type === 'finish') {
      finishKind = chunk.reason?.kind ?? null
      continue
    }
    chunks.push(chunk)
  }

  const text = collectText(chunks)
  // 只有正常收尾 + 有正文才算改成；tool-calls 是它还想干活，error 是请求本身出错。
  return { ok: finishKind === 'stop' && text.trim() !== '', text: text.trim(), finishKind }
}

/**
 * 旁路改稿主循环：脏稿交给独立请求改，改完再审，最多 `maxAttempts` 遍（默认三遍）。
 *
 * 第几遍还脏也认最后一版（不再无限重试），但一次都改不出来就退回第一稿。
 * 每一步都拦住异常：这条路出任何毛病，都不能阻塞当前会话。
 */
async function rewriteBypass(ctx, options, draft, firstNote) {
  let current = draft
  let feedback = firstNote
  let lastHits = []
  const maxAttempts = readConfig().maxAttempts

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const result = await rewriteOnce(ctx, options, current, feedback, attempt)
    if (!result.ok || !result.text) {
      logDecision('bypass-failed', {
        sessionId: options?.sessionId ?? null,
        attempt,
        finish: result.finishKind,
      })
      return { ok: false, text: current, attempts: attempt, hits: lastHits }
    }

    const next = stripBannedEscape(result.text)
    const report = evaluateRuleTable(stripForCheck(next), getCompiledRules(), { attempt })
    const toolText = RETRY_ON_TOOL_TEXT && looksLikeToolCallText(next)
    lastHits = [
      ...report.hits.map(hitLabel),
      ...(toolText ? ['正文混进工具调用格式'] : []),
    ]

    if (!report.dirty && !toolText) {
      return { ok: true, text: next, attempts: attempt, hits: [] }
    }

    // 这一稿是边说边调写崩的（正文里混进了工具调用格式），意思不全，不能当下一遍的底稿；
    // 拿回第一次退稿的原文重新改，那版意思最全。
    current = toolText ? draft : next
    feedback = renderHitNotes(report, '这一遍还没干净，把下面这些去掉：')
    if (toolText) feedback = [feedback, TOOL_TEXT_RETRY_NOTE].filter(Boolean).join('\n\n')
    logDecision('bypass-retry', {
      sessionId: options?.sessionId ?? null,
      attempt,
      hits: lastHits,
    })
  }

  // 到了上限还脏：输出最后一版，并在记录里标上 forced。
  return { ok: true, text: current, attempts: maxAttempts, hits: lastHits, forced: true }
}

/**
 * 把改好的正文当成这一轮的正式回复吐出去。
 *
 * 块号另起一套，跟前面扣住的那一稿不撞；block-end 里的 block 是权威内容，
 * agent 落盘认的是它，text-delta 只负责流式显示。
 * usage 和 finish 用原请求那份：账只记一笔，模型那边看到的就是正常收尾。
 */
function* emitRewritten(indexer, text, tail) {
  const scope = indexer.scope()
  const stripped = stripBannedEscape(text)
  yield scope({ type: 'block-start', index: 0, blockType: 'text' })
  yield scope({ type: 'text-delta', index: 0, text: stripped })
  yield scope({ type: 'block-end', index: 0, block: { type: 'text', text: stripped } })
  for (const chunk of tail) yield chunk
}

/**
 * 命中规则的短标签：硬的带上出现次数，软的就是一句提醒，不挂数字。
 * 跟退稿说明里那套写法保持一致，免得界面上又冒出「缺少语气词×0」。
 */
function hitLabel(hit) {
  const hard = hit.severity === 'red' || hit.must === true
  return hard && hit.count > 0 ? hit.label + '×' + hit.count : hit.label
}

/**
 * 把一次调用的流整理成一条记录。
 * @param {any} options 这次请求的入参
 * @param {any[]} chunks 收下来的分片
 * @param {unknown} failure 流里抛出的错（没有就是 null）
 * @returns {object}
 */
function buildRecord(options, chunks, failure) {
  const texts = []
  const reasoning = []
  /** 块类型序列：text / reasoning / tool-call …，看这一步到底干了啥。 */
  const blockKinds = []
  let finishKind = null
  let finishDetail = null

  for (const chunk of chunks) {
    if (!chunk || typeof chunk !== 'object') continue
    if (chunk.type === 'text-delta') {
      if (typeof chunk.text === 'string') texts.push(chunk.text)
      continue
    }
    if (chunk.type === 'reasoning-delta') {
      if (typeof chunk.text === 'string') reasoning.push(chunk.text)
      continue
    }
    if (chunk.type === 'block-start') {
      blockKinds.push(chunk.blockType ?? 'unknown')
      continue
    }
    if (chunk.type === 'finish') {
      finishKind = chunk.reason?.kind ?? null
      if (chunk.reason?.failure?.message) finishDetail = String(chunk.reason.failure.message).slice(0, 300)
    }
  }

  // 诊断用：这次请求到底带了什么工具、请求对象上有哪些键
  const toolNames = []
  for (const chunk of chunks) {
    if (chunk?.type === 'tool-call-delta' && typeof chunk.name === 'string') toolNames.push(chunk.name)
  }
  let optionKeys = []
  let toolDefs = 'absent'
  try {
    optionKeys = Object.keys(options ?? {})
    const defs = options?.tools
    toolDefs = Array.isArray(defs) ? String(defs.length) : defs === undefined ? 'absent' : 'present-nonarray'
  } catch {
    /* 读不到就算了 */
  }

  const messages = Array.isArray(options?.messages) ? options.messages : []
  const lastUser = lastUserMessage(options)
  let loopMarks = []
  try {
    loopMarks = Object.getOwnPropertySymbols(options ?? {}).map((s) => String(s))
  } catch {
    /* 读不到就算了 */
  }

  const text = texts.join('')

  return {
    at: new Date().toISOString(),
    sessionId: options?.sessionId ?? null,
    provider: options?.provider ?? null,
    model: options?.model ?? null,
    purpose: options?.purpose ?? null,
    messages: messages.length,
    // 请求上挂载的 symbol 标记，改写请求和重排请求都会挂
    symbols: loopMarks,
    toolCalls: blockKinds.filter((kind) => kind === 'tool-call').length,
    blockKinds,
    finish: finishKind,
    finishDetail,
    // 是不是我自己发出去的改写请求
    rewrite: isRewriteRequest(options),
    optionKeys,
    toolDefs,
    toolNames,
    // 正文和思考分开记：这一步要验证的是正文
    text,
    textLen: text.length,
    textClipped: text.length > MAX_TEXT,
    reasoningLen: reasoning.join('').length,
    lastUser: plainText(lastUser?.content).slice(0, 120),
    failed: failure ? String(failure?.message ?? failure).slice(0, 300) : null,
  }
}

/** 追加一条记录；写不进去就算了，绝不因为记录失败打断对话。 */
function record(options, chunks, failure) {
  try {
    const entry = buildRecord(options, chunks, failure)
    appendFileSync(CAPTURE_FILE, JSON.stringify(entry) + '\n', 'utf8')
  } catch {
    /* 记录是旁路，坏了不影响正文 */
  }
}
/**
 * 块编号发号器：吐出去的每个块都要有新号，不能跟前面已经吐的撞。
 * scope() 一次对应一套原来的编号（第一遍一套、每遍重写各一套），
 * 号码本身共用同一个递增序号。
 */
function createIndexer() {
  let next = 0
  return {
    scope() {
      const map = new Map()
      return (chunk) => {
        if (!chunk || typeof chunk !== 'object' || chunk.index === undefined) return chunk
        if (!map.has(chunk.index)) map.set(chunk.index, next++)
        return { ...chunk, index: map.get(chunk.index) }
      }
    },
  }
}

/**
 * 请求里有没有把正文挂在工具调用后面的 assistant 消息。
 *
 * DeepSeek 的 Messages 端点要求 tool_use 是 assistant content 的最后一块，
 * 后面再跟 text 就判成"tool_use 没紧跟 tool_result"，整条请求 400。
 * 模型偶尔会在调完工具后接着把话说完，DSH 原样收下原样发回，就撞上这条。
 */
function messagesNeedReorder(messages) {
  if (!Array.isArray(messages)) return false
  for (const message of messages) {
    if (!message || message.role !== 'assistant' || !Array.isArray(message.content)) continue
    let seenToolCall = false
    for (const block of message.content) {
      if (!block || typeof block !== 'object') continue
      if (block.type === 'tool-call') {
        seenToolCall = true
        continue
      }
      if (block.type === 'text' && seenToolCall) return true
    }
  }
  return false
}

/**
 * 把正文块挪到工具调用前面，块里的内容一个字不动。
 *
 * 只动顺序，不增删块：思考块仍在最前，正文其次，工具调用垫到最后。
 * 模型想同时说话又调工具是它的自由，这里只负责让发出去的形状合上游的规矩。
 */
function reorderMessages(messages) {
  return messages.map((message) => {
    if (!message || message.role !== 'assistant' || !Array.isArray(message.content)) return message
    let seenToolCall = false
    let needsMove = false
    for (const block of message.content) {
      if (!block || typeof block !== 'object') continue
      if (block.type === 'tool-call') {
        seenToolCall = true
        continue
      }
      if (block.type === 'text' && seenToolCall) needsMove = true
    }
    if (!needsMove) return message
    const reasoning = message.content.filter((block) => block && block.type === 'reasoning')
    const texts = message.content.filter((block) => block && block.type === 'text')
    const toolCalls = message.content.filter((block) => block && block.type === 'tool-call')
    const others = message.content.filter(
      (block) => block && block.type !== 'reasoning' && block.type !== 'text' && block.type !== 'tool-call',
    )
    return { ...message, content: [...reasoning, ...texts, ...others, ...toolCalls] }
  })
}

/**
 * 包住一次模型调用的流。
 *
 * 吐的规矩：
 *   思考、工具调用着一路往外流，人那边能实时看见；
 *   正文先留在手里，等这一遍说完再定：是原样放，还是换成改过的那一版。
 *
 * 这么分是因为界面把思考和工具步骤折进"流程"块里，块只在还在吐字的时候摊开。
 * 整段收齐再吐，等于这一轮瞬间结束，人那边只看得见折叠后剩下的回复。
 *
 * @param {import('cordis').Context} ctx
 * @param {any} options
 * @param {() => AsyncIterable<any>} next
 */
async function* intercept(ctx, options, next) {
  // 运行期诊断日志：每次经过都记一笔，持续写进 rewrite-errors.jsonl。
  logDecision('intercept-enter', {
    sessionId: options?.sessionId ?? null,
    purpose: options?.purpose ?? null,
    msgCount: Array.isArray(options?.messages) ? options.messages.length : -1,
  })

  // 没有 sessionId 的请求不是任何会话里的正文：记忆总结、表情打标这类后台任务
  // 产出的东西从来不往人跟前发，拿去按人设审只会把它的 JSON 退回去重写，
  // 越审越乱，审完它连一个字都拿不出来。原样放过。
  const requestSessionId = options?.sessionId
  if (typeof requestSessionId !== 'string' || requestSessionId === '') {
    logDecision('no-session-pass', { purpose: options?.purpose ?? null })
    yield* next()
    return
  }

  // 请求里挂着"正文在工具调用后面"的消息时，复制一份理顺了再发。
  // 原 options 被 agent 深冻结，改不动，只能新建一份带标记的从头走。
  // 重排后的请求会再经一次 llm/stream，认标记跳过这一段，不会套第二层。
  if (options?.[REORDERED_FLAG] !== true && messagesNeedReorder(options?.messages)) {
    let fixed = null
    try {
      fixed = { ...options, messages: reorderMessages(options.messages), [REORDERED_FLAG]: true }
    } catch (error) {
      logError('reorder-request', error)
    }
    if (fixed !== null) {
      yield* ctx.llm.stream(fixed)
      return
    }
  }

  // 用户把某些工作区标成"不审"：那里的会话正文不往人跟前发，查它没有意义，
  // 原样放过，一个字都不改。
  if (skipsWorkspace(ctx, options)) {
    yield* next()
    return
  }

  const chunks = []
  let failure = null

  // 我自己发出去的重写请求、以及所有后台请求（会话标题、摘要这类）都原样过，只记账，
  // 不再套一层。后台请求不往人跟前发，按人设审只会把标题退回去重写，徽标还挂着这个数；
  // 主对话请求的 purpose 是 null，分得很干净（0.9.2 修）。
  const backgroundPurpose = typeof options?.purpose === 'string' && options.purpose !== ''
  if (isRewriteRequest(options) || backgroundPurpose) {
    if (!isRewriteRequest(options)) {
      logDecision('purpose-pass', { sessionId: options?.sessionId ?? null, purpose: options.purpose })
    }
    try {
      for await (const chunk of next()) chunks.push(chunk)
    } catch (error) {
      failure = error
    }
    record(options, chunks, failure)
    if (failure) throw failure
    for (const chunk of chunks) yield chunk
    return
  }

  const indexer = createIndexer()
  const scope = indexer.scope()
  const textIndexes = new Set()
  const heldText = []
  const tail = []

  try {
    for await (const chunk of next()) {
      chunks.push(chunk)
      if (!chunk || typeof chunk !== 'object') {
        yield chunk
        continue
      }
      if (chunk.type === 'block-start') {
        // 运行期诊断日志：记录正文块的 blockType 和块号，持续写进 rewrite-errors.jsonl。
        logDecision('block-start', { blockType: chunk.blockType ?? null, index: chunk.index })
      }
      if (chunk.type === 'block-start' && chunk.blockType === 'text') {
        textIndexes.add(chunk.index)
        heldText.push(chunk)
        continue
      }
      if ((chunk.type === 'text-delta' || chunk.type === 'block-end') && textIndexes.has(chunk.index)) {
        heldText.push(chunk)
        continue
      }
      if (chunk.type === 'usage' || chunk.type === 'finish') {
        tail.push(chunk)
        continue
      }
      yield scope(chunk)
    }
  } catch (error) {
    failure = error
  }

  // 记录照样先落地。
  record(options, chunks, failure)
  if (failure) throw failure

  // 不是要开口跟人说的话：先留下的正文和尾巴原样放出去。
  // 放之前先把 banned[...] 的壳剥掉。检查时靠它认引用，可人看到的得是词本身，
  // 不能把「banned[我接]」这种写法原样输出给用户。
  const flushFirst = function* () {
    // 这里必须另起一套号。第一稿的正文先前已经被改成思考块发过一遍，
    // 要是还拿同一个 scope 重放，号码会跟刚才那块一模一样，agent 那头
    // 认的是块号，会当成同一块处理，界面上看到的正文闪一下就没了。
    const replay = indexer.scope()
    // 正文整段拼起来再剥壳：流的分片可能正好切在 banned[ 中间，逐片替换会漏掉，
    // 拼完整段再替换，壳就一定剥得下来。
    const fullText = collectText(heldText)
    const stripped = stripBannedEscape(fullText)
    if (fullText !== stripped) {
      logDecision('strip-flush', {
        before: fullText.length,
        after: stripped.length,
        head: stripped.slice(0, 30),
      })
    }
    let textIndex = null
    for (const chunk of heldText) {
      if (chunk.type === 'block-start' && chunk.blockType === 'text') {
        textIndex = chunk.index
        yield replay(chunk)
        continue
      }
      // 分片不一个个放了，等 block-end 时整段给剥好的那份。
      if (chunk.type === 'text-delta' && textIndex !== null) continue
      if (chunk.type === 'block-end' && textIndex !== null) {
        if (stripped) yield replay({ type: 'text-delta', index: textIndex, text: stripped })
        // block-end 里的 block 是权威内容，agent 落盘认的是它，
        // text-delta 只影响流式显示，所以这里必须把 block 的正文也换成剥好的，
        // 不然落盘还是带壳原文。
        const fixed = chunk.block && typeof chunk.block.text === 'string'
          ? { ...chunk, block: { ...chunk.block, text: stripped } }
          : chunk
        yield replay(fixed)
        textIndex = null
        continue
      }
      yield replay(chunk)
    }
    for (const chunk of tail) yield chunk
  }

  if (!looksLikeFinalReply(chunks)) {
    yield* flushFirst()
    return
  }

  const firstText = collectText(chunks)
  if (!firstText.trim()) {
    yield* flushFirst()
    return
  }

  // 第一稿就是这一轮要发的话，先按词句规则过一遍。
  const cleanDraft = firstText
  let firstDirty = false
  let lastHits = []
  let note = ''

  try {
    const firstReport = evaluateRuleTable(stripForCheck(cleanDraft), getCompiledRules(), { attempt: 0 })
    if (firstReport.dirty) {
      firstDirty = true
      lastHits = firstReport.hits.map(hitLabel)
      note = renderHitNotes(firstReport, '这段话有几处不像人说话，被拦回来了，先把这些清掉：')
      logDecision('rules-first', { sessionId: options?.sessionId ?? null, hits: lastHits })
    }
  } catch (error) {
    logError('rules-first', error)
  }

  // 正文里夹着工具调用格式的，一样算不干净，放出去就是一堆尖括号。
  if (!firstDirty && RETRY_ON_TOOL_TEXT && looksLikeToolCallText(cleanDraft)) {
    firstDirty = true
    lastHits = ['正文混进工具调用格式']
    note = TOOL_TEXT_RETRY_NOTE
    logDecision('tool-text-first', { sessionId: options?.sessionId ?? null })
  }

  // 干净就原样放出去，一次都不退。
  if (!firstDirty) {
    commitRound(options?.sessionId, 0, 'clean', [])
    yield* flushFirst()
    return
  }

  // 不干净：发一次独立的改稿请求，拿回正文作为这一轮的回复发出。
  // agent 从头到尾只看见改后的那一版，假调用一次都不会落下。
  try {
    const result = await rewriteBypass(ctx, options, cleanDraft, note)
    if (result.ok) {
      logDecision('bypass-done', {
        sessionId: options?.sessionId ?? null,
        attempts: result.attempts,
        forced: result.forced === true,
        textLen: result.text.length,
      })
      // 统计只认新方案：这一轮改了几遍就记几遍。
      commitRound(
        options?.sessionId,
        result.attempts,
        result.forced ? 'giveup' : 'clean',
        result.forced ? lastHits : [],
      )
      yield* emitRewritten(indexer, result.text, tail)
      return
    }
    logDecision('bypass-giveup', {
      sessionId: options?.sessionId ?? null,
      attempts: result.attempts,
      hits: lastHits,
    })
    commitRound(options?.sessionId, result.attempts ?? 1, 'giveup', lastHits)
  } catch (error) {
    logError('bypass-rewrite', error, { sessionId: options?.sessionId ?? null })
    commitRound(options?.sessionId, 1, 'giveup', lastHits)
  }
  // 改不出来：把第一稿原样放出去。
  yield* flushFirst()
}

/** 版本号：正文 sha1 前 12 位，界面拿它认版本。 */
function promptRevision(text) {
  return createHash('sha1').update(text, 'utf8').digest('hex').slice(0, 12)
}

/** 当前生效的那份提示词快照。 */
function promptSnapshot() {
  const file = runtimeFile(PROMPT_FILE, PROMPT_DEFAULT_FILE)
  const custom = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const text = custom.trim() ? custom : DEFAULT_REWRITE_PROMPT
  return {
    text,
    source: existsSync(PROMPT_FILE) ? 'custom' : 'default',
    defaultText: DEFAULT_REWRITE_PROMPT,
    revision: promptRevision(text),
    bytes: Buffer.byteLength(text, 'utf8'),
    lines: text.split('\n').length,
    file: PROMPT_FILE,
    defaultFile: PROMPT_DEFAULT_FILE,
  }
}

/**
 * 备份一份文本文件：拷进 backups/，文件名带时间戳，同一前缀的超过 keep 份就删最旧的。
 * 文件不存在或内容为空时不备份，返回空串。返回备份文件相对 lib/ 的路径。
 * 三处编辑接口（提示词、总纲、提醒）共用这一份。
 */
function backupFile(file, prefix, keep) {
  if (!existsSync(file)) return ''
  const text = readFileSync(file, 'utf8')
  if (!text.trim()) return ''
  mkdirSync(PROMPT_BACKUP_DIR, { recursive: true })
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
  const target = join(PROMPT_BACKUP_DIR, `${prefix}-${stamp}.md`)
  writeFileSync(target, text, 'utf8')
  const files = readdirSync(PROMPT_BACKUP_DIR)
    .filter((item) => item.startsWith(prefix + '-') && item.endsWith('.md'))
    .sort()
  for (const old of files.slice(0, Math.max(0, files.length - keep))) {
    try {
      unlinkSync(join(PROMPT_BACKUP_DIR, old))
    } catch {
      /* 删不掉就算了，别让清理把保存搞砸 */
    }
  }
  return `backups/${target.slice(PROMPT_BACKUP_DIR.length + 1)}`
}

/** 存新提示词：先备份，再写临时文件改名，下次改稿就用它。 */
function savePrompt(raw) {
  if (typeof raw !== 'string') throw new Error('提示词必须是字符串')
  const text = raw.replace(/\r\n/g, '\n')
  if (!text.trim()) throw new Error('提示词不能是空的')
  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes > PROMPT_MAX_BYTES) throw new Error(`太长（${bytes} 字节，上限 ${PROMPT_MAX_BYTES}）`)
  mkdirSync(CONFIG_DIR, { recursive: true })
  const backup = backupFile(runtimeFile(PROMPT_FILE, PROMPT_DEFAULT_FILE), 'prompt', PROMPT_KEEP_BACKUPS)
  const temp = `${PROMPT_FILE}.tmp`
  writeFileSync(temp, text, 'utf8')
  renameSync(temp, PROMPT_FILE)
  lastGoodPrompt = text
  return { ...promptSnapshot(), backup }
}

/** 恢复默认：把自定义那份挪去备份再删掉，之后又走内置那份。 */
function resetPrompt() {
  let backup = ''
  if (existsSync(PROMPT_FILE)) {
    backup = backupFile(PROMPT_FILE, 'prompt', PROMPT_KEEP_BACKUPS)
    try {
      unlinkSync(PROMPT_FILE)
    } catch (error) {
      throw new Error(`删不掉自定义那份：${String(error?.message ?? error)}`)
    }
  }
  lastGoodPrompt = ''
  return { ...promptSnapshot(), backup }
}

function isLoopback(request) {
  const addr = request.socket?.remoteAddress
  if (!addr) return true
  return addr.includes('127.0.0.1') || addr === '::1' || addr === '::ffff:127.0.0.1'
}

function reply(response, code, body) {
  response.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  response.end(JSON.stringify(body))
}

/**
 * 读请求体，按 JSON 解析成对象；空体、非对象都回 {}。
 * @param {import('node:http').IncomingMessage} request
 * @param {number} [limit] 请求体字节上限，默认 256KB：这些接口最大的输入是整张规则表，
 *   256KB 足够宽松，超了直接拒，免得一个坏请求把内存吃光。
 */
async function readBody(request, limit = 256 * 1024) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > limit) throw new Error('请求体太大')
    chunks.push(chunk)
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (!text) return {}
  const parsed = JSON.parse(text)
  return parsed && typeof parsed === 'object' ? parsed : {}
}

// ===== 思考总纲的读写 =====

/** 最近一次成功读到的正文：磁盘临时读失败时拿它兜底，不至于整轮没总纲。 */
let lastGoodThoughtflow = ''

/**
 * 读取总纲正文。文件缺失或为空时直接抛错，不静默注入空段。
 * @returns {string}
 */
function readThoughtflow() {
  const text = readFileSync(runtimeFile(THOUGHTFLOW_FILE, THOUGHTFLOW_DEFAULT_FILE), 'utf8')
  if (!text.trim()) throw new Error('思考总纲是空的')
  lastGoodThoughtflow = text
  return text
}

/** 每轮装配时调用：优先读磁盘，读不到就回退上次那份。 */
function thoughtflowTextForPrompt() {
  try {
    return readThoughtflow()
  } catch (error) {
    if (lastGoodThoughtflow) return lastGoodThoughtflow
    throw error
  }
}

/** 从一份总纲文本里切出锚点之间那段规则，找不到锚点返回 null。 */
function splitRulesBlock(text) {
  const begin = text.indexOf(RULES_BEGIN_MARK)
  const end = text.indexOf(RULES_END_MARK)
  if (begin < 0 || end < 0 || end <= begin) return null
  return text.slice(begin + RULES_BEGIN_MARK.length, end)
}

/** 把规则文本归一：去掉首尾空行，统一换行。 */
function normalizeRulesText(raw) {
  return String(raw).replace(/\r\n/g, '\n').replace(/^\n+/, '').replace(/\s+$/, '')
}

/** 当前磁盘上那份的快照。`body` 是把锚点之间清空后的正文，专给第一框用。 */
function thoughtflowSnapshot() {
  const text = readFileSync(runtimeFile(THOUGHTFLOW_FILE, THOUGHTFLOW_DEFAULT_FILE), 'utf8')
  const cut = splitRulesBlock(text)
  let body = text
  if (cut !== null) {
    const begin = text.indexOf(RULES_BEGIN_MARK)
    const end = text.indexOf(RULES_END_MARK)
    body = text.slice(0, begin + RULES_BEGIN_MARK.length) + '\n' + text.slice(end)
  }
  return {
    text,
    body,
    rules: cut === null ? '' : normalizeRulesText(cut),
    defaultRules: generateRulesPrompt(effectiveRules()),
    hasAnchor: cut !== null,
    revision: promptRevision(text),
    bytes: Buffer.byteLength(text, 'utf8'),
    lines: text.split('\n').length,
    file: THOUGHTFLOW_FILE,
    defaultFile: THOUGHTFLOW_DEFAULT_FILE,
  }
}

/**
 * 存新正文。校验：必须是字符串、不能空、必须带规则锚点、不超过上限。
 * 传了 rulesText 时，先把锚点之间那段换成它再写。
 * 先写临时文件再改名，避免写一半断电留下半截正文。
 * @param {unknown} raw
 * @param {unknown} [rawRules]
 */
function saveThoughtflow(raw, rawRules) {
  if (typeof raw !== 'string') throw new Error('正文必须是字符串')
  let text = raw.replace(/\r\n/g, '\n')
  if (!text.trim()) throw new Error('正文不能是空的')
  const begin = text.indexOf(RULES_BEGIN_MARK)
  const end = text.indexOf(RULES_END_MARK)
  if (begin < 0 || end < 0 || end <= begin) {
    throw new Error('总纲里找不到规则锚点，要保留 <!-- BEGIN sansan:rules --> 和 <!-- END sansan:rules --> 这两行')
  }
  if (typeof rawRules === 'string') {
    const rulesText = normalizeRulesText(rawRules)
    text =
      text.slice(0, begin + RULES_BEGIN_MARK.length) + '\n' + rulesText + '\n' + text.slice(end)
  }
  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes > THOUGHTFLOW_MAX_BYTES) throw new Error(`正文太长（${bytes} 字节，上限 ${THOUGHTFLOW_MAX_BYTES}）`)
  mkdirSync(CONFIG_DIR, { recursive: true })
  // 写之前把当前生效的那份备份进 backups/，前缀 thoughtflow-，留最近 THOUGHTFLOW_KEEP_BACKUPS 份。
  const backup = backupFile(
    runtimeFile(THOUGHTFLOW_FILE, THOUGHTFLOW_DEFAULT_FILE),
    'thoughtflow',
    THOUGHTFLOW_KEEP_BACKUPS,
  )
  const temp = `${THOUGHTFLOW_FILE}.tmp`
  writeFileSync(temp, text, 'utf8')
  renameSync(temp, THOUGHTFLOW_FILE)
  lastGoodThoughtflow = text
  return { ...thoughtflowSnapshot(), backup }
}

/** 总纲接口：GET 读，POST 存。 */
async function handleThoughtflow(request, response) {
  if (!isLoopback(request)) return reply(response, 403, { ok: false, error: 'loopback only' })

  if (request.method === 'GET' || request.method === 'HEAD') {
    try {
      return reply(response, 200, { ok: true, ...thoughtflowSnapshot() })
    } catch (error) {
      return reply(response, 500, { ok: false, error: String(error?.message ?? error) })
    }
  }

  if (request.method !== 'POST') return reply(response, 405, { ok: false, error: 'GET or POST only' })

  let body
  try {
    body = await readBody(request)
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }

  try {
    const saved = saveThoughtflow(body?.text, body?.rules)
    return reply(response, 200, { ok: true, ...saved, note: '下一轮说话就按新正文走，不用重启' })
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }
}

// ===== 【本轮开口前】的读写 =====

/** 当前生效的那段提醒快照。 */
function reminderSnapshot() {
  const file = runtimeFile(REMINDER_FILE, REMINDER_DEFAULT_FILE)
  const custom = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const text = custom.trim() ? custom : DEFAULT_REMINDER
  return {
    text,
    source: existsSync(REMINDER_FILE) ? 'custom' : 'default',
    defaultText: DEFAULT_REMINDER,
    bytes: Buffer.byteLength(text, 'utf8'),
    lines: text.split('\n').length,
    file: REMINDER_FILE,
    defaultFile: REMINDER_DEFAULT_FILE,
  }
}

/** 存新提醒：先备份，再写临时文件改名，下一轮就用它。 */
function saveReminder(raw) {
  if (typeof raw !== 'string') throw new Error('提醒必须是字符串')
  const text = raw.replace(/\r\n/g, '\n')
  if (!text.trim()) throw new Error('提醒不能是空的；想整段关掉，用上面那个开关')
  const bytes = Buffer.byteLength(text, 'utf8')
  if (bytes > REMINDER_MAX_BYTES) throw new Error(`太长（${bytes} 字节，上限 ${REMINDER_MAX_BYTES}）`)
  mkdirSync(CONFIG_DIR, { recursive: true })
  // 写之前把当前生效的那份备份进 backups/，前缀 reminder-，留最近 PROMPT_KEEP_BACKUPS 份。
  const backup = backupFile(
    runtimeFile(REMINDER_FILE, REMINDER_DEFAULT_FILE),
    'reminder',
    PROMPT_KEEP_BACKUPS,
  )
  const temp = `${REMINDER_FILE}.tmp`
  writeFileSync(temp, text, 'utf8')
  renameSync(temp, REMINDER_FILE)
  lastGoodReminder = text
  return { ...reminderSnapshot(), backup }
}

/** 恢复默认：把自定义那份挪去备份再删掉，之后又走内置那份。 */
function resetReminder() {
  let backup = ''
  if (existsSync(REMINDER_FILE)) {
    backup = backupFile(REMINDER_FILE, 'reminder', PROMPT_KEEP_BACKUPS)
    try {
      unlinkSync(REMINDER_FILE)
    } catch (error) {
      throw new Error(`删不掉自定义那份：${String(error?.message ?? error)}`)
    }
  }
  lastGoodReminder = DEFAULT_REMINDER
  return { ...reminderSnapshot(), backup }
}

/** 提醒接口：GET 读，POST 存（`reset: true` 回默认）。 */
async function handleReminder(request, response) {
  if (!isLoopback(request)) return reply(response, 403, { ok: false, error: 'loopback only' })

  if (request.method === 'GET' || request.method === 'HEAD') {
    try {
      return reply(response, 200, { ok: true, ...reminderSnapshot() })
    } catch (error) {
      return reply(response, 500, { ok: false, error: String(error?.message ?? error) })
    }
  }

  if (request.method !== 'POST') return reply(response, 405, { ok: false, error: 'GET or POST only' })

  let body
  try {
    body = await readBody(request)
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }

  try {
    const saved = body?.reset === true ? resetReminder() : saveReminder(body?.text)
    return reply(response, 200, { ok: true, ...saved, note: '下一轮就按这段贴，不用重启' })
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }
}

// ===== 上一轮退稿统计 =====

/**
 * 每个会话最近一轮的退稿情况。会话头那个小徽标就靠它。
 *
 * 以前只存"最近一轮"一份，几个会话同时开着就互相盖：A 那边刚退完稿，
 * B 的徽标会跟着跳。现在按 sessionId 分开存，查哪个给哪个；
 * 没带 id 的旧调用才退回"最近一次"。
 * rewrites 是这一轮里被判脏、打回去重写的次数，第一稿就被退也算一次。
 */
const roundsBySession = new Map()
const MAX_ROUNDS = 200

/** 一轮收尾时写进来。只记内存，不落盘：它讲的是"刚刚那一轮"。 */
function commitRound(sessionId, rewrites, outcome, hits) {
  const key = typeof sessionId === 'string' && sessionId !== '' ? sessionId : ''
  roundsBySession.set(key, {
    sessionId: key,
    rewrites,
    at: Date.now(),
    outcome,
    hits: Array.isArray(hits) ? hits : [],
  })
  // 会话会越开越多，留最近两百个就够，旧的按时间清掉。
  if (roundsBySession.size > MAX_ROUNDS) {
    const entries = [...roundsBySession.entries()].sort((a, b) => a[1].at - b[1].at)
    for (let i = 0; i < entries.length - MAX_ROUNDS; i += 1) roundsBySession.delete(entries[i][0])
  }
}

/** 按会话取一轮记录。 */
function roundFor(sessionId) {
  // 带了会话 id 就只认这个会话：它还没跑过、或者早被清掉了，就是"这一轮干净"。
  // 以前查不到会退回全局最近一次，结果切到别的会话，徽标还挂着隔壁那边刚退的数。
  if (typeof sessionId === 'string' && sessionId !== '') {
    return roundsBySession.get(sessionId)
      ?? { sessionId, rewrites: 0, at: 0, outcome: 'clean', hits: [] }
  }
  // 没带 id 的旧调用才退回最近一次。
  let latest = null
  for (const item of roundsBySession.values()) {
    if (!latest || item.at > latest.at) latest = item
  }
  return latest ?? { sessionId: '', rewrites: 0, at: 0, outcome: 'clean', hits: [] }
}

/** 统计接口：会话头每几秒来问一次，带上自己的 sessionId。 */
async function handleStats(request, response) {
  if (!isLoopback(request)) return reply(response, 403, { ok: false, error: 'loopback only' })
  let sessionId = ''
  try {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    sessionId = url.searchParams.get('sessionId') ?? ''
  } catch {
    /* 解析不了就当没带 */
  }
  const round = roundFor(sessionId)
  return reply(response, 200, {
    ok: true,
    sessionId: round.sessionId,
    rewrites: round.rewrites,
    at: round.at,
    outcome: round.outcome,
    hits: round.hits,
    now: Date.now(),
  })
}

/** 设置页那个开关：读、存。 */
async function handleConfig(request, response) {
  if (!isLoopback(request)) return reply(response, 403, { ok: false, error: 'loopback only' })

  if (request.method === 'GET' || request.method === 'HEAD') {
    return reply(response, 200, { ok: true, config: readConfig() })
  }

  if (request.method !== 'POST') return reply(response, 405, { ok: false, error: 'GET or POST only' })

  let body
  try {
    body = await readBody(request)
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }

  try {
    const config = writeConfig(body)
    return reply(response, 200, { ok: true, config, note: '下一轮就按这个走，不用重启' })
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }
}

/** 编译自检用的样本，八千字上下，够触发切句和各类规则。 */
function sampleText() {
  const base = '主人你说得对，但是这段话里有破折号，也有比之前都重的地方。普通的一句话放在这里，用来凑长度。'
  let text = ''
  while (text.length < 8000) text += base
  return text.slice(0, 8000)
}

/** 规则页：GET 读整张表，POST 存整张表，存之前先校验再编译自检。 */
async function handleRules(request, response) {
  if (!isLoopback(request)) return reply(response, 403, { ok: false, error: 'loopback only' })

  if (request.method === 'GET' || request.method === 'HEAD') {
    const rules = effectiveRules()
    return reply(response, 200, { ok: true, rules, check: validateRules(rules) })
  }

  if (request.method !== 'POST') return reply(response, 405, { ok: false, error: 'GET or POST only' })

  let body
  try {
    body = await readBody(request)
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }

  if (body?.reset === true) {
    writeConfig({ rules: null })
    return reply(response, 200, { ok: true, rules: effectiveRules(), note: '已回到出厂那一份' })
  }

  const incoming = Array.isArray(body?.rules) ? body.rules : null
  if (!incoming) return reply(response, 400, { ok: false, error: 'body.rules 要是数组' })

  const check = validateRules(incoming)
  if (!check.ok) return reply(response, 400, { ok: false, error: '有规则校验不过', errors: check.errors })

  const started = process.hrtime.bigint()
  try {
    const compiled = compileRules(incoming)
    evaluateRuleTable(sampleText(), compiled, { attempt: 0 })
    const ms = Number(process.hrtime.bigint() - started) / 1e6
    // 50ms 是经验阈值：八千字样本编译加求值正常远低于它，超了多半是规则里的正则会大量回溯。
    if (ms > 50) {
      return reply(response, 400, { ok: false, error: '编译自检太慢：' + ms.toFixed(1) + 'ms，可能有回溯炸弹' })
    }
    writeConfig({ rules: incoming })
    return reply(response, 200, {
      ok: true,
      ms: Number(ms.toFixed(2)),
      rules: readConfig().rules,
      note: '下一轮就按新规则走，不用重启',
    })
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }
}

/** 试跑：拿一段话按给定规则表跑一遍，返回命中的规则和句子数。 */
async function handleRulesTry(request, response) {
  if (!isLoopback(request)) return reply(response, 403, { ok: false, error: 'loopback only' })
  if (request.method !== 'POST') return reply(response, 405, { ok: false, error: 'POST only' })

  let body
  try {
    body = await readBody(request)
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }

  const rules = Array.isArray(body?.rules) ? body.rules : effectiveRules()
  const raw = typeof body?.text === 'string' ? body.text : ''
  const attempt = Number(body?.attempt) || 0
  try {
    const compiled = compileRules(rules)
    const clean = stripMarkdownBlocks(raw.replace(/banned\[[^\]\n]{0,40}\]/g, ''))
    return reply(response, 200, { ok: true, ...evaluateRuleTable(clean, compiled, { attempt }) })
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }
}

/** 预览：把规则表按 tag 拼成提示词里的一段，只读不写。 */
async function handleRulesPreview(request, response) {
  if (!isLoopback(request)) return reply(response, 403, { ok: false, error: 'loopback only' })
  if (request.method !== 'POST' && request.method !== 'GET') {
    return reply(response, 405, { ok: false, error: 'GET or POST only' })
  }
  let body = {}
  if (request.method === 'POST') {
    try {
      body = await readBody(request)
    } catch (error) {
      return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
    }
  }
  const rules = Array.isArray(body?.rules) ? body.rules : effectiveRules()
  try {
    return reply(response, 200, { ok: true, text: generateRulesPrompt(rules), rules: rules.length })
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }
}

/** 单条校验：暂存前先把这条规则捋一遍。 */
async function handleRuleCheck(request, response) {
  if (!isLoopback(request)) return reply(response, 403, { ok: false, error: 'loopback only' })
  if (request.method !== 'POST') return reply(response, 405, { ok: false, error: 'POST only' })
  let body
  try {
    body = await readBody(request)
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }
  const rule = body?.rule
  const result = validateRules(Array.isArray(rule) ? rule : [rule])
  return reply(response, 200, { ok: result.ok, errors: (result.errors[0] && result.errors[0].errors) || [] })
}

/** 写入：把规则表生成的那段写进思考总纲的锚点区，写前留一份 .bak-rules。 */
async function handleRulesApply(request, response) {
  if (!isLoopback(request)) return reply(response, 403, { ok: false, error: 'loopback only' })
  if (request.method !== 'POST') return reply(response, 405, { ok: false, error: 'POST only' })
  let body
  try {
    body = await readBody(request)
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }
  const rules = Array.isArray(body?.rules) ? body.rules : effectiveRules()
  const text = generateRulesPrompt(rules)
  const targets = [{ name: '思考总纲', file: THOUGHTFLOW_FILE }]
  const wrote = []
  try {
    for (const target of targets) {
      const src = readFileSync(runtimeFile(target.file, THOUGHTFLOW_DEFAULT_FILE), 'utf8')
      const begin = src.indexOf(RULES_BEGIN_MARK)
      const end = src.indexOf(RULES_END_MARK)
      if (begin < 0 || end < 0 || end <= begin) {
        return reply(response, 400, {
          ok: false,
          error: target.name + ' 里找不到规则锚点，先给它加上 BEGIN/END 标记',
          wrote,
        })
      }
      const next =
        src.slice(0, begin + RULES_BEGIN_MARK.length) + '\n' + text + '\n' + src.slice(end)
      mkdirSync(CONFIG_DIR, { recursive: true })
      writeFileSync(target.file + '.bak-rules', src, 'utf8')
      writeFileSync(target.file, next, 'utf8')
      wrote.push(target.name)
    }
    return reply(response, 200, { ok: true, wrote, chars: text.length })
  } catch (error) {
    return reply(response, 500, { ok: false, error: String(error?.message ?? error), wrote })
  }
}

/** 设置页的读写接口：GET 拿当前那份，POST 存新的或恢复默认。 */
async function handlePrompt(request, response) {
  if (!isLoopback(request)) return reply(response, 403, { ok: false, error: 'loopback only' })

  if (request.method === 'GET' || request.method === 'HEAD') {
    try {
      return reply(response, 200, { ok: true, ...promptSnapshot() })
    } catch (error) {
      return reply(response, 500, { ok: false, error: String(error?.message ?? error) })
    }
  }

  if (request.method !== 'POST') return reply(response, 405, { ok: false, error: 'GET or POST only' })

  let body
  try {
    body = await readBody(request)
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }

  try {
    const saved = body?.reset === true ? resetPrompt() : savePrompt(body?.text)
    return reply(response, 200, {
      ok: true,
      ...saved,
      note: '下一次改稿就按这份走，不用重启',
    })
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }
}

/** 设置页那块"不审稿的工作区"：读清单、存勾选，都在这里。 */
async function handleWorkspaces(ctx, request, response) {
  if (!isLoopback(request)) return reply(response, 403, { ok: false, error: 'loopback only' })

  if (request.method === 'GET' || request.method === 'HEAD') {
    return reply(response, 200, {
      ok: true,
      selected: readExcludedWorkspaces(),
      workspaces: workspaceSnapshot(ctx),
    })
  }

  if (request.method !== 'POST') return reply(response, 405, { ok: false, error: 'GET or POST only' })

  let body
  try {
    body = await readBody(request)
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }

  try {
    const selected = writeExcludedWorkspaces(body?.selected)
    return reply(response, 200, {
      ok: true,
      selected,
      workspaces: workspaceSnapshot(ctx),
      note: '下一轮就按这份名单走，不用重启',
    })
  } catch (error) {
    return reply(response, 400, { ok: false, error: String(error?.message ?? error) })
  }
}

/**
 * @param {import('cordis').Context} ctx
 */
export function apply(ctx) {
  adoptLegacyConfigDir()
  ctx.on('llm/stream', (options, next) => intercept(ctx, options, next))

  // 思考总纲：section 的 text 写成函数，每轮装配现读磁盘，改完即时生效。
  // 总纲文件出问题不连累拦截：这里只记一笔，照样能拦能改稿。
  if (typeof ctx.inject === 'function') {
    ctx.inject(['systemPrompt'], (scope) => {
      try {
        readThoughtflow()
      } catch (error) {
        logError('thoughtflow-boot', error)
      }
      scope.effect(
        () =>
          scope.systemPrompt.section({
            name: THOUGHTFLOW_SECTION,
            order: THOUGHTFLOW_ORDER,
            text: () => thoughtflowTextForPrompt(),
          }),
        'dsh-become-human: 思考总纲',
      )
    })
  }

  // 每轮开口前往这一步的消息末尾贴一句提醒。
  // 只在该轮第一批（用户消息）上贴：工具调用造成的后续步骤 messages 为空，天然跳过。
  // 提醒正文从 lib/reminder.md 读，开关关着就整段不贴。
  ctx.on('agent/pre-step', async (payload, next) => {
    if (readConfig().injectReminder === false) return next()
    const decision = await next()
    if (decision.kind !== 'enter') return decision
    if (!decision.messages.length) return decision
    if (payload.signal?.aborted) return decision
    const claimed = payload.messages ?? []
    if (!claimed.length) return decision
    const note = {
      id: randomUUID(),
      role: 'user',
      content: [{ type: 'text', text: readReminder() }],
      source: { kind: 'dsh-become-human', form: 'reminder', changes: [] },
    }
    // 定位在 decision.messages 里最后一个属于本轮的消息之后。
    // at 为 -1 说明这一批消息里没有本轮的消息，toSpliced(0, 0, note) 会插到最前面。
    const at = decision.messages.findLastIndex((message) => claimed.includes(message))
    return { ...decision, messages: decision.messages.toSpliced(at + 1, 0, note) }
  })

  // 设置页的接口是可选能力：没有 webServer 也照样能拦能改。
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer'], (scope) => {
      scope.effect(
        () => scope.webServer.register({ kind: 'exact', path: PROMPT_API_PATH, handler: handlePrompt }),
        'dsh-become-human: 提示词编辑接口',
      )
      scope.effect(
        () => scope.webServer.register({ kind: 'exact', path: THOUGHTFLOW_API_PATH, handler: handleThoughtflow }),
        'dsh-become-human: 总纲编辑接口',
      )
      scope.effect(
        () => scope.webServer.register({ kind: 'exact', path: REMINDER_API_PATH, handler: handleReminder }),
        'dsh-become-human: 开口前提醒编辑接口',
      )
      scope.effect(
        () => scope.webServer.register({ kind: 'exact', path: STATS_API_PATH, handler: handleStats }),
        'dsh-become-human: 退稿统计接口',
      )
      scope.effect(
        () =>
          scope.webServer.register({
            kind: 'exact',
            path: WORKSPACE_API_PATH,
            handler: (request, response) => handleWorkspaces(ctx, request, response),
          }),
        'dsh-become-human: 工作区排除接口',
      )
      scope.effect(
        () => scope.webServer.register({ kind: 'exact', path: CONFIG_API_PATH, handler: handleConfig }),
        'dsh-become-human: 旁路改稿开关接口',
      )
      scope.effect(
        () =>
          scope.webServer.register({
            kind: 'exact',
            path: MODELS_API_PATH,
            handler: (request, response) => handleModels(ctx, request, response),
          }),
        'dsh-become-human: 模型目录接口',
      )
      scope.effect(
        () => scope.webServer.register({ kind: 'exact', path: RULES_API_PATH, handler: handleRules }),
        'dsh-become-human: 规则表接口',
      )
      scope.effect(
        () => scope.webServer.register({ kind: 'exact', path: RULES_TRY_API_PATH, handler: handleRulesTry }),
        'dsh-become-human: 规则试跑接口',
      )
      scope.effect(
        () => scope.webServer.register({ kind: 'exact', path: RULES_PREVIEW_API_PATH, handler: handleRulesPreview }),
        'dsh-become-human: 提示词预览接口',
      )
      scope.effect(
        () => scope.webServer.register({ kind: 'exact', path: RULES_CHECK_API_PATH, handler: handleRuleCheck }),
        'dsh-become-human: 单条规则校验接口',
      )
      scope.effect(
        () => scope.webServer.register({ kind: 'exact', path: RULES_APPLY_API_PATH, handler: handleRulesApply }),
        'dsh-become-human: 规则写入提示词接口',
      )
    })
  }
}

// 给测试用：导出几个内部函数，验一遍块顺序、取上下文和改稿循环的规矩。
// 其中 rewriteBypass 依赖 ctx.llm 和配置，不是纯函数。
export {
  messagesNeedReorder,
  reorderMessages,
  pickBypassContext,
  buildBypassMessages,
  emitRewritten,
  rewriteBypass,
}
