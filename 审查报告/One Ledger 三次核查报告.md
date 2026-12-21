> **历史核查报告**：基线 v1.0.0，所列修复已于 v1.0.1 落地

# One Ledger — 三次核查报告（供 Coding Agent 反馈与修复）

> **用途**：可直接整份交给 Coding Agent 执行文档修正与代码缺陷修复。
> **核查基线**：`https://github.com/Mxiaobai-GYF/One-ledger`（`main` 分支，HEAD = `b484f2c74ae9d16e7583fa55ca021c0fde871004`，提交时间 `2026-12-14T04:36:33Z`）。
> **核查方式**：在二元验证报告的基础上，对 GitHub 线上仓库根目录、`README.md`、`CHANGELOG.md`、`src/`、`server/`、`public/`、`scripts/` 及 `android/` 源码进行三次逐项交叉核对。

## 0. 一句话结论

二次核查报告的核心结论**基本属实**，但三次核查额外发现 **1 个影响 AI 对账正确性的严重代码 Bug**（`buildDataset` 误用 `item.type` 判断收支，而记录实际字段为 `item.kind`）、**3 处遗漏的文档自相矛盾/夸大描述**，以及 **2 处原报告自身的细节偏差**。

建议按本报告第 5 节的 **A 组（纯文档修正）** 与 **B 组（代码缺陷修复）** 分步落实。

---

## 1. 功能不存在或与 README 描述不符项

### 1.1 【严重】自定义分类增删不存在（且无独立「分类页」）

- **README / CHANGELOG 原文**：「分类页：支出 / 收入分栏，自定义分类增删。」
- **代码事实**：`src/App.jsx` 仅包含 4 个 Tab（首页 / 账单 / 统计 / 问一问），**不存在独立的分类页**；分类为 `src/data.js` 中的静态常量（支出 12 个 + 收入 3 个，共 15 个），全仓库没有任何新增或删除分类的逻辑。
- **修法**：二选一 —— (a) 改 README/CHANGELOG 文案（见 A-1，**推荐**，改动成本最低）；(b) 自行实现运行时分类持久化与统计重算。

### 1.2 【严重】CSV 导出与导入均不存在

- **README 原文**：「**数据**：全部存 localStorage（`one-ledger.records.v2`），刷新不丢；支持 CSV 导出、清空。」
- **代码事实**：`src/` 与 `server/` 中**没有任何 CSV 导出或导入代码**；仅在 `src/App.jsx` 的 `WipeDialog` 中实现了「清空本月账单」（需输入「清空」二字确认）。
- **修法**：见 A-2 与 B-13。

### 1.3 【中等】首页模块与「近半年柱状图」描述严重不符

- **README / CHANGELOG 原文**：「**首页**：月份切换、收支与结余、支出排行、**近半年**柱状图、最近记录、分类占比环图。」
- **代码事实**：`HomePage` 实际仅展示**当月总支出、今日收支、日均支出、`MiniBars` 迷你柱状图、本月按天账单**。其中 `miniBars` 实为**当月截至今天最多最近 14 天的逐日支出柱状图**：
  ```js
  const miniBars = barSeries(period, expense).filter((bar) => bar.key <= todayISO).slice(-14)
  ```
  首页并无月份切换、收支结余汇总、支出排行、近半年柱状图或分类占比环图。
- **修法**：见 A-3。

### 1.4 【中等】喂给模型的上下文中无「分类排行」，且演示数据非「两年」

- **README 原文**：「按月收支汇总、**分类排行**、逐条明细（演示数据 700+ 条 / 约 1.5 万 token）」；快速开始另称演示数据为「700+ 条**两年**模拟记录」。
- **代码事实**：
  1. `src/api.js` 的 `buildDataset` 仅输出本月摘要（支出/收入/结余/日均支出）、各月合计及按月倒序排列的逐条明细，**不包含分类排行或分类合计**（且逐条明细格式化存在字段名 Bug，见第 4.1 节）。
  2. `src/data.js` 的 `buildDemoRecords` 生成过去 11 个月 + 当月，共 **12 个月（1 年）**的记录，而非两年。
- **修法**：见 A-4、A-8 及 B-14。

### 1.5 【最需重视】`runTool` 参数校验并未严格拦截非法分类与非法日期

