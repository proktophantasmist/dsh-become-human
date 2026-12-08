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
| `lib/rule-model.js` | 宿主 | 规则的可编辑数据模型：默认规则、校验、编译成表达式树 |
| `lib/rule-engine.js` | 宿主 | 切句、位置判定、表达式求值，给新规则模型用 |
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

## 七、规则系统（0.10 起做，规格已定）

规则从 `lib/rules.js` 的常量搬进可编辑的数据，设置页开一个「规则」标签页。规格跟主人一轮轮敲定，照这个写，别自己加戏。

### 7.1 数据模型

```text
规则 rule
├─ id、name、label、severity: red | yellow
├─ rate: null | { kind: 'percent' | 'count', min, max }
├─ expr: 表达式树，叶子是关键词设置
└─ native: { source, flags }   ← 二选一，表达不了的留原生正则

表达式节点
├─ { type: 'term', setting }
└─ { type: 'and' | 'or', children: [...] }

关键词设置 setting
├─ direction: include | exclude
├─ position: anywhere | sentenceHead | sentenceTail | boundary
└─ items: [元素, 元素, ...]   ← 纯有序数组，没有连接词、没有括号

元素
├─ { kind: 'keyword', text }
├─ { kind: 'wordlist', words: [], label }
└─ { kind: 'wildcard', min, max }   ← max 为 null = 不限
```

**关键词设置内部只按顺序拼**，`[词表][关键词][词表]` 就是「词表1任一词 + 关键词 + 词表2任一词」，顺序钉死。要组合两个条件，在规则表达式层用且、或、括号拼两个设置。

### 7.2 切句

结束标志：`。` `！` `？` `~`、`.`（后面跟空格/换行/结尾才算）、换行。

连续标志按「第一个结束、最后一个开始」算：`A！！？B` 切成句1 `A！`、句2 `？B`，中间那个 `！` 不归任何一句。空句不收。

### 7.3 判定

一个设置命中 = 序列正则在这句里匹配上，且匹配位置满足：

| 档 | 判据 |
|---|---|
| anywhere | 随便 |
| sentenceHead | 匹配起点 ≤ 开头通配符的最大字数 |
| sentenceTail | 句长 − 匹配终点 ≤ 末尾通配符的最大字数 |
| boundary | 起点前一位和终点后一位都是边界点（句首、句尾、标点、空白） |

`exclude` 方向取反。词表内部命中任一。通配符吃 `[。！？~\n]` 以外的字符，不越句。关键词永远转义。

### 7.4 频率与红黄

- 不设频率：命中即退。
- 百分比区间：命中句数 ÷ 总句数落在区间内才退。
- 次数区间：命中句数（去重）落在区间内才退。
- 红档：命中即一票否决，第几次尝试都拦。
- 黄档：第 0 次尝试算脏，第 1 次起只记不拦（防改稿死循环）。

### 7.5 校验（单条暂存时拦，错在编辑菜单里显示）

1. 设置里至少一个关键词或词表，只有通配符不行。
2. 仅句首：开头不能是不限字数的通配符。
3. 仅句尾：末尾不能是不限字数的通配符。
4. 边界：两端都不能是不限字数的通配符。
5. 有限通配符随便放。

### 7.6 编译与性能

不编译成一个大正则，且是无序的，正则表达不了。编译成表达式树加若干子正则，递归求值。

三条钉死：切句只做一次给所有规则共用；保存时预编译，运行时只 `new RegExp`；红档命中即短路。保存时拿 8000 字样本自检，超 50ms 就警告，挡回溯炸弹。

实测基线（20 条老规则、8000 字、348 句）0.52ms，新引擎别比它慢一个数量级。

### 7.7 默认规则迁移对照

