# MGU Store 自动发布

在车机上添加 GitHub 仓库 `zhanyce/mgu-apps-zh`。出现渠道选择时选 Releases，直接添加时核对独立的主源卡片。不要把下面的 JSON 另加成第二个 HTTPS 应用源。添加步骤见[首页](../../README.md#在车机中添加来源)。

- [发布记录](https://github.com/zhanyce/mgu-apps-zh/actions/workflows/catalog.yml)
- [自动打包流程与 ID7 接口兼容性检查](../../docs/releases.md)
- [当前目录](https://github.com/zhanyce/mgu-apps-zh/releases/download/catalog/catalog.json)
- [MGU Store 的 Catalog 格式](https://github.com/robertnisipeanu/mgu-store/blob/b744890f90ada37226336b132d726242be85c177/docs/PUBLISHING.md#2-catalog)

## 如何更新

1. 先按照[双仓库维护步骤](../../docs/releases.md#自动维护与发布)检出 `src`。新应用在 `src/mgu-repo.json` 注册，更新应用要保持 ID 和类型，同步提高清单与包内版本。完整列出构建脚本和共享输入，保持依赖可用。更新 `data/apps.json` 并运行首页的维护检查。
2. 先提交并发布源码，再更新主仓库 `src` 指针和索引。主仓库 `main` 的 GitHub Actions 按固定提交检出源码，读取构建清单。版本和构建输入都未改变的组件复用原包。共享输入变化时复核受影响的组件。产物发生变化而版本没升、降级、撤销原 ID、依赖不足或有任何一个包校验失败时，停止发布。仅修改说明且无需更新目录时不发新包。
3. 构建任务只读源码，不使用车机 SDK。脚本应用打成预构建包，安装时通过车机已有的 SDK 补齐。声明为 `build: unit` 的应用保留原格式，车机下载独立源码包后构建。工具保留清单、文件摘要和权限。
4. 发布任务使用仓库自带的短期令牌，校验产物并上传附件。附件校验通过后才换入 `catalog` 发行版的 `catalog.json`。切换期间可能有短暂的目录请求失败，稍后刷新即可。
5. 每天 UTC 04:37 另做一次补跑，也能在 Actions 里选 Run workflow → main。脚本只处理已提交到本仓库的版本，不会自行引入第三方新代码或指挥车机安装。

## 发布批次编号

每个新应用批次正式发布时自动标记为 Latest。[最新版本](https://github.com/zhanyce/mgu-apps-zh/releases/latest) 直达该批次。固定的 `catalog` 目录和已发布批次的重试不会改变这个入口。GitHub 的列表顺序可能与 Latest 标记不同。

Release 标题采用 `vYYYY.MM.DD.N`，日期按北京时间计算。每天从 1 开始，同日取已发布的最大序号加 1。例如，12 月 19 日的前两批是 `v2026.12.19.1`、`v2026.12.19.2`，次日首批是 `v2026.12.20.1`。草稿和无变化的补跑不占号。已发布批次重试时沿用原编号。

应用仍使用各自的三段版本号。新批次标签为 `packages-vYYYYMMDDHHmmss-<完整提交号>`，用 UTC 提交时间让标签按时间排序。同一提交重试时保持不变。未变更的包继续引用原批次，包括旧的 `packages-<完整提交号>`。请保留历史标签、附件和每批的完整目录。

## 中文更新日志

每次发布按应用 ID 比较上一份在线目录和本批待发布目录。新增应用列出版本和中文功能简介，更新应用列出原版本、新版本和具体变化。配套工具单独列出。版本未变化的应用不重复列出。版本号使用本源实际分发的版本。

每天维护时，根据上游提交、源码和中文译文的差异，在 [changes.zh-CN.json](changes.zh-CN.json) 中为每个升级的应用追加一条中文说明，键为 `应用ID@新版本`。例如 `redline@2.1.33` 对应换挡提示的 HUD 读数调整。只改译文或版本标识时据实说明。新增应用默认使用目录中的中文简介。保留已有记录，同一应用跨多个版本发布时会按版本顺序合并说明。

构建任务在 Actions 摘要中预览日志。升级缺少中文说明时会标出需要补充的键，线上目录保持不变。发布任务重新核对在线目录，发布时一并写入批次标题和正文并检查返回值。固定的 `catalog` 入口继续提供下载。

## 验证与恢复

- 在 Actions 查看构建数、复用数、目录字节数及发布结果。目录使用 Store 的 4 MiB 限制，不依赖分支源的递归文件清单。执行 `python3 tools/maintain.py capacity --catalog .cache/catalog.json` 检查已下载的正式目录。
- 使用商店解析器分别验证自动选取和显式指定 Releases，检查组件 ID 和类型与仓库一致，并确认换挡提示 2.1.17 可以发现更新。没有新包时也检查当前目录。
- 上传出错时重跑同一个任务。已成功上传的同名附件会先校验再复用。目录切换出错时尝试恢复上版。若在改名中途强制终止，下一次发布会尝试恢复旧目录，恢复后再从最新 main 重跑。不要手动覆盖同版本的包。
- 已发布版本出现运行问题时，修复或还原对应应用的源码，再提高版本号提交。车机不会因切换源自动降级。车机安装和适配需另行实测。
- 本机可在干净的提交上运行以下命令。需要 Python 3.10+、Node.js、npm、Git 和 curl，输出目录必须在仓库外且为空。全量构建会下载固定版本的商店工具及个别项目的外部依赖。

```sh
python3 tools/workspace.py
npm ci --prefix tools/catalog --ignore-scripts --no-audit --no-fund
python3 tools/catalog/test_modules.py
python3 tools/catalog/test_catalog.py
python3 tools/catalog/test_someip.py
python3 tools/catalog/build_catalog.py --output "$(mktemp -d)"
python3 tools/catalog/build_catalog.py --incremental --output "$(mktemp -d)"
```