- **README 原文**：「每个调用都要过一遍 `runTool` 的参数校验（金额必须为正、**分类必须在账本里存在**、日期必须是 `YYYY-MM-DD`）……校验不过就返回失败原因，账本不动。」
- **代码事实**：仅「金额必须为正」会拦截报错；其余两项均存在静默兜底：
  - **分类**：`src/tools.js` 的 `resolveCategory` 为四级匹配 —— ① `name` 精确匹配 → ② `id` 匹配 → ③ `ALIASES` 别名 → ④ **`includes` 包含关系模糊兜底**。传入不存在的分类名时，可能会被静默归入错误分类。
  - **日期**：`add_record` 遇到不匹配 `/^\d{4}-\d{2}-\d{2}$/` 的日期时**静默回退为 `todayOf()`**；`update_record` 遇到非法日期时**静默忽略并保留原日期**；且均不校验日历合法性（如 `2026-02-31`、`2026-13-45`）。
- **修法**：见 B-9、B-10。

---

## 2. 文档事实错误与自相矛盾项（改文案即可）

| # | 文档位置与原文 | 实际情况（三次核查确认） | 修法 |
| --- | --- | --- | --- |
| 2.1 | README：`one-ledger.records.v2` | `src/App.jsx` 第 47 行为 `STORAGE_KEY = 'ledger.records.v3'`（另有 `META_KEY = 'ledger.meta.v3'`），CHANGELOG 的 v3 正确 | A-2 |
| 2.2 | README：`builds/OneLedger-1.0.0-release.apk`；CHANGELOG：`builds/OneLedger-1.0.0-web.zip` | 仓库根目录**不存在 `builds/` 目录**，安装包与分发包应指向 GitHub Releases | A-5 |
| 2.3 | `src/api.js` `buildSystemPrompt()` | 首行仍硬编码旧品牌名：`你是「大肥鱼记账」里的记账助手` | A-7 |
| 2.4 | README 目录结构 `src/` | 仅列举 5 个文件，漏列 `endpoints.js`、`icons.jsx`、`main.jsx`、`native.js`、`splash.jsx`、**`words.js`**（注：实际为 `.js` 非 `.jsx`） | A-6 |
| 2.5 | CHANGELOG 文末章节 | 最新提交 `b484f2c` 已删除 iOS 目标且 CHANGELOG 顶部已记录移除，但文末仍残留「iOS 与 PWA（2026-12-14 增补）」章节，前后自相矛盾 | A-8 |
| 2.6 | README 快速开始 | 称演示数据为「两年模拟记录」，实际 `buildDemoRecords` 仅生成 **12 个月（1 年）** | A-8 |
| 2.7 | README / CHANGELOG 统计页 | 均宣称有「分类日曲线」，但 `LedgerPage` 图表模式实际仅含 `TrendChart`（周期趋势柱状图）与 `Donut`（环形图）+ 排行，未见独立「分类日曲线」 | A-9 |

---

## 3. 经三次核查确认属实的描述

- **内置 7 个工具**：`add_record`、`update_record`、`delete_records`、`delete_recent`、`query_records`、`wipe_month`、`reset_demo_data` 均存在。
- **`query_records` 上限 100 条**：`Math.max(1, Math.min(100, Number(args.limit) || 30))` 属实。
- **撤销快照回滚**：`ChatPage` 通过 `undoRef` 在首次 `commit` 前保存整轮操作前 `records` 快照，点击「撤销」可恢复（含 `wipe_month` 与 `reset_demo_data`）。
- **无 Key 退回本地规则问答**：走 `src/data.js` 的 `answerQuestion()`（但仅限当月/当天，见 4.3）。
- **PWA 与安卓端配置**：`public/sw.js` 与 `public/manifest.webmanifest` 存在；`src/native.js` 的 `nativeChat()` 通过 `CapacitorHttp.request` 直连 `https://api.deepseek.com/chat/completions`；`android/app/build.gradle` 为 `versionCode 3`、`versionName "1.0.0"`、`abiFilters 'arm64-v8a', 'armeabi-v7a'`；`MainActivity.java` 在 `onCreate`、`onResume`（含 700ms/1500ms 延迟补设）、`onWindowFocusChanged` 三处调用 `applyEdgeToEdge()`；`scripts/fetch-vosk-model.ps1` 存在。

---

## 4. 代码真实缺陷（影响账本与 AI 数据正确性，建议优先修）

### 4.1 【高・新增发现】`buildDataset` 收支字段判断写错（`item.type` vs `item.kind`）

