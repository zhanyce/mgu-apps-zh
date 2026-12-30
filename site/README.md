# 本地预览中文应用中心

在包含发布历史的主仓库根目录运行命令。网站使用主仓库固定的源码版本生成源码链接和图标，即使本次没有新发布也可更新文档。需要 Python 3.10 以上、curl 和 ICU 的 `uconv`。如果 macOS 自带的 `python3` 版本过低，可将下文命令中的 `python3` 换成已安装的 `python3.14`。生成脚本会自动查找 Homebrew 安装的 `icu4c`，用于生成中文应用名的拼音索引。运行 JavaScript 语法检查还需 Node.js。

## 生成并打开网站

```sh
git submodule update --init --checkout -- src
python3 tools/workspace.py
python3 site/generate.py
python3 -m http.server 8765 --bind 127.0.0.1 --directory .cache/site
```

打开 [本机首页](http://127.0.0.1:8765/)。按 `/` 聚焦搜索框。输入应用中文名、英文原名、拼音、应用 ID 或 GitHub 仓库名，再按车机系统和分类筛选。单击应用名称可打开独立的详情页。

每次修改页面后，重新运行生成命令并刷新浏览器。生成结果位于 `.cache/site/`，不纳入 Git。双击 `index.html` 可以浏览静态内容。需要跨页面使用收藏和访问记录时，请使用同一个 HTTP 地址。向其他设备分享链接时，需要对方能访问同一网站地址。

## 查看更新和收藏

1. 在首页选择[最近更新](http://127.0.0.1:8765/index.html?pick=updated)或[新收录](http://127.0.0.1:8765/index.html?pick=new)。应用目录可按更新状态、车机和分类组合筛选。打开[已知问题](http://127.0.0.1:8765/index.html?status=issue#catalog)查看需要暂缓安装的版本。
2. 打开[更新中心](http://127.0.0.1:8765/updates.html)。近 7 天和近 30 天按北京时间计算，包含当天。输入应用名、拼音、组件 ID 或版本号搜索，点击应用的版本号可以定位到[对应的历史版本](http://127.0.0.1:8765/apps/redline.html#v-2.2.12)。同一天多次发版会保留每次的记录。
3. 在应用卡片、详情页或更新记录旁点亮星标。打开[我的收藏](http://127.0.0.1:8765/index.html?saved=1)浏览收藏的应用，或在更新中心选择[只看收藏](http://127.0.0.1:8765/updates.html?saved=1)。
4. 第一次打开首页或更新中心时，浏览器记录当前最新发布的时间。以后打开更新中心，可以选择「上次访问后」查看新增的变化。刷新当前页面或从详情返回时，筛选起点保持不变。仅打开首页不会清除新动态提示。

网站只在当前浏览器的 `localStorage` 中保存收藏的应用 ID 和上次查看的发布进度，无需账号，不上传收藏记录。浏览器禁用存储时仍可浏览、搜索和筛选，星标只在当前页面生效。

## 预览安装流程

1. 在[安装向导](http://127.0.0.1:8765/guide.html)选择车机和应用，依次查看添加来源、核对组件和安装步骤。也可从应用详情进入专属向导。禁用 JavaScript 后，向导会直接列出所有步骤。
2. 打开[音乐封面背景的组件清单](http://127.0.0.1:8765/install/zhanyce_comfort_art.html?hmi=ID7#runtime)，展开安装部署组件，输入车机已装版本。比较只在当前页面完成，网页不连接车机。
3. 切换到 [ID8](http://127.0.0.1:8765/install/zhanyce_comfort_art.html?hmi=ID8)，核对不匹配提示及替代应用入口。已标记暂缓安装的版本保留详情说明，生成器不为它输出安装页。
4. 在[运行组件](http://127.0.0.1:8765/components.html?q=cluster-render)查找同名组件。展开可看源内版本、依赖项和使用它的应用。通过[常见问题](http://127.0.0.1:8765/faq.html#network)搜索车机报错，展开可复制单条链接。

## 核对发布数据

生成器默认读取 [MGU Store 正式发布目录](https://github.com/zhanyce/mgu-apps-zh/releases/download/catalog/catalog.json)。网站与车机共用发布版本、车机系统、依赖和图标。应用分类、原名和仓库信息来自 [应用登记表](../data/apps.json) 和应用源码。Cockpit+ 只在声明专用源的条目中使用专用组件。

生成器按发布目录里的提交号匹配 GitHub Releases。第一次生成会把公开发布列表缓存到 `.cache/preview-inputs/releases.json`，目录有新批次时重新获取。需要重复检查时，先联网保存目录和发布列表，随后可以离线生成和测试。

```sh
mkdir -p .cache/preview-inputs
curl -fsSL --max-filesize 4194304 https://github.com/zhanyce/mgu-apps-zh/releases/download/catalog/catalog.json -o .cache/preview-inputs/catalog.json
python3 site/generate.py --catalog .cache/preview-inputs/catalog.json
python3 site/test_site.py --catalog .cache/preview-inputs/catalog.json --releases .cache/preview-inputs/releases.json
for script in site/*.js; do node --check "$script" || exit 1; done
node --check .cache/site/choices.js
```

如果本地应用范围、版本、图标或最新附件摘要不匹配，先核对本地源码和正式发布目录。如果缺少历史提交，用 `git rev-parse --is-shallow-repository` 检查仓库，结果为 `true` 时可执行 `git fetch --unshallow` 补齐历史。GitHub API 请求受限时可复用同批次的缓存。如果本机已登录 GitHub CLI，也可以用工作流中的 `gh api --paginate` 命令获取完整列表。

`history.py` 只统计正式目录已经采用的发布批次，忽略草稿、预发布、滚动目录和仅更新元数据的批次。首批记录只进入单款应用的版本历史。后续版本根据 `ID@版本.tgz` 附件识别，应用更新沿用 `tools/catalog/changes.zh-CN.json` 和发布脚本的中文说明。标准和 Cockpit+ 运行源按 Git 历史分别比对，保留只改运行组件的提交。更新中心按发布次数列出记录，页头汇总最近一个发布日涉及的应用和组件数量。

`requirements.py` 从发布目录的 `requires` 递归展开组件依赖。中文源的工具与 `runtime/catalog.json` 合并，仅对声明 `runtimeCatalog` 的应用覆盖同名工具。每项按三段数字比较版本，取当前目录中各条依赖路径要求的最高值。未声明 `mguHmi` 的组件显示为未标注。能力要求 `mguNeeds` 与具体版本要求分开呈现。

页面中的来源和版本只反映生成时的目录。实际安装还受车机已装组件、来源、硬件与固件影响。更新目录后请重新生成预览，检查专用源、间接依赖、系统不匹配和暂缓安装四种情况。

## 网站自动发布

[网站工作流](../.github/workflows/site.yml) 在 `main` 的 `Publish MGU catalog` 成功结束后运行，也支持在 `main` 上手动运行。首次部署需在仓库的 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。工作流文件本身不会变更仓库的 Pages 设置。

1. 只读构建任务检出主仓库历史及固定的源码提交，读取正式目录和发布记录，运行网站测试与脚本语法检查。
2. 生成器输出到独立的空目录。只有生成和检查都通过后才上传静态文件。
3. 部署任务仅申请 `pages: write` 和 `id-token: write`。构建失败时跳过部署，网站保留上一版。应用发布工作流不依赖网站任务。

网站专用改动无需提升应用版本。即使应用目录没有变化，原工作流成功完成后也能刷新网站。

## 维护展示内容

- 在 [content.json](content.json) 调整精选应用、默认展示顺序、搜索别名和安装提示。精选应用的四个位置依次对应仪表、音乐、地图和氛围灯。
- `warnings`、`upgrades` 和 `introductions` 使用 `应用ID@版本`。分别用于暂缓安装、需要手动处理的变更和特定版本的简介。长期适用的安装前提醒写在 `notes`，安装后的设置写在 `after_install`。已知问题请同时核对上游说明。
- 首页、更新中心、详情页和安装向导分别使用 `home.html`、`updates.html`、`detail.html` 和 `guide.html`。运行组件与常见问题分别使用 `components.html` 和 `faq.html`。共用导航和添加来源弹窗位于 `page.html`。
- 首页汽车、精选卡片、更新中心的车灯与安装向导的旋钮使用生成的主题配图。应用图标来自各原项目，沿用相应许可证。缺少图标的应用使用分类图标。
