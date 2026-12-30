"""从同一批发布数据整理应用依赖，区分组件 ID、来源和渲染能力。"""

from dataclasses import dataclass, field

from release_spec import valid_version

RUNTIME = "runtime/catalog.json"
COCKPIT = "runtime/cockpit-plus/catalog.json"
SOURCES = {"source": "中文应用源", "runtime": "标准运行组件源", "cockpit": "Cockpit+ 专用源"}


@dataclass
class Tool:
    source: str
    row: dict
    other_version: str = ""

    @property
    def anchor(self):
        return f'{self.source}-{self.row["id"]}'


@dataclass
class Requirement:
    tool: Tool
    # 同一组件可能经多条路径进入安装清单，保留各自的版本限制。
    parents: dict = field(default_factory=dict)

    @property
    def minimum(self):
        return max(self.parents.values(), key=valid_version)


@dataclass
class Plan:
    items: dict
    capabilities: dict

    def from_source(self, source):
        return [item for item in self.items.values() if item.tool.source == source]


def resolve(app, tools):
    """使用源内现有版本解析依赖。按首次访问展开，重复引用仍要核对最低版本。"""
    items = {}
    visiting = set()
    needs = set()

    def visit(parent):
        needs.update(parent.get("mguNeeds") or [])
        for key, minimum in parent.get("requires", {}).items():
            if key in visiting:
                raise ValueError(f'{app["id"]} 的组件存在循环依赖 {parent["id"]} → {key}')
            if key not in tools:
                raise ValueError(f'{app["id"]} 缺少运行组件 {key}')
            tool = tools[key]
            row = tool.row
            if valid_version(row["version"]) < valid_version(minimum):
                raise ValueError(f'{app["id"]} 需要 {key} 至少为 {minimum}，当前为 {row["version"]}')
            if row.get("mguHmi") and not set(app["mguHmi"]).issubset(row["mguHmi"]):
                raise ValueError(f'{app["id"]} 与组件 {key} 的车机系统不匹配')
            if key not in items:
                visiting.add(key)
                visit(row)
                visiting.remove(key)
                items[key] = Requirement(tool)
            items[key].parents[parent["id"]] = minimum

    visit(app)
    # mguNeeds 描述能力，不能把所有可能提供该能力的工具都列为必装项。
    capabilities = {}
    for need in sorted(needs):
        providers = [tool for tool in tools.values() if tool.row.get("mguProvides") == need
                     and set(app["mguHmi"]).issubset(tool.row.get("mguHmi") or app["mguHmi"])]
        if not providers:
            raise ValueError(f'{app["id"]} 缺少提供 {need} 的组件')
        capabilities[need] = providers
    return Plan(items, capabilities)


def plans_for(apps, catalogs):
    """仅声明 runtimeCatalog 的应用使用专用源，标准清单始终保持原样。"""
    standard = {}
    special = {}
    for source, rows in catalogs.items():
        for key, row in rows.items():
            valid_version(row["version"])
            if row["kind"] != "tool" or key != row["id"]:
                raise ValueError(f"{source} 中的组件 {key} 类型或标识无效")
            if row.get("mguHmi") is not None and (not row["mguHmi"] or not set(row["mguHmi"]) <= {"ID7", "ID8"}):
                raise ValueError(f"{key} 的车机系统标注无效")
            if source == "cockpit":
                special[key] = Tool(source, row)
            elif key in standard:
                raise ValueError(f"标准组件来源重复 {key}")
            else:
                standard[key] = Tool(source, row)
    for key in standard.keys() & special.keys():
        standard[key].other_version = special[key].row["version"]
        special[key].other_version = standard[key].row["version"]
    cockpit = {**standard, **special}
    plans = {}
    for key, app in apps.items():
        if app["runtime"] not in (None, COCKPIT):
            raise ValueError(f"{key} 存在未处理的专用组件源")
        plan = resolve(app, cockpit if app["runtime"] else standard)
        if app["runtime"] and not plan.from_source("cockpit"):
            raise ValueError(f"{key} 已声明专用源，但没有使用其中的组件")
        plans[key] = plan
    return plans, [*standard.values(), *special.values()]
