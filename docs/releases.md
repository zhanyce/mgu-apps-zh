# MGU Store Releases 自动打包与 ID7 接口检查

维护者把新增或更新的应用提交到 `main` 后，[发布工作流](../.github/workflows/catalog.yml)会构建有变化的包，检查车机接口，上传通过检查的包，最后切换[在线目录](https://github.com/zhanyce/mgu-apps-zh/releases/download/catalog/catalog.json)。车机仍由车主在商店中操作更新。日常打包不需要连接 ENET。

## 维护应用

1. 新增应用时，在 [mgu-repo.json](../mgu-repo.json) 注册唯一 ID、类型、路径、依赖和所有共享构建输入。按原项目记录固定提交、来源和校验值，维护中文资源。
2. 更新应用时，保留 ID 和类型，提高本源使用的三段版本号。脚本应用以 `store-source.json` 中的 `version` 作为本源版本，`upstreamVersion` 仍对应上游源码。车机构建的应用同步维护 `mgu-app.json`、包清单和界面版本。不得原地覆盖线上同版本附件。
3. 更新 [data/apps.json](../data/apps.json)。应用原名默认取自 `app.json` 的 `title`。如果该字段缺失或已翻译，请在 `data/apps.json` 的 `originalTitle` 中填写上游清单或车机菜单中的原名。在 [changes.zh-CN.json](../tools/catalog/changes.zh-CN.json) 为升级的应用添加 `应用ID@新版本` 的中文说明。新增应用默认使用中文简介。
4. 在仓库根目录生成索引并通过检查，检查 Git 差异后再提交。应用来源、工具源及商店中的已安装记录相互独立。工作流只处理已提交的输入，不轮询第三方仓库抓取新版本。

```sh
python3 tools/build.py index
python3 tools/build.py check
python3 tools/check_source_repo.py
python3 tools/maintain.py impact
python3 tools/maintain.py capacity
python3 tools/test_maintain.py
npm ci --prefix tools/catalog --ignore-scripts --no-audit --no-fund
python3 tools/catalog/test_modules.py
python3 tools/catalog/test_catalog.py
python3 tools/catalog/test_someip.py
```

## 容量检查与源码归档

在仓库根目录执行 [maintain.py](../tools/maintain.py)。默认读取本地文件，不下载应用，也不改动 Git 暂存区。

| 要检查的内容 | 命令 |
| --- | --- |
| 从 `HEAD` 到当前工作区，哪些组件的构建输入有变化 | `python3 tools/maintain.py impact` |
| 假设修改某个共享脚本，会涉及哪些组件 | `python3 tools/maintain.py impact tools/build.py` |
| 比较上次提交与当前工作区，输出组件 ID | `python3 tools/maintain.py impact --base HEAD^ --json` |
| 查看文件最多的项目、体积最大的文件和内容重复的文件 | `python3 tools/maintain.py audit --top 10` |
| 查看分支源容量，达到预警线时返回非零状态 | `python3 tools/maintain.py capacity --strict` |

`impact` 读取发布脚本使用的应用目录、构建脚本和共享输入，并逐项比较 `mgu-repo.json`。它包含未跟踪且未被忽略的文件、已暂存的改动和删除的文件。指定路径时只估算这些路径的影响。最终重建范围由发布脚本按线上目录、版本和 Git 对象确定。三个查询命令都支持 `--json`，体积单位为字节。重复体积按检出后的文件计算，Git 已按内容复用对象。

### 查看容量预警

分支源和 Releases 使用不同的清单。检查线上发布目录时只需下载一个 JSON 文件。

```sh
mkdir -p .cache
curl --proto '=https' -fsSL --max-time 45 --max-filesize 4194304 \
  https://github.com/zhanyce/mgu-apps-zh/releases/download/catalog/catalog.json \
  -o .cache/catalog.json
python3 tools/maintain.py capacity --catalog .cache/catalog.json
```

| 检查项 | 上限 | 接近上限时优先检查 |
| --- | ---: | --- |
| GitHub 递归文件清单，含文件和目录，按响应格式估算 | 4 MiB | 文件数量、目录层级、重复的静态素材。网站生成结果只放在构建目录。 |
| 分支源 `mgu-repo.json` | 1 MiB | 运行 `python3 tools/maintain.py compact` 预估可节省的字节。加 `--write` 后仅在体积减小时写入，使用制表符缩进，保留字段顺序。 |
| 单个组件按路径下载的文件 | 400 个 | 检查共享输入范围，同一文件按路径只计一次。 |
| Releases 的 `catalog.json` | 4 MiB | 精简重复说明，将长文放到应用详情页。 |
| 目录中单个 `.tgz` 的压缩体积 | 32 MiB | 检查该包内的大文件和重复资源。 |
| 发布校验中单包解压后的文件总量 | 200 MiB | 只统计本次输出的安装包，不下载复用的旧包。 |

达到 85% 时预警，达到 95% 时标为临界，超过上限时返回 1。默认预警和临界均返回 0，`--strict` 将它们改为 2。运行增量构建后，可将 `out` 设为实际输出目录，执行 `python3 tools/maintain.py capacity --catalog "$out/catalog.json" --packages "$out"`。无变化时输出目录为空，直接使用线上目录检查。

现有发布工作流会把容量报告写入 Actions 摘要。优先检查本次生成的目录，没有新目录时读取线上目录。读取失败时仍检查分支源。该步骤单独报告问题，不改变发布条件和原有校验。

### 核对静态资源归档

只合并由同一组组件下载的素材。使用现有 `tools/build_source_app.py` 的应用会在临时构建目录里展开 `store-files.tar.gz`。保留应用入口、清单、图标、许可、翻译和来源文件的原路径。检查归档时使用新建的临时目录。

```sh
archive=sources/projects/samagotia--idrive7/apps/samagotia_clusters/cluster/f82/store-files.tar.gz
work=$(mktemp -d)
python3 tools/source_archive.py --list "$archive"
python3 tools/source_archive.py "$archive" "$work/files"
python3 tools/source_archive.py --verify "$archive" "$work/files"
python3 tools/source_archive.py "$work/files" "$work/store-files.tar.gz"
python3 tools/source_archive.py --verify "$work/store-files.tar.gz" "$work/files"
```

`--verify` 比较相对路径、文件内容和可执行权限。归档和展开命令都要求目标尚不存在。整理后运行 `python3 tools/check_source_repo.py` 检查路径冲突及组件下载范围，再对照原包校验 SHA-256。仅归档导致的源码指纹变化会触发一次重建，安装包相同时复用原附件。

## 自动发布顺序

| 阶段 | 动作 | 出现问题时 |
| --- | --- | --- |
| 触发与选包 | 推送到 `main`、在 Actions 手动选择 `main`，或每天北京时间 12 时 37 分补跑。按 ID、版本和源码输入指纹与线上目录比较。 | 无变化的包沿用原下载地址和 SHA-256。禁止无意删除 ID、降级或同版本换包。 |
| 只读构建 | [build_catalog.py](../tools/catalog/build_catalog.py) 使用固定版本、校验过摘要的商店解析器。脚本包在临时目录构建，车机构建包保留源码树结构，工具按原清单打包。 | 身份、依赖、路径或 SDK 检查失败就终止。 |
| ID7 适配 | 对本次构建的 ID7 应用，读取实际包内的 SOME/IP 清单，按下表处理。修改后重新打包，再计算大小和 SHA-256。 | 必需能力不满足时打印应用、接口和成员，整个批次停止。 |
| 验收 | [release_spec.py](../tools/catalog/release_spec.py) 重读最终压缩包，严格校验。商店解析器核对自动选择和显式 Releases 两个入口、组件 ID、安装状态和 4 MiB 目录限制。 | 校验不通过时保留原在线目录。 |
| 发布 | 只有 `main` 的发布任务有写权限。它重新核对提交和线上目录基线，独立复查待上传包，校验附件，生成中文日志，最后切换固定的 `catalog/catalog.json`。 | 基线改变时重新构建。中断恢复见[发布与故障恢复](../tools/catalog/README.md)。 |

批次标题按北京时间使用 `vYYYY.MM.DD.N`，[最新版本](https://github.com/zhanyce/mgu-apps-zh/releases/latest) 指向最近发布的应用批次。新附件位于 `packages-vYYYYMMDDHHmmss-<提交号>`，时间取提交的 UTC 时间。保留历史批次供未改动的应用继续下载。分支源 `main` 仍可用，继续遵循分支源的文件清单限制。仅更换兼容性基准不会覆盖历史安装包，需要让已发布应用获得修复时应提高其版本并重新发布。

## 接口适配规则

[兼容性检查](../tools/catalog/someip.py)覆盖预构建包的根目录、`package/` 和 `mgu-app.json` 指定的 `tree`。优先使用 `package.json` 中的 `oapAppSettings.someipManifest`，默认读取 `manifest.json`。同时支持 ID7 和 ID8 的包按 ID7 基准检查。仅面向 ID8 的包和工具不套用该基准。

| 声明 | 自动处理 |
| --- | --- |
| 必需接口与服务 | 核对 `proxies` 和 `services`、实例映射、实例名称、方法、广播、字段及访问方式。缺失或声明无效时停止发布。保留通配符和商店的动态用户实例占位符。 |
| 可选功能 | 在应用目录的 `app.json` 中，`signals[接口名]._optional` 应说明缺失时会失去什么功能，程序本身须能降级。构建时只删基准缺少的声明，保留有效部分。实例或成员全部失效时移除对应的可选请求，避免扩大访问范围。 |
| 字段权限 | 分别检查读取 `r`、写入 `w`、订阅 `s`。例如可选字段声明 `rs` 而只有通知时，保留 `s`。不增加权限，不替换成其他实例。 |
| 已核实的旧版兼容处理 | [id7-reviewed.json](../tools/catalog/id7-reviewed.json) 仅按精确的 ID、版本、接口和成员生效。字段使用 `[原访问方式, 剩余访问方式]`。旧版的订阅型读数允许在保留通知时去掉不可用的读取，乙醇应用允许去掉可选调试成员。版本变化后需要重新检查这些例外，不会自动沿用。 |
| 复查 | 日志列出本批适配内容，Actions 摘要显示检查数量及涉及的应用。使用相关 Kit 的包在 `javascript/kit/missing-interfaces.json` 记录降级原因。上传前只读最终清单，不再使用可选规则或例外。 |

自动适配限于接口声明。遇到程序必须依赖的能力缺失时，应补充可验证的降级逻辑或修复应用，保留车机安装器的原有校验。不能通过标记全部接口为可选来代替修复。

## 启动依赖检查

每次新增或重建应用时，只读构建任务用锁定版本的 Acorn 解析包内 JavaScript。预构建应用从实际入口向下查找，车机构建应用按商店的文件名映射检查声明的模块。模块顶层直接调用的相对路径 `require` 缺文件时，日志列出应用 ID、引用文件、行号和缺少的模块，整批停止发布。检查过程不执行第三方应用代码。

条件分支、带异常处理的可选加载、函数内延迟加载、动态拼接路径和车机提供的 SDK 仍需单独验证。更新应用时还要对照上游构建入口，尤其是额外复制的公共库。Freeway6 的四款应用要把 `lib/ev_*.js` 放入包内 `javascript/`。TJM 两款仪表在上游未提供语言、驾驶员配置或联网封面扩展时使用基础功能。

构建和上传前都检查实际安装包。Kit 的 `javascript/kit/mgu.js` 如果加载 `./wheel`，同目录必须有非空的 `wheel.js`，否则停止发布。换挡提示 2.1.35 和氛围灯设置 2.8.23 补齐了对应上游版本的模块。此项检查只覆盖该启动依赖，实车显示与操作仍需单独验证。

## 兼容性基准

[id7.profile](../tools/catalog/id7.profile) 对应一套 iDrive 7 固件的静态接口能力，另一个车型或固件版本可能有差异。生成器展开继承关系，对接口、实例名称和成员的组合计算 SHA-256 并保留前 128 位，记录存在性和读写订阅标志。索引支持验证已知名称。不要将它当作加密存储。它不含原始接口文件、实例数值、VIN、车主账户、车辆实时数据或 BMW SDK。构建不把该索引写入应用包。

如需更换基准，可在本地用有权使用的 ID7 接口定义生成候选索引。仅审查并提交静态索引，原始定义留在仓库外。生成器拒绝缺失基类和异常继承链，读取器校验格式与内容摘要。

```sh
node tools/catalog/id7-profile.js < "$LOCAL_ID7_SCHEMA" > "$TMPDIR/id7.candidate"
```

更换前先比较差异，在测试分支用候选索引跑接口测试和全量构建，并检查所有触发降级的应用。新基准仅代表测试过的固件，不能保证其他车辆的运行效果。

## 本地复核与实车验证

在干净的测试提交上执行。需要 Python 3.10 或更高版本、Node.js、npm、Git 和 curl。每次输出到仓库外的新目录。增量构建读取当前在线目录，全量构建还会使用个别应用的固定外部依赖。

```sh
python3 tools/catalog/build_catalog.py --incremental --output "$(mktemp -d)"
python3 tools/catalog/build_catalog.py --output "$(mktemp -d)"
```

以换挡提示为例，`redline@2.1.33` 在该 ID7 基准上请求了不存在的 `de.bmw.body.Light.Indicators`。2.1.34 沿用上游 2.1.33 的应用代码，生成的清单保留 `StatusFunctionsIndicators` 和 `StatusFunctionsIndicators2` 两项订阅，移除不可用的可选字段。检查时应同时确认原包能复现该错误、新包能通过、其他应用附件地址与摘要保持不变。

车机已选 `zhanyce/mgu-apps-zh` 的「发布版本」时，停车后在「已安装」刷新，打开「换挡提示」，确认可用版本后单独更新。核对已安装版本、启动方式和原设置。若仍失败，请记录应用版本、提交号和完整报错，不要先卸载或清除数据。
