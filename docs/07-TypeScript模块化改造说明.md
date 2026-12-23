# 阅屿 v47 · TypeScript 模块化改造说明

这份文档用来把 v47 的工程改造「消化成自己的」：先看目录职责，再看关键数据流，最后看怎么独立做一次改动。

## 一、改造前后对比

| 维度 | v46 及以前 | v47 |
| --- | --- | --- |
| 业务代码 | `index.html` 单文件约 1337 行（其中 JS 约 670 行） | `src/` 下 28 个 TS 模块；`index.html` 169 行静态壳 |
| 类型约束 | 无 | `tsconfig.json` strict 全开，`npm run typecheck` |
| 状态管理 | 顶层 `let books=[]` 等散落全局变量 | `src/store.ts` 单一状态源 + `commit()` 单向写入 + `subscribe()` |
| 合并策略 | 按 `updatedAt` 时间戳取较新 | 逻辑修订号 `rev` + 墓碑 `deletedAt` + 对称内容签名裁决 |
| 模板事件 | HTML 内联 `onclick="..."` | `data-action` 事件委托 / 模块内显式绑定 |
| 测试 | 无 | Vitest 19 个用例 + GitHub Actions CI |
| 部署 | Pages 直接托管根目录 | 不变：根目录 `index.html` + 构建产物 `app/main.js`、`app/main.css` |

## 二、目录职责速查

```
index.html              静态 DOM 骨架 + CDN SDK 引入 + <script type="module" src="./app/main.js">
app/                    Vite 构建产物（需与源码一同提交，CI 会校验一致性）
src/
  main.ts               启动入口：注入持久化钩子、绑定各层、初始化数据与云连接
  types.ts              Book / Appearance / CloudRow / SupabaseLike 等类型契约
  constants.ts          评级映射、调色板、默认外观、AI 开关
  utils.ts              纯工具：转义、日期、评级别名、标签拆分、单调时间
  view.ts               视图状态（当前标签页、筛选条件、日历选中日、翻页游标）
  store.ts              唯一状态源 + commit/subscribe/updateMeta
  storage.ts            localStorage 读写与持久化失败回滚
  cover-db.ts           IndexedDB 封面仓库（base64 → coverRef 迁移）
  merge.ts              ★ 核心合并算法：effectiveRev / pickWinner / mergeBooks / softDeleteBook
  selectors.ts          纯派生：书架筛选排序、阅读天数合并、年报统计、摘录与排行
  appearance.ts         外观表单、主题变量计算（paper / glass / studio）
  sync.ts               Supabase 连接、登录、首次同步选择、自动上传、SQL 排行
  ui.ts                 顶栏、更多菜单、日历快捷操作等外壳交互
  render/
    index.ts            render() 总调度 + setTab()
    common.ts           Hero、同步徽标、账号 UI、书籍卡片
    shelf.ts            书架/待看、年份/作者/月份筛选
    calendar.ts         月历、当日书名与「这天读完」选择
    archive.ts / stats.ts / ranking.ts / quotes.ts / detail.ts
  import/
    parse.ts / txt-parse.ts   纯文本解析（无 DOM，便于单测）
    batch.ts / txt.ts / json.ts  解析结果落库与弹窗交互
tests/                  merge / selectors / import 三组单元测试
```

## 三、关键数据流（面试可讲清的一条主线）

**改一本书的标题**：

1. `render/detail.ts` 的表单提交 → 调 `commit(draft => { draft.books = draft.books.map(...) }, 'books')`
2. `commit()` 在 `store.ts` 中先深拷贝当前 state，执行 mutator，然后调用 `persistHook`（`storage.ts`）；若 localStorage 写入失败则回滚，返回 `false`
3. 成功则通知 `subscribe` 监听者 → `main.ts` 调 `render()` 重绘 UI，并调 `queueCloudSave()` 防抖 1.2 秒后上传云端
4. 写入时通过 `touchBook()` 把 `rev` 递增为 `max(本地 rev, 云端 rev) + 1`，`updatedAt` 用 `monotonicNow()` 钳制单调
5. 云端同步时 `mergeBooks(local, cloud)` 按 `rev` 比较；相等时删除优先，否则按 `contentSignature` 哈希做确定性裁决，因此两台设备独立合并会得到相同结果

## 四、合并策略为什么这样设计

旧版把 `updatedAt` 当冲突主判据，有两个真实边界问题：

- **设备时钟偏差**：A 设备时间快了 3 天，即使在 A 上没改过书，它的时间戳也总是「更新」，会把 B 设备真正的新修改覆盖掉。
- **删除复活**：一端删书是物理移除；另一端合并时因为是并集，会把旧书重新塞回来。

v47 的解法：

- `rev`：逻辑修订号，与墙上时钟解耦；每次写入 `+1`。旧版无 `rev` 数据时从 `updatedAt` 推断为 1，保持向后兼容。
- `deletedAt`：软删除墓碑。删除不再物理移除，而是 `touchBook(b, { deletedAt: now })`；合并时墓碑参与竞争，删赢则两端都不可见。`pruneTombstones()` 可按 TTL 物理清理过期墓碑。
- `contentSignature`：只取业务字段（排除 `calendarColor`、`updatedAt`、`rev`、`sourceFile` 等非业务字段）做对称签名；`rev` 相等且内容冲突时按哈希大小选胜者，保证两端收敛。

对应的边界用例都在 `tests/merge.test.ts` 里，可以直接跑 `npm test` 看它们怎么被验证。

## 五、怎么独立做一次改动（推荐练习）

1. `npm ci && npm run dev` 启动本地开发服务。
2. 改一个小功能，例如给书架卡片增加一个「按阅读耗时排序」选项：
   - `src/view.ts` 或下拉框 HTML 增加排序值
   - `src/selectors.ts` 的 `filteredBooks()` 增加分支（纯函数，顺手加一个单测）
   - `src/render/shelf.ts` 绑定下拉框变化并触发重绘
3. `npm test && npm run build`，确认 `app/` 更新后一并提交。
4. 在 GitHub Desktop 里能看到清晰的文件级 diff，而不是一整份 1300 行的 `index.html`。

## 六、已知边界与后续可做的工程项

- `rev` 目前存在每本书上，若未来改为 `books` + `reading_logs` 多表结构，需要把修订号下沉到行级（对应 `docs/03-数据库与后端架构设计.md`）。
- 自动同步是整包 `upsert` 云端 JSONB；数据量变大后可改为按 `id` 增量同步。
- CI 已能保证类型、单测与构建产物一致性；端到端浏览器测试（Playwright）可作为下一阶段目标。