| id | 老写法 | 新写法 |
|---|---|---|
| seal / vigil / weight / homework / hedge | 短语数组 | 一个设置：`include` + `anywhere` + 词表 |
| dash | `/——/` | 一个设置：关键词 `——` |
| concede | `(你说得?对\|你说的?对)[，,]\s*(但是\|但\|不过\|可是)` | 设置：词表{你说得对,你说对,你说的对,你对} + 词表{，,} + 通配符 0~3 + 词表{但是,但,不过,可是} |
| weigh | `比(之前\|刚才\|先前\|上一次)(的\|那)?[^。！？~\n]{0,6}(重\|轻\|稳\|强\|沉)` | 两个设置用「或」：都带 `[比] + 时间词表 + [通配符 0~6] + 重量词表`，一条中间加 `[的]`，一条加 `[那]` |
| self-id | `(作为一个\|作为)\s*(AI\|人工智能\|语言模型)` | 设置：词表{作为一个,作为} + 通配符 0~3 + 词表{AI,人工智能,语言模型} |
| warm-tip | `温馨提示\|建议您` | 词表 |
| not-but | `不是[^。！？\n]{1,20}而是` | 设置：关键词`不是` + 通配符 1~20 + 关键词`而是` |
| one-side | `一方面[^。！？\n]{0,40}另一方面` | 通配符 0~40 |
| enumerate | `首先[，,][^。！？\n]{0,60}(其次\|再次\|然后)[，,]` | 设置：`首先` + 词表{，,} + 通配符 0~60 + 词表{其次,再次,然后} + 词表{，,} |
| conclude / noteworthy / rephrase | 短语 | 词表 |
| means | `这就意味着\|这意味着` | 词表 |
| parallel | `让…更…，让…更` | 设置：`让` + 通配符 1~14 + `更` + 通配符 1~8 + 词表{，,} + 通配符 0~3 + `让` + 通配符 1~14 + `更` |
| third-person | `(助手\|本人)(认为\|觉得\|这边)\|用户(表示\|说\|认为)` | 两个设置用「或」 |
| i-take | `我接(?![\u4f4f...])\|我不接` | **留 native**，否定前瞻表达不了 |
| bie | `别([\u4e00-\u9fa5]{1,2})` + 白名单 | 设置：`include` + `boundary` + 关键词`别` + 通配符 1~2。丢掉「只认中文字」这层，误伤接受 |

「缺少语气词」「缺少情绪标点」这两条是整段级判断，不进阶到句子规则，保持写死，不进编辑器。

### 7.8 写死的

`banned[...]` 豁免、代码块、行内代码、表格豁免全写死，不给开关，提示词里也写死。新引擎必须先过同一套 `stripMarkdownBlocks`，不许另开一条路。

### 7.9 提示词分块

`lib/thoughtflow.md` 和 `lib/rewrite-prompt.md` 都用锚点切块，上面是说明区（原文不动），下面是规则区：

```text
<!-- BEGIN sansan:rules -->
（一键生成整段重写）
<!-- END sansan:rules -->
```

生成只重写锚点之间，说明区一个字节都不碰。

## 八、规则系统当前进度

- **已做**：`lib/rule-model.js`（21 条默认规则 + `validateRule(s)`）、`lib/rule-engine.js`（`splitSentences` / `compileRules` / `evaluateRuleTable`）、配置里存 `rules`、`/rules` 与 `/rules/try` 两个接口、`client.js` 的「规则」标签页（只读积木链 + 试跑条）。
- **对拍**：新引擎与旧引擎在 `.temp/parity.mjs` 的 29 例文本上命中 id 完全一致，`particle-short` / `punct-short` 两条整段级规则不参与比对。
- **没做**：判定还挂在旧引擎上（`evaluate()` 没切）；规则页不能编辑、不能新增删除、没有页脚保存与恢复默认；`rate.minCount/maxCount` 建了模型但界面上还没出；提示词分块生成没做；`banned[...]` 占位符在界面上没露出来。
- **下一步**：编辑菜单（关闭 / 暂存）→ 保存与恢复默认 → 正则脚注 → 最后才把判定切到新引擎。