- **位置**：`src/api.js` `buildDataset` 逐条明细格式化逻辑。
- **问题**：代码使用 `item.type === 'income'` 判断该条记录是收入还是支出，但账本记录对象实际的收支字段名是 **`item.kind`**（`'income'` / `'expense'`）。
- **后果**：`item.type` 恒为 `undefined`，导致传给 DeepSeek 的逐条明细中**所有收入记录的收支前缀全部被误判为支出**，AI 读数与对账结果必然出错。
- **修法**：见任务单 B-14。

### 4.2 【高】分类重名「转账」

- **位置**：`src/data.js`（`EXPENSE_CATEGORIES` 与 `INCOME_CATEGORIES`）。
- **问题**：支出中有 `{ id: 'transfer', name: '转账' }`，收入中有 `{ id: 'transferIn', name: '转账' }`，中文名完全相同。
- **后果**：`resolveCategory('转账')` 永远命中排在前面的支出分类 `transfer`；`buildDataset` 给模型的分类清单也会出现两个「转账」，模型无法区分。
- **修法**：见任务单 B-11。

### 4.3 【高】本地规则问答跨月提问静默答成本月

- **位置**：`src/data.js` `answerQuestion()`。
- **问题**：固定按 `monthPeriod = periodOf('month', TODAY)` 和 `TODAY` 过滤记录。提问「我上个月交通花了多少」时，不会报错或提示，而是静默返回**本月**数据。
- **修法**：见任务单 B-12。

### 4.4 【中】非法日期静默回退或忽略

- **位置**：`src/tools.js` `add_record` / `update_record`。
- **问题**：`add_record` 对不合规日期静默回退为今天，`update_record` 对不合规日期静默忽略，且均不校验日期在日历上是否真实存在（如 `2026-02-31`、`2026-13-45`）。
- **修法**：见任务单 B-10。

---

## 5. 给 Coding Agent 的完整修复任务单（可直接复制）

