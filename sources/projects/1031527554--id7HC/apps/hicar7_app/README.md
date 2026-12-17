# hicar7_app — Store 可安装的应用壳（骨架）

这是 HiCar 车机端的 OAP 应用壳：连接页、连接码显示、设置、以及把画面交给
mgu-render 的视频通道、把触摸/旋钮取回来。

## 现在有什么

| 文件 | 作用 |
|---|---|
| [`mgu-app.json`](mgu-app.json) | 源码包清单：`tree: "package"`、模块入口 `src/app.js`、需要链的 oap-sdk 模块 |
| `package/package.json` | 包元数据：`main`、`mguHmi: ["ID7"]`、`oapAppSettings` |
| `package/rhmiData/application.json` | 应用与入口点声明（UUID、入口点、变体组） |
| [`src/app.js`](src/app.js) | 生命周期接线：**入口自启动**（`new` → `attach()` → `start()`）→ `initialized` 事件里上报 ACTIVE、`initialized()`、入口点映射 → 连服务 + 连渲染器 → 入口点执行 → 关闭清理（见 [`../../docs/app-shell.md`](../../docs/app-shell.md) §1.4） |
| [`src/state.js`](src/state.js) | 连接状态机与渲染/输入策略（纯逻辑，可离线单测） |
| [`src/protocol.js`](src/protocol.js) | 与原生服务的行分隔 JSON 协议（编码/拆行/客户端） |
| [`src/renderer.js`](src/renderer.js) | mgu-render 接线（视频/触摸/控制器/活着） |
| `lib/mgu_render_client.js` | **IterioDev 的 MIT 客户端 + 我们的修改**（24,085 B，sha256 `07965fb5…`；来源链与改动清单见 [`../../THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md)、[`../../docs/publishing.md`](../../docs/publishing.md)） |
| `test/*.test.js` | 离线单元测试；实现与验证细节见 [`../../docs/app-shell.md`](../../docs/app-shell.md) |

离线自检：

```sh
node tools/app/check-node8.js     # 车机 Node 8.16.2 的语法/API 闸门
node tools/app/run-tests.js       # 单元测试 + modules 清单与磁盘一致性
```

## 这四件早期缺口**都已补齐**（2026-12-16 复核，原表留给历史）

> 原表把 1–4 写成"必须在实机上补齐、本轮无法离线验证" ✗ —— 那早就不成立了：下面四条全部已离车做好，
> 并且各自都有门禁守着 ✓。**真正还差上车的只有一件事**：装上去**点开磁贴**看能不能进界面
> （2026-12-16 车主实测 0.1.2 点不开，根因与修法见 [`../../docs/app-shell.md`](../../docs/app-shell.md) §1.4）。

| ~~早期缺口~~ | 现状 |
|---|---|
| ~~`rhmiData/uiDescriptions/ID7/{application.xml,uiDescription.json}` 是生成物、还没产出~~ | ✅ **已产出**：[`tools/gen_rhmi.js`](tools/gen_rhmi.js) 表驱动生成（XML 与 JSON 出自同一张表），[`tools/test_rhmi.js`](tools/test_rhmi.js) **219 checks pass** 守住不变式（容器/组件/widget/`Focusable`/id 唯一/入口状态与图标可解析）✓ |
| ~~字符串与图标资源还没做~~ | ✅ **已有**：[`tools/locales.js`](tools/locales.js) 提供**与参照应用相同的 37 个 locale** 的 `texts`（含 `SID_HICAR7_TITLE` 等）；图标由 [`tools/make_icon.js`](tools/make_icon.js) 生成 **140×140 RGBA**（对齐上游真应用的 colorType）✓ |
| ~~`insertionStateId` 沿用示例值，必须在实机上确认~~ | ✅ **已对齐并离线校验**：`application.json` 的 `insertionStateId`/`insertionFocusId` 与生成的 `uiDescription.json` 里的 state 容器/组件号一致，由 `test_rhmi.js` 与 `app-link-dryrun`（执行段从 `uiDescription.json` 反查容器名）守着 ✓ |
| ~~`npm-shrinkwrap.json` 可能缺失~~ | ✅ **已在包里**（含真实内容），并进 `files[]`；`check-app-manifest.js` 断言它与 `mgu-app.json` 的 `version` 一致 ✓ |

## 验证路径

- 离线：`mgu-repo.json` 能被读、`mgu-app.json` 字段齐全、打包成 `.tgz` 的布局正确（见 [`../../docs/packaging.md`](../../docs/packaging.md)）；**启动协议**（自启动 → `initialized()` → 入口映射）由 `test/app_lifecycle.test.js` + `tools/build/app-link-dryrun.js` 的执行段守着（见 [`../../docs/app-shell.md`](../../docs/app-shell.md) §1.4）。
- 实机：装进车机后看 tile 是否出现、**并且点开它能进界面**（降级界面 = 标题 + 一行状态 + 一句提示）；
  "磁贴出现"**不算过** ✗。app manager 的注册是最终裁决；若仍转圈，按 [`../../docs/on-car-runbook.md`](../../docs/on-car-runbook.md) §1 的四行对照表定位（长按左上角 2 秒看日志浮层）。

## 许可

GPL-3.0-only。参考了 mgu-store 的 Store 应用（GPL-3.0-or-later）的**包结构**；其中
`lib/mgu_render_client.js` **既不是我们的原创、也不是"上游原样 vendored"** ✗ —— 它是
**MIT 的代码**（源头 `idrive7-apps` 的 `kit/runtime/renderd.js`，该仓库 remote 是
`cauliflowermossgrape/idrive7-apps`，文件注释里把作者记作 "IterioDev"），经 mgu-store 继续开发
（mgu-store 自己的 `THIRD_PARTY_NOTICES.md` 仍把该文件列为 **MIT**）之后，**再由本项目修改**
（去掉批量写路径与几个快速分支，**不改协议**）。来源链、改动清单与完整 MIT 文本见
[`../../THIRD_PARTY_NOTICES.md`](../../THIRD_PARTY_NOTICES.md)；该 MIT 声明也随本包内的 `NOTICE`
一起给出 ✓（`NOTICE` 是自足的，不依赖包外文件）。其余为本项目自写。
