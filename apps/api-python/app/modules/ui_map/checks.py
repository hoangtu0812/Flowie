"""Checks an agent runs on UI Map screens before proposing them (DTD-1124).

Each finding names the screen, a code and what to fix. Errors break the prototype (a link to a
screen that does not exist, an acceptance criterion of the task's FDS that no screen shows);
warnings make it drift from the product (colours written by hand instead of the design kit's
variables, a missing spec, network calls the sandbox blocks).
VI: Các kiểm tra agent chạy trên màn hình UI Map trước khi đề xuất (DTD-1124). Mỗi phát hiện nêu
VI: màn hình, mã lỗi và việc cần sửa. Lỗi (error) làm hỏng prototype (liên kết tới màn hình không
VI: tồn tại, tiêu chí chấp nhận trong FDS của task chưa màn hình nào thể hiện); cảnh báo (warning)
VI: làm prototype lệch khỏi sản phẩm (màu viết tay thay vì biến của design kit, thiếu spec, gọi
VI: mạng mà sandbox chặn).
"""

from __future__ import annotations

import re

from ..mcp.policy import AccessPolicy
from . import service
from .queries import linked_fds_sql

STYLE_BLOCK = re.compile(r"<style[^>]*>(.*?)</style>", re.IGNORECASE | re.DOTALL)
STYLE_ATTR = re.compile(r"""\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')""", re.IGNORECASE)
RAW_COLOR = re.compile(r"#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\(")
NETWORK = re.compile(r"\bfetch\s*\(|XMLHttpRequest|new\s+WebSocket|navigator\.sendBeacon")
CRITERIA_HEADING = re.compile(r"^(#{1,6})\s+.*(tiêu chí chấp nhận|acceptance criteria)", re.IGNORECASE)
BULLET = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+(.*\S)")


def _norm(value: str) -> str:
    return " ".join(value.lower().split()).rstrip(" .;:")


def acceptance_criteria(markdown: str) -> list[str]:
    """Bullets under the FDS headings named "Tiêu chí chấp nhận" or "Acceptance criteria".
    VI: Các gạch đầu dòng dưới tiêu đề "Tiêu chí chấp nhận" hoặc "Acceptance criteria" của FDS."""
    found, level = [], 0
    for line in markdown.splitlines():
        heading = re.match(r"^(#{1,6})\s", line)
        if heading:
            match = CRITERIA_HEADING.match(line)
            if match:
                level = len(match.group(1))
            elif level and len(heading.group(1)) <= level:
                level = 0
            continue
        bullet = BULLET.match(line)
        if level and bullet:
            found.append(bullet.group(1).strip())
    return found


async def check_screens(policy: AccessPolicy, repository_id: str, issue_id: str | None = None) -> dict:
    """Findings for the repository's screens; with a task, for the screens it proposes (read as
    they would look once applied) and for its FDS acceptance criteria.
    VI: Các phát hiện cho màn hình của repository; có task thì cho các màn hình task đề xuất (đọc
    VI: như khi đã áp dụng) và cho tiêu chí chấp nhận trong FDS của task."""
    await service.repository(policy, repository_id)
    canvas = await service.canvas(policy, repository_id)
    kit = await service.kit(policy, repository_id)
    issue = await policy.issue(issue_id) if issue_id else None
    screens: dict[str, dict] = {}
    for item in canvas["screens"]:
        if item["version"]:
            screens[item["key"]] = await service.screen(policy, item["id"])
    checked: list[str] = list(screens)
    if issue:
        checked = []
        for item in canvas["screens"]:
            for proposal in item["proposals"]:
                if proposal["issueId"] == issue["id"]:
                    screens[item["key"]] = await service.screen(policy, item["id"], revision_id=proposal["revisionId"])
                    checked.append(item["key"])
    findings: list[dict] = []

    def add(key: str, severity: str, code: str, message: str) -> None:
        findings.append({"screen": key, "severity": severity, "code": code, "message": message})

    for key in checked:
        found = screens[key]
        html, spec = found["html"], found.get("spec") or {}
        for target in found["links"]:
            if target not in screens:
                add(key, "error", "broken_link", f'data-goto="{target}" opens no screen on this canvas; add that screen or fix the key.')
        styles = [m.group(1) for m in STYLE_BLOCK.finditer(html)] + [a or b for a, b in STYLE_ATTR.findall(html)]
        colors = sorted({m.group(0).rstrip("(") for css in styles for m in RAW_COLOR.finditer(css)})
        if kit["version"] and colors:
            add(key, "warning", "raw_color", f"Colours written by hand ({', '.join(colors[:5])}); use the design kit's variables and classes.")
        if NETWORK.search(html):
            add(key, "warning", "network", "The screen calls the network, which the sandbox blocks; use mock data.")
        if not spec.get("purpose"):
            add(key, "warning", "spec_purpose", "The spec has no purpose.")
        if not spec.get("rules"):
            add(key, "warning", "spec_rules", "The spec lists no business rules.")
    # Every step of every flow must land on a screen of the canvas or of the task's proposals.
    # VI: Mọi bước của mọi luồng phải rơi vào một màn hình của canvas hoặc đề xuất của task.
    for flow in await service.flows(policy, repository_id):
        for number, step in enumerate(flow["steps"], 1):
            if step["screen"] not in screens and not any(s["key"] == step["screen"] for s in canvas["screens"]):
                add("", "error", "flow_screen", f'Flow "{flow["key"]}" step {number} opens "{step["screen"]}", which is not a screen on this canvas.')
    if issue:
        shown = {_norm(rule.get("criterion") or "") for s in screens.values() for rule in (s.get("spec") or {}).get("rules", [])}
        rows = (await policy.db.execute(linked_fds_sql(policy), {**policy.params, "issue": issue["id"]})).mappings()
        for row in rows:
            for criterion in acceptance_criteria(row["content"]):
                if _norm(criterion) not in shown:
                    add("", "error", "criterion_missing",
                        f'"{criterion}" ({row["title"]}) is not shown on any screen; show it and cite it in a spec rule\'s criterion.')
    if not kit["version"]:
        add("", "warning", "no_kit", "The repository has no design kit yet, so screens cannot be checked against the product's styles.")
    return {
        "checked": checked,
        "errors": sum(f["severity"] == "error" for f in findings),
        "warnings": sum(f["severity"] == "warning" for f in findings),
        "findings": findings,
    }
