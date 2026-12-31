# 每日维护中文应用源

在主仓库根目录执行下列命令。使用 Python 3.10 以上版本、Node.js、Git 和 curl。运行网站测试还需要 ICU 的 `uconv` 和完整的主仓库历史。[发布流程](releases.md#自动维护与发布)说明了两个仓库的职责和推送顺序。日常维护工具不会执行提交、推送或发布操作。

## 保存当前状态

从已核对的主仓库和源码提交开始。有本地改动时先保存工作，或在独立工作区操作。把 `cache` 指向可跨天保留的本地目录，在临时工作区中也使用同一缓存目录。

```sh
git submodule update --init --checkout -- src
git -C src fetch origin main
git -C src log --oneline HEAD..origin/main
python3 -B tools/workspace.py
npm ci --prefix tools/catalog --ignore-scripts --no-audit --no-fund
base=$(git rev-parse HEAD)
cache="$PWD/.cache/daily/upstream"
run=$(mktemp -d)
curl -qfsSL --proto '=https' --retry 2 --max-time 60 --max-filesize 4194304 \
  https://github.com/zhanyce/mgu-apps-zh/releases/download/catalog/catalog.json \
  -o "$run/before.json"
```

下列命令使用同一终端的 `base`、`cache`、`run`。每步用 `--report` 保存耗时和结果。默认路径为 `.cache/daily/<命令名>.json`。

## 筛选需要复核的上游

```sh
python3 -B tools/daily.py scan --cache "$cache" --report "$run/scan.json"
```

每次读取上游 HEAD 和标签，并搜索近期的 iDrive 7、MGU Store 和 BMW 小组件项目。只复用相同仓库、完整提交号、路径下且摘要正确的清单。分支或标签读取失败会重试，失败的请求不会写入成功缓存。清空缓存后可以重新扫描。

- 读 `errors` 定位失败来源。退出码 2 表示扫描结果不完整，保留相应项目当前可用版本，继续检查成功项目。出现限流时可用 GitHub 搜索工具取得结果，将仓库名数组保存到文件并传给 `--candidates`。例如 `["owner/repository"]`。空数组只检查已登记来源。
- 读 `changes` 比较已固定的提交、上游版本和当前版本。其中 `diff` 列出上游清单与本地原文清单值不同的字段。相同版本也需检查源码差异。`manual` 列出路径或 ID 未匹配的项目，需查看原项目布局及正式发行。
- 读 `updatedTags`、`removedTags` 和 `tagVersions` 检查新增、移动或删除的标签。首次运行会列出全部标签。核实正式版、预发行标记和附件的实际大小与 SHA-256。标准运行组件和 Cockpit+ 使用独立目录。
- 读 `candidate`、`newIds` 和 `conflicts` 复核候选仓库、新组件和同名 ID。收录前继续核实原项目、许可、依赖、ID7 兼容性和中文适配。工具不执行搜索结果里的第三方脚本。

## 核对运行组件

```sh
python3 -B tools/daily.py runtime --report "$run/runtime.json"
```

工具按来源和 ID 分开核对标准源与 Cockpit+。每个仓库查看最近 20 条发布记录，从中筛选正式发行且已上传的同名附件，列出版本更高的候选，并单独用 HTTP HEAD 核对已登记的下载地址和大小。该列表不涵盖更早的发行，也不会自动替换附件。对缺少记录的组件要查看原项目的发布页和目录。

遇到 GitHub API 限流时，报告会保留已查到的结果并返回 2。加 `--current-only` 可以仅核对现有下载地址和大小。该模式无法确认新版本或文件摘要。选用新版本前应下载对应包，核实来源、许可、兼容性、包内版本和 SHA-256。

## 提交前试构建

完成候选源码、登记和中文更新日志后，检查受影响的应用和所有共享输入的使用者。运行前先审核构建脚本。

```sh
python3 -B tools/daily.py preview --base "$base" --report "$run/preview.json"
```

- 可重复使用 `--id ted_hud` 额外复核指定应用。`--labels labels.json` 接受待翻译的原文，例如 `{"ted_hud":["Settings","Next"]}`。只建议复用同一应用已有译文或公共词库中的精确匹配，保留已有翻译。检查 `suggestions`、`untranslated` 和 `dropped`。
- 用实际候选包检查模块、依赖、ID7 接口和中文字形。复核 `id7` 中已审核的接口调整。`missingGlyphs` 列出缺字文本，新增缺字会让检查失败。没有适用的包内字库时 `fontChecked` 为假或未提供，需要单独检查。
- 仍需运行各应用自己的测试，核实运行行为和显示效果。试构建只写临时目录。正式发布沿用原有增量构建及上传前检查。

## 生成索引并检查

如有源码变化，先在 `src` 工作分支提交已验证的源码。下列命令先生成索引，再并行运行检查。去掉 `--index` 可只检查已有索引。检查失败时在报告的 `checks` 中查看具体命令和输出。

```sh
python3 -B tools/daily.py check --base "$base" --index \
  --catalog "$run/before.json" --report "$run/check.json"
```

按实际改动在主仓库提交 `src` 指针、索引、登记和更新说明。在干净的候选提交上执行以下命令。收到 `No catalog changes` 时沿用原目录。只有构建成功才能继续发布。

```sh
python3 -B tools/workspace.py &&
python3 -B tools/catalog/build_catalog.py --incremental --output "$run/out"
```

有新目录时另执行 `python3 -B tools/maintain.py capacity --catalog "$run/out/catalog.json" --packages "$run/out"`。确认两个仓库的远端均未前进，按[发布顺序](releases.md#自动维护与发布)先推送源码，核对 `python3 -B tools/workspace.py --published` 通过后再推送主仓库。

## 复核公开内容

等目录工作流和 Pages 成功后执行。若期间有其他发布，先检查最新目录是否已包含本次变更，防止误用旧结果。

```sh
expected="$run/out/catalog.json"
if [ ! -f "$expected" ]; then expected="$run/before.json"; fi
python3 -B tools/daily.py verify --base "$base" \
  --previous "$run/before.json" --expected "$expected" --report "$run/verify.json"
```

核对固定入口、两份运行组件目录、商店解析器、首页和变更应用详情页。新批次还会核对 Latest、批次目录和新增附件。仍需逐项检查发布正文、版本号、更新说明、安装向导和专用运行组件。需要同时测试网站时，对 `check` 传入当前的 `--catalog` 及包含所有批次的 `--releases` 文件。

## 分开统计排队和执行时间

用本次目录和网站工作流的实际运行编号替换示例编号。此命令只读取 GitHub Actions 作业记录，不触发重试。

```sh
python3 -B tools/daily.py timing --run 52862086294 --run 52865334069 --report "$run/timing.json"
```

按 `commit` 核对提交。`queueSeconds` 是各作业从创建至开始的时间，可能包含调度和等待依赖。`runSeconds` 是开始至完成的时间。尚未产生的时间显示为 `null`。并行作业的时长不能直接相加。命令成功表示成功取得记录，作业是否通过需查看 `conclusion`。

除 `timing` 外的命令都支持 `--jobs`。默认扫描并发为 9，其他步骤为 4。网络波动时可降低并发。试构建和发布复核可用 `--store-js` 指定已下载的商店解析器目录，工具仍会验证固定的 SHA-256。
