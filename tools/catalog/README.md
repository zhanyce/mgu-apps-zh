# MGU Store 自动发布

车机添加 GitHub 仓库 `zhanyce/mgu-apps-zh` 并选择 Releases。不要把下面的 JSON 另加成第二个 HTTPS 应用源。切换和回退步骤见[首页](../../README.md#添加软件源)。

- [发布记录](https://github.com/zhanyce/mgu-apps-zh/actions/workflows/catalog.yml)
- [当前目录](https://github.com/zhanyce/mgu-apps-zh/releases/download/catalog/catalog.json)
- [MGU Store 的 Catalog 格式](https://github.com/robertnisipeanu/mgu-store/blob/b744890f90ada37226336b132d726242be85c177/docs/PUBLISHING.md#2-catalog)

## 如何更新

1. 先把源码、中文资源和构建配置纳入仓库。新应用要在根目录 `mgu-repo.json` 注册，更新应用要保持 ID 和类型，同步提高清单与包内版本。完整列出构建脚本和共享输入，保持依赖可用。更新 `data/apps.json` 并运行首页的维护检查。
2. 推送到 `main` 后，GitHub Actions 自动读取全量清单。版本和构建输入都未改变的组件复用原包。共享输入变化时复核受影响的组件。产物发生变化而版本没升、降级、撤销原 ID、依赖不足或有任何一个包校验失败时，停止发布。仅修改说明且无需更新目录时不发新包。
3. 构建任务只读源码，不使用车机 SDK。脚本应用打成预构建包，安装时通过车机已有的 SDK 补齐。声明为 `build: unit` 的应用保留原格式，车机下载独立源码包后构建。工具保留清单、文件摘要和权限。
4. 发布任务使用仓库自带的短期令牌，校验产物并上传附件。附件校验通过后才换入 `catalog` 发行版的 `catalog.json`。切换期间可能有短暂的目录请求失败，稍后刷新即可。
5. 每天 UTC 04:37 另做一次补跑，也能在 Actions 里选 Run workflow → main。脚本只处理已提交到本仓库的版本，不会自行引入第三方新代码或指挥车机安装。

## 发布批次编号

Release 标题采用 `vYYYY.MM.DD.N`，日期按北京时间计算。每天从 1 开始，同日取已发布的最大序号加 1。例如，12 月 19 日的前两批是 `v2026.12.19.1`、`v2026.12.19.2`，次日首批是 `v2026.12.20.1`。草稿和无变化的补跑不占号。已发布批次重试时沿用原编号。

应用仍使用各自的三段版本号。下载地址使用 `packages-<完整提交号>` 标签，未变更的包可能仍引用更早的批次。请保留历史标签、附件和每批的完整目录。

## 验证与恢复

- 在 Actions 查看构建数、复用数、目录字节数及发布结果。目录使用 Store 的 4 MiB 限制，不依赖分支源的递归文件清单。原分支源的容量限制仍适用，单独执行 `python3 tools/check_source_repo.py` 检查。
- 上传出错时重跑同一个任务。已成功上传的同名附件会先校验再复用。目录切换出错时尝试恢复上版。若在改名中途强制终止，下一次发布会尝试恢复旧目录，恢复后再从最新 main 重跑。不要手动覆盖同版本的包。
- 已发布版本出现运行问题时，修复或还原对应应用的源码，再提高版本号提交。车机不会因切换源自动降级。车机安装和适配需另行实测。
- 本机可在干净的提交上运行以下命令。需要 Python 3.10+、Node.js、Git 和 curl，输出目录必须在仓库外且为空。全量构建会下载固定版本的商店工具及个别项目的外部依赖。

```sh
python3 tools/catalog/test_catalog.py
python3 tools/catalog/build_catalog.py --output "$(mktemp -d)"
python3 tools/catalog/build_catalog.py --incremental --output "$(mktemp -d)"
```
