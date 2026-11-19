# dsh-sansan-humanize

三三的输出拦截与改稿。**当前是探路版 0.1.0，只扒不改。**

## 这一版干什么

在 `llm/stream` 瀑布外面接住每一次模型调用：

1. 整段流先收进内存，一个字都不先放出去；
2. 流结束后把这一条的正文、块类型、结束原因写进 `capture/llm-capture.jsonl`；
3. 写完之后才把攒下的分片原顺序放出去。

所以看到的效果是，正文画到屏幕上时，文件里已经有它。这一条通了，后面的"退回去重说"才有地方站。

## 抓下来的字段

| 字段 | 意思 |
|---|---|
| `at` | 落笔时间 |
| `sessionId` / `provider` / `model` | 这次调用属于哪场会话、走的哪条路由 |
| `symbols` | 请求上挂的 symbol 标记，用来认这是不是 agent loop 自己发的那次调用 |
| `blockKinds` | 这一段的块类型序列（text / reasoning / tool-call） |
| `toolCalls` | 工具调用块的数量，0 就是"这轮要说话" |
| `finish` | 结束原因：stop / tool-calls / max-tokens / error |
| `text` / `textLen` | 正文，以及它的字数。思考另记 `reasoningLen` |
| `lastUser` | 这次调用前面最后一句用户消息的开头，方便对上是哪一轮 |

## 看文件

```
<本仓库>/capture/llm-capture.jsonl
```

一行一条，用记事本或 `tail -f` 都能看。文件不进 git。

## 这一版的家常便饭

缓冲意味着每条回复都要等整段生成完才显示，会明显变慢。这是为了验证"正文出去之前就能拿到"故意做的，不是卡死。

## 关掉

插件中心禁用，或 profile 的 `cordis.patch.yml` 给 `dsh-sansan-humanize` 加 `disabled: true`。热加载，不用重启。

## 下一步

规则细化、命中退回重说、次数上限、异常放行。都在这一版验证通过之后再做。
