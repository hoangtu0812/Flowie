"""A short text outline of a screen's HTML for agents (DTD-1123).

Reading a screen's full HTML costs an agent tens of thousands of tokens and hides what matters
among styling. The outline keeps what a person sees and can do: headings, fields with their
labels, buttons and links with where they go, tables with their columns, dialogs and messages.
It uses the standard library's parser, which never runs the page.
VI: Bản tóm tắt dạng văn bản của HTML màn hình cho agent (DTD-1123). Đọc toàn bộ HTML tốn của
VI: agent hàng chục nghìn token và làm chìm phần quan trọng giữa đống style. Bản tóm tắt giữ những
VI: gì người dùng thấy và làm được: tiêu đề, trường kèm nhãn, nút và liên kết kèm đích, bảng kèm
VI: cột, hộp thoại và thông báo. Dùng parser của thư viện chuẩn, không bao giờ chạy trang.
"""

from __future__ import annotations

from html.parser import HTMLParser

MAX_LINES = 300
SKIP = {"script", "style", "template", "noscript", "svg", "head"}
VOID = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "track", "wbr"}


def _clean(text: str, limit: int = 120) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


class _Outline(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.lines: list[str] = []
        self.skip = 0
        self.labels: dict[str, str] = {}
        self.capture: list[dict] = []  # open elements whose text we collect
        self.table: dict | None = None
        self.select: dict | None = None
        self.label_for: str | None = None

    def label_of(self, a: dict) -> str:
        # A field inside its <label> takes the label text read so far.
        # VI: Trường nằm trong <label> lấy phần chữ của nhãn đã đọc tới đó.
        inside = next((c["text"] for c in reversed(self.capture) if c["tag"] == "label"), "")
        return a.get("aria-label") or self.labels.get(a.get("id", "")) or inside.strip() or a.get("placeholder") or a.get("name") or ""

    def add(self, line: str) -> None:
        if line and (not self.lines or self.lines[-1] != line):
            self.lines.append(line)

    def handle_starttag(self, tag, attrs):
        a = {k: v or "" for k, v in attrs}
        if tag in SKIP:
            self.skip += tag not in VOID
            return
        if self.skip:
            return
        goto = a.get("data-goto")
        role = a.get("role", "")
        if tag in {"h1", "h2", "h3", "h4", "button", "a", "label", "th", "option", "dialog"} or role in {
            "alert", "status", "dialog", "tab", "button"
        } or goto:
            self.capture.append({"tag": tag, "attrs": a, "text": ""})
        if tag == "label":
            self.label_for = a.get("for") or None
        if tag == "input" and a.get("type", "text") not in {"hidden"}:
            kind = a.get("type", "text")
            name = self.label_of(a)
            extra = " (required)" if "required" in a else ""
            extra += " (disabled)" if "disabled" in a else ""
            if kind in {"submit", "button"}:
                self.add(f"[Button] {_clean(a.get('value', '') or name)}{extra}")
            else:
                self.add(f"[Field {kind}] {_clean(name)}{extra}")
        if tag == "textarea":
            name = self.label_of(a)
            self.add(f"[Field textarea] {_clean(name)}{' (required)' if 'required' in a else ''}")
        if tag == "select":
            name = self.label_of(a)
            self.select = {"name": name, "options": []}
        if tag == "table":
            self.table = {"columns": [], "rows": 0}
        if tag == "tr" and self.table is not None:
            self.table["rows"] += 1

    def handle_endtag(self, tag):
        if tag in SKIP:
            self.skip = max(0, self.skip - 1)
            return
        if self.skip:
            return
        if tag == "select" and self.select is not None:
            options = self.select["options"]
            more = f", +{len(options) - 10}" if len(options) > 10 else ""
            self.add(f"[Select] {_clean(self.select['name'])}: {', '.join(options[:10])}{more}")
            self.select = None
        if tag == "table" and self.table is not None:
            header = 1 if self.table["columns"] else 0
            self.add(f"[Table] {' | '.join(self.table['columns'])} ({max(0, self.table['rows'] - header)} rows)")
            self.table = None
        if not self.capture or self.capture[-1]["tag"] != tag:
            return
        item = self.capture.pop()
        text, a = _clean(item["text"]), item["attrs"]
        if self.capture:
            self.capture[-1]["text"] += " " + item["text"]
        goto = a.get("data-goto")
        target = f" → {goto}" if goto else ""
        disabled = " (disabled)" if "disabled" in a or a.get("aria-disabled") == "true" else ""
        role = a.get("role", "")
        if tag in {"h1", "h2", "h3", "h4"}:
            self.add(f"{'#' * int(tag[1])} {text}")
        elif tag == "label":
            if self.label_for:
                self.labels[self.label_for] = text
            self.label_for = None
        elif tag == "th" and self.table is not None:
            self.table["columns"].append(text)
        elif tag == "option" and self.select is not None:
            self.select["options"].append(text)
        elif tag == "dialog" or role == "dialog":
            self.add(f"[Dialog] {a.get('aria-label') or text[:60]}")
        elif role in {"alert", "status"}:
            self.add(f"[Message] {text}")
        elif role == "tab":
            self.add(f"[Tab] {text}{' (selected)' if a.get('aria-selected') == 'true' else ''}{target}")
        elif tag == "button" or role == "button":
            self.add(f"[Button] {text or a.get('aria-label', '')}{disabled}{target}")
        elif tag == "a" or goto:
            if goto:
                self.add(f"[Link] {text or a.get('aria-label', '')}{target}")

    def handle_data(self, data):
        if not self.skip and self.capture:
            self.capture[-1]["text"] += data


def screen_outline(html: str) -> str:
    """The outline of a screen, one line per heading, field, action, table, dialog or message.
    VI: Bản tóm tắt của màn hình, mỗi dòng một tiêu đề, trường, thao tác, bảng, hộp thoại hay thông báo."""
    parser = _Outline()
    parser.feed(html)
    parser.close()
    lines = parser.lines
    if len(lines) > MAX_LINES:
        lines = [*lines[:MAX_LINES], f"… {len(parser.lines) - MAX_LINES} more lines"]
    return "\n".join(lines)
