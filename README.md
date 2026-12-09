# 品牌声明证据台

合成网点指标的内部审校与公开声明档案，全部数据、企业示例与岗位为本机演示，无外部服务。
使用 Node.js 22.23.4、Rollup 3.29.5、Playwright Core 1.56.0。

- `npm start` 打开 http://127.0.0.1:4173，公开目录可服务端读取，编辑工作台位于 /office。各页面可加 `?mode=full` 比较整包。
- `npm run start:009` 以 `EVIDENCE_SEED=briefing` 启动，内置三项已刊发声明与 `BRIEF-2026-12` 第 1 版合订（RECYCLE 仍为更正前 76.0%），便于直接回查读者地址；默认 `npm start` 仍使用原始示例档案。
- `npm test` 执行来源、统计、审校、SQLite 事务、HTTP 与合订档案测试。
- `npm run build` 生成实际分包、整包及清单。
- `npm run acceptance` 启动实际 Chromium 1194 进行冷缓存 412 像素、720 Kib/s下行下的完整更正与发稿办理。可用 CHROMIUM_EXECUTABLE 指定预装浏览器路径。
- `npm run acceptance:009` 在同样的冷移动限速条件下办理三项声明月度合订：Chromium 核对单篇更正与无关刊发、回查两版（及护栏拦截后的第 3 版）合订各篇，并断言公开目录/合订首屏累计脚本传输不超过 4 KiB。

数据库默认 var/evidence.sqlite，可通过 EVIDENCE_DB 指定。一个工作区使用一个数据库。模拟角色 LIN 收录，YAN 编辑，ZHOU 审校，LU 刊发，仅用于本地演示。

每个网点、指标和月份是一条来源序列。新修订不删除旧版，迟来旧版不会取代当前。每期的比率按实际总分子与总分母计算，空样本与未提交分开。两期必须按相同网点比较，零总样本或者任一期有缺项时禁止送审。比例四舍五入到千分之一，百分点差从原数值计算后舍入。正式刊发依据必须与审校所见相同。任何有关来源更新都要求重新核校。旧刊发内容及来源保持按原版查看，重发则显示旧版已被替代。

## HTTP
GET /api/catalog、/api/sources（可用 site,metric,period,history=1）；POST /api/sources 传 site,metric,period,revision,document,summary,numerator,denominator。
POST /api/measure 预览（metric,period,baseline 可空,scope 网点编号数组）。
GET /api/work 和 /api/work/RECYCLE，POST /api/work 新建草稿（同预览字段另加 id,title,copy）。
POST /api/work/RECYCLE/{edit,propose,review,publish,reopen} 提交 expected（声明版本）、fingerprint（所见事实）、note；edit 同新建字段，review 另含 verdict=approve 或 return。
所有办理写入附 actor 和 request（大写唯一编号）。相同输入与流水返回原办理结果。
GET /api/public、/api/public/RECYCLE/1（download=1 下载固定版本）、/api/compare/RECYCLE?prior=1&next=2。

## 月度合订简报（练习 009）
每月把三项已经正式刊发的声明合订成对外简报，合订期号形如 `BRIEF-2026-12`。读者地址：
- `/compilations` 合订索引；`/compilations/BRIEF-2026-12` 最新版；`/compilations/BRIEF-2026-12/1` 固定第 1 版（`/briefings/...`、`/compilation/...` 为同义别名）。
- 每页服务端直接列出每一篇**真正收录的刊发号**、比率与按该刊发包找回的来源材料表，无需等待脚本；默认拆包首屏只加载 entry（实测传输约 1.2 KiB，预算 4 KiB），合订办理界面在 /office 的「合订简报」页，逻辑在独立动态块 `binding-*.js`。
- `GET /api/compilations` 返回各期与可选择的全部刊发版目录；`GET /api/compilations/BRIEF-2026-12?version=1`（或 `/api/compilations/BRIEF-2026-12/1`，`download=1` 下载该版合订 JSON）回查任意版本各篇钉号。
- `POST /api/compilations/preview` 提交 `{items:[{id,release}×3]}` 返回每篇实时状态与阻断项；`POST /api/compilations`（YAN 建第 1 版）与 `POST /api/compilations/BRIEF-2026-12/reissue`（带 `expected` 最新版本号）办理重发。所有办理同样写 actor 与大写 request 流水，重放返回原结果。

合订不变量：每一版固定三项、同篇不重复，钉住 `(声明号,刊发号)`；已签发版本的钉号与冻结刊发包永远不被改写，旧版页面仍显示当时事实。重发时未改篇保留原刊发号，只把更正后重新审校刊发的篇目替换为新号。签发闸门要求每个钉住版本在办理当时都是 `current` 且与原证重算一致：若某篇证据已更新而尚未重新刊发（`recheck`）或钉的是被替代旧号（`superseded`），预览标红且签发返回 409 `compilation-gate`，不产生新版本——不会把尚有问题的版本悄悄当作新的有效全册；该篇重新核校刊发后即可用新号重发。

采集进度 /api/collection?period=2026-11 可按指标核对网点覆盖，零样本不是缺项。/api/impact?site=EAST&metric=reuse&period=2026-11&revision=1 查内部送审引用和已刊发版本。/api/register 支持 since、until、metric，download=1 导出公开目录。/api/verify/RECYCLE/1 按正式刊发引用找回旧版来源并重算，显示与原刊发是否一致。