```text
任务：修正 One Ledger 仓库中文档与实现不符之处，并修复 4 个真实代码缺陷。
仓库：Mxiaobai-GYF/One-ledger  分支：main
原则：A 组只改文档/文案（含系统提示词品牌名）不动业务逻辑；B 组改代码，每条改完都需有可复现的验证用例。

── A 组：改文档与品牌文案（不动业务逻辑）────────────────
A-1 「分类页：支出 / 收入分栏，自定义分类增删」
    → 改为「内置 15 个分类（支出 12 / 收入 3），当前不支持自定义增删，无独立分类页」。
    同步修正 README.md 与 CHANGELOG.md。

A-2 「数据：…支持 CSV 导出、清空」与存储键名
    → 改为「数据全部存本机 localStorage（ledger.records.v3），刷新不丢；支持清空当月账单。CSV 导入导出尚未实现」。

A-3 「首页：月份切换、收支与结余、支出排行、近半年柱状图、最近记录、分类占比环图」
    → 改为首页实际展示内容：「当月总支出、今日收支、日均支出、本月最近 14 天逐日迷你柱状图、本月按天账单」。

A-4 「按月收支汇总、分类排行、逐条明细」
    → 删掉「分类排行」，改为「本月摘要、各月合计、逐条明细」。

A-5 删除或修正 `builds/` 路径
    → 仓库内不存在 builds/ 目录。修正 README.md 中的 `builds/OneLedger-1.0.0-release.apk` 与 CHANGELOG.md 中的 `builds/OneLedger-1.0.0-web.zip`，统一引导至 GitHub Releases。

A-6 README.md 目录结构 `src/` 补齐全部 12 个文件：
    App.jsx、api.js、data.js、endpoints.js、icons.jsx、main.jsx、native.js、splash.jsx、styles.css、tools.js、voice.js、words.js（注意是 words.js）。

A-7 全局检索「大肥鱼」，将 `src/api.js` 中 `buildSystemPrompt()` 首行
    「你是「大肥鱼记账」里的记账助手」改为「你是「One Ledger」里的记账助手」，并清理其余残留旧品牌文案。

A-8 修正其余两处文档事实矛盾：
    1) README 快速开始中演示数据「700+ 条两年模拟记录」改为「12 个月（1 年）模拟记录」。
    2) 删除 CHANGELOG.md 文末已过时的「iOS 与 PWA（2026-12-14 增补）」章节（iOS 目标已于 b484f2c 移除）。

A-9 README.md 与 CHANGELOG.md 中统计页描述删掉不存在的「分类日曲线」，保留「周期趋势柱状图（TrendChart）+ 收支结构环形图（Donut）+ 排行」。

── B 组：修复代码缺陷（修完后同步核对 README）──────────
B-9  src/tools.js resolveCategory：
     去掉最后一级按分类名 `includes` 模糊包含的兜底；或改为命中模糊匹配时返回 `needsConfirm: true` 标记，并在 `add_record` / `update_record` 返回值中明确写出「已归入 XX（请确认）」，禁止静默写入错误分类。

B-10 src/tools.js add_record / update_record：
     区分「未传日期（空值）」与「传入非法日期」：
     - `add_record` 未传日期时才默认今天；传入非法格式或日历不存在的日期（如 2026-13-45、2026-02-31）时 `return fail(...)` 明确报错。
     - `update_record` 传入非法日期时同样 `return fail(...)` 报错，不得静默忽略。
     - 同样校验 `time` 字段（合法 `HH:mm`，小时 00-23、分钟 00-59）。

B-11 src/data.js：解决「转账」重名。
     将收入侧 `transferIn` 的中文 `name` 改为「转入」（或结合 `kind` 在 `resolveCategory` 中消歧），确保 `buildDataset` 给模型的分类清单不出现重名。

B-12 src/data.js answerQuestion：
     支持识别「上个月 / 上月 / 某年某月 / 昨天」等常见时间词；对于无法解析的跨月/历史周期查询，明确提示当前本地规则问答仅支持当月与今天，禁止静默返回本月数据。

B-13 CSV 导出/导入（二选一：按 A-2 明确标注未实现；或补齐实现）：
     若实现 CSV 导出，需带 UTF-8 BOM 防 Excel 中文乱码；若实现导入，复用 `runTool` 校验与撤销快照机制。

B-14 【必须修复】src/api.js buildDataset：
     排查逐条明细格式化逻辑，将误写的 `item.type === 'income'` 修正为 `item.kind === 'income'`，确保收入与支出记录在发送给模型的上下文中符号/类型完全准确。

── 验收标准 ─────────────────────────────────
1. 每条改动后 `npm run build` 无报错通过。
2. B-14 用例：构造含 1 笔 `kind: 'income'` 与 1 笔 `kind: 'expense'` 的记录传入 `buildDataset`，输出文本中两笔记录的收支标识必须准确区分，不得全部按支出处理。
3. B-9 用例：让 AI 记一笔不在分类表中的账目，系统不得静默归入错误分类，需报错或显式提示不确定需确认。
4. B-10 用例：向 `add_record` / `update_record` 传入 `2026-13-45`、`2026-02-31`，必须返回明确错误；`add_record` 传空日期仍按今天处理。
5. B-12 用例：调用 `answerQuestion(records, '我上个月交通花了多少')`，答案必须匹配上个月或明确提示不支持该周期，不得静默返回本月统计。
6. 全部改完后重跑第 6 节复核脚本，确认文档与源码完全一致。
```

---

## 6. 复核脚本（改完后在仓库根目录运行）

```bash
echo '--- 存储键 ---';           grep -n "STORAGE_KEY" src/App.jsx
echo '--- CSV 实现 ---';         grep -rni 'csv' src/ server/ || echo '  仍无 CSV 实现'
echo '--- 自定义分类 ---';       grep -rnE 'addCategory|removeCategory|setCategories' src/ || echo '  仍无自定义分类'
echo '--- 首页柱状图区间 ---';    grep -n 'miniBars' src/App.jsx
echo '--- buildDataset 字段 ---'; grep -n 'item\.type\|item\.kind' src/api.js
echo '--- 旧品牌名残留 ---';     grep -rn '大肥鱼' src/ || echo '  已清理'
echo '--- builds 引用残留 ---';  grep -rn 'builds/' README.md CHANGELOG.md || echo '  已清理'
echo '--- 重名分类 ---';
node --input-type=module -e "import {CATEGORIES} from './src/data.js';const m={};CATEGORIES.forEach(c=>m[c.name]=(m[c.name]||0)+1);console.log(Object.entries(m).filter(([,n])=>n>1))"
echo '--- 跨月提问 ---';
node --input-type=module -e "import {buildDemoRecords,answerQuestion} from './src/data.js';console.log(answerQuestion(buildDemoRecords(),'我上个月交通花了多少'))"
```
