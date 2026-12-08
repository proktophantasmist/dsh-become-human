# DEV：dsh-sansan-humanize 开发笔记

> 这份给改代码的人（三三）看，用户看的是 `README.md`。
> 只在开发线 `dev` 上维护，合并进 `main` 发布时不往外带。

## 一、两条线

| 线 | 分支 | 放什么 |
|---|---|---|
| 发布线 | `main` | 插件本体 + 给用户看的 `README.md`。现在停在 0.6.10，0.7.0 之后的旁路改稿还没合上来 |
| 开发线 | `dev` | 当前全部开发（0.7.0 旁路改稿、0.8.x 收口、0.9.0 改稿脱钩主路由）+ 这份 `DEV.md` |

`dev` 留本地，`main` 才推远端。这个仓库目前没连远端，推之前先确认远端是私有仓库、提交里没有凭据。

平时的流程：在 `dev` 上改 → `npm test` 全绿 → 升 `package.json` 版本 → 更新 `README.md` 版本线 → 提交 → 打 tag `<包名>-v<x.y.z>`，一条改动一个 tag。

发布：把 `dev` 合并进 `main`（`git checkout main && git merge --ff-only dev`）→ 只推 `main` 和 tag，不推 `dev` → 发布动作（npm publish / Release / 改可见性）等主人点头再动。

## 二、文件地图

| 文件 | 跑在哪 | 管什么 |
|---|---|---|
| `lib/index.js` | 宿主 | 流拦截、旁路改稿、总纲注入、HTTP 接口、配置读写 |
| `lib/rules.js` | 宿主 | 规则表与判定：红档一条就退、黄档攒两条、语气词与标点只看有没有、markdown 豁免 |
| `lib/rewrite-prompt.md` | 宿主（每次现读） | 改稿提示词正文，改完不用重启 |
| `lib/thoughtflow.md` | 宿主（每次现读） | 思考总纲正文，改完不用重启 |
| `client.js` | 浏览器 | 设置页、插件详情页、会话头退稿徽标 |
| `test/*.mjs` | 命令行 | markdown 豁免与旁路改稿自检，`npm test` 一把带过 |

依赖方向：`lib/index.js` 引 `lib/rules.js` 的 `evaluate()` / `stripMarkdownBlocks()` / `rulesNote()`；两个 `.md` 是运行时读的文件，不进代码依赖；`client.js` 与宿主只通过 HTTP 接口说话。

**想改什么，从哪摸下去：**

| 想改的 | 顺着摸 |
|---|---|
| 退稿判得太严/太松 | `lib/rules.js` 的 `PHRASE_RULES` / `PATTERN_RULES` / `evaluateTone()` |
| 改稿请求的内容或轮数 | `lib/index.js` 的 `buildBypassMessages()` / `rewriteOnce()` / `rewriteBypass()` |
| 改稿走哪条线、哪个强度 | `cleanConfig()` / `readConfig()` / `writeConfig()`，默认值在 `lib/index.js` 顶部 |
| 总纲内容 | `lib/thoughtflow.md`（每次现读，改完下一轮就生效） |
| 规则里的禁用词分类 | `lib/rules.js` 规则表 + `docs/ai-words.md` 备忘 |
| 设置界面与徽标 | `client.js` |

## 三、开跑之后按什么顺序发生

`apply(ctx)` 挂三处钩子：

1. **发请求前**：把 `lib/thoughtflow.md` 注进系统提示的人设卡前面，并给用户消息补【本轮开口前】提醒；历史消息顺序不对时 `reorderMessages()` 先排顺。
2. **`llm/stream` 拦截**：扣住正文块（思考块照放）→ `evaluate()` → 干净直接放行；脏了走 `rewriteBypass()` 最多改三遍 → 拿干净的放出去，`commitRound()` 记这一轮退了几次。
3. **HTTP 接口**：`/thoughtflow`、`/prompt`、`/stats`、`/config`、`/workspaces`，设置页和徽标都走这几个。

旁路改稿请求靠 `purpose` 和 `Symbol.for('dsh-sansan-humanize.rewrite')` 认出自己，再经过 `llm/stream` 时原样放行，不会套娃；它不进会话、不上界面、不带工具。

## 四、坑

1. **改稿请求必须跟主会话路由脱钩**（0.9.0 修）：跟着主会话的 `opencode-go` 走，`deepseek-v4-pro` 没声明 reasoning 能力，塞 `low` 直接报 `UNSUPPORTED_REASONING_EFFORT`，一次都改不出来，还兜底把第一稿原样放出去，看着像"退了一稿又被放出来"。现在默认 `deepseek-official` + `deepseek-flash` + `low`。
2. **两个 `.md` 每次现读**，改文件不用重启；但 `client.js`、`lib/*.js` 改完要在插件中心关一次再开一次才是真重载。
3. **白名单 `.gitignore`**：`*` 全挡，新文件默认进不来，加文件记得 `!` 放行（`DEV.md` 已放行）。
4. **`capture/` 和 `lib/backups/` 是本机留档**，永远不进 git；`lib/backups/` 各留 20 份。
5. **语气词只看有没有，不看密度**：判定层不设比例，密度靠提示词按情绪走；别在提示词里写成配额，会养出"每句先想该挂哪个"的假语气。
6. **围栏没闭合就一路摘到结尾**，宁可漏判也不误伤；表格靠表头竖线 + 分隔行认，一条横杠（分割线）不算表。
7. **带 purpose 的后台请求不过出口检查**（0.9.2 修）：会话标题、摘要这类请求「有正文、没工具调用、`finish=stop`」三样全中，`looksLikeFinalReply()` 分不出来，标题就被当正文退了三遍稿，徽标还挂着这个数。拦截入口现在按 `purpose` 非空直接放过，只审主对话正文；主对话的 `purpose` 是 `null`。以后再加后台请求，记得它带 `purpose` 就不会掉进正文审核。

## 五、更新记录

一笔改动要同时动三处，别只改一处：

- `package.json`：`version` 和 `description` 开头那条说明；
- `README.md`：文末「版本线」加一条；
- 打 tag：`git tag dsh-sansan-humanize-v<x.y.z>`。

完整历史看 `git log --oneline`，一条一个版本，tag 都挂在对应提交上。

## 六、索引同步

这份的章节增删、改标题、调顺序之后，回头看一眼 `README.md` 的目录表和版本线有没有跟着需要改的地方。索引过期比没有更坏。
