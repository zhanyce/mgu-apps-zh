"""只读检查导航中的 cluster-render 状态。仅输出与本次实验相关的项目。"""
import argparse
from pathlib import Path
import re


def check(text):
    def has(pattern):
        return re.search(pattern, text, re.MULTILINE) is not None

    hold = re.search(r"^target (guide_(?:auto|0x10[35])): slot (0x10[35]) scene 0x10004f1 1920x720: shown\b",
                     text, re.MULTILINE)
    return {
        "手机地图在 0x100 显示": has(r"^target map: slot 0x100 .*: shown\b") and
                                 has(r"^layer \d+ video of waze-on-cluster on map, .*: shown\b"),
        "全屏层 0x203 空闲": has(r"^target panel: slot 0x203 .*: idle\b"),
        "右侧 0x200 有前台内容": has(r"^slot 0x200 status 2: .*\b0x[1-9a-f][0-9a-f]* class \d+ map 1\b"),
        "导航场景已接收车标": bool(hold and
            has(r"^slot " + hold[2] + r" status 2: .*0x10004f1 class \d+ map 1\b") and
            has(r"^layer \d+ image of robertn_waze_cluster_m3 on " + hold[1] + r", .*: shown\b")),
        "Redline 在 HUD 显示": has(r"^target hud: slot 0x3[27]3 .*: shown\b") and
                                has(r"^layer \d+ image of redline on hud, .*: shown\b"),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("status", type=Path, help="单次状态文件，如 /run/cluster-render/status.txt 的副本")
    result = check(parser.parse_args().status.read_text(encoding="utf-8"))
    for label, ok in result.items():
        print(("通过  " if ok else "未确认  ") + label)
    print("状态文件只能检查槽位。音乐内容、HUD 转向和徽标可见范围需目视确认。")
    raise SystemExit(0 if all(result.values()) else 1)
