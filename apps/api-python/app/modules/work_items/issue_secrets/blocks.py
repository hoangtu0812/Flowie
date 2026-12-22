"""Parse, redact and merge secrets inside an issue description (DTD-1831, DTD-1843).

A secret is stored in one of two Markdown forms, and its body is plain text, never Markdown:

- a block: a fenced code block whose info string is ``flowie-secret id=<token>``;
- inline: a code span whose text is ``flowie-secret id=<token> <body>``, for use inside a
  paragraph or a table cell. The id is required there, so prose that merely mentions
  ``flowie-secret`` in a code span stays ordinary text.

The web client decides what is a secret with a real Markdown parser. This module has none, so it
must recognise at least everything the client does: a form it missed would reach locked readers
in plain text. When a malformed input is ambiguous it therefore hides more, never less.

- ``normalize_description`` gives every secret its own id, so later locked edits can restore the
  stored body by id;
- ``redact_description`` removes every secret body when the reader is locked;
- ``merge_secret_blocks`` restores stored bodies when a locked account saves a description.

VI: Phân tích, che và gộp bí mật trong mô tả issue (DTD-1831, DTD-1843). Bí mật được lưu ở một
VI: trong hai dạng Markdown, thân luôn là văn bản thường:
VI: - khối: code fence có info string ``flowie-secret id=<token>``;
VI: - inline: code span có nội dung ``flowie-secret id=<token> <thân>``, dùng trong đoạn văn hoặc
VI:   ô bảng. Dạng này bắt buộc có id, nên câu chỉ nhắc tới ``flowie-secret`` vẫn là chữ thường.
VI: Web xác định bí mật bằng parser Markdown thật. Module này không có parser đó nên phải nhận ra
VI: ít nhất mọi thứ web nhận ra: dạng nào bị sót sẽ tới người đọc đang khóa ở dạng rõ. Vì vậy khi
VI: đầu vào sai cú pháp và mơ hồ, module che nhiều hơn chứ không bao giờ che ít hơn.
VI: - ``normalize_description`` cho mỗi bí mật một id riêng để sửa lúc khóa vẫn phục hồi được thân;
VI: - ``redact_description`` xóa thân mọi bí mật khi người đọc đang khóa;
VI: - ``merge_secret_blocks`` phục hồi thân đã lưu khi tài khoản đang khóa lưu mô tả.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from ....core.identifiers import cuid

# The prefix covers fences nested in lists and block quotes, at any depth.
# VI: Prefix bao cả fence nằm trong danh sách và trích dẫn, ở mọi độ sâu.
_FENCE_OPEN = re.compile(
    r"^(?P<prefix>[ \t>]*(?:(?:[-+*]|\d{1,9}[.)])[ \t][ \t>]*)*)"
    r"(?P<fence>`{3,}|~{3,})[ \t]*flowie-secret(?P<info>(?:\s.*)?)$"
)
_FENCE_CLOSE = re.compile(r"([ \t]*)(`{3,}|~{3,})[ \t]*$")
_FENCE_ID = re.compile(r"\bid=([A-Za-z0-9_-]+)\b")
_INLINE = re.compile(
    r"(?<!`)(?P<ticks>`+)(?P<pad>\s?)flowie-secret[\s>]+id=(?P<id>[A-Za-z0-9_-]+)"
    r"(?P<body>(?:\s(?:(?!\n[ \t\r]*\n)[\s\S])*?)?)(?<!`)(?P=ticks)(?!`)"
)


@dataclass(frozen=True)
class SecretBlock:
    """One secret: character offsets of the whole syntax and of its body, plus the clean body.

    ``info_end`` is where the marker and id end; ``raw`` is the stored syntax. ``prefix`` is what every following line of a nested block needs
    (indent and ``>`` marks).
    VI: Một bí mật: vị trí ký tự của toàn bộ cú pháp và của phần thân, kèm thân đã làm sạch.
    VI: ``info_end`` là chỗ hết dấu hiệu và id; ``raw`` là cú pháp như đã lưu. ``prefix`` là phần mà mỗi dòng sau của khối lồng cần có (thụt lề và dấu ``>``).
    """

    start: int
    end: int
    info_end: int
    body_start: int
    body_end: int
    id: str
    body: str
    inline: bool
    raw: str
    prefix: str = ""
    closed: bool = True


def _line_at(text: str, position: int) -> str:
    end = text.find("\n", position)
    return text[position:] if end < 0 else text[position:end]


def _fence_block(text: str, line_start: int, line: str) -> SecretBlock | None:
    opening = _FENCE_OPEN.match(line.rstrip("\r"))
    if not opening:
        return None
    fence, info = opening["fence"], opening["info"]
    if fence[0] == "`" and "`" in info:
        return None  # A code span, handled by the inline pass.
    prefix = re.sub(r"[^>\s]", " ", opening["prefix"])
    quotes = prefix.count(">")
    indent = len(prefix.rpartition(">")[2].expandtabs(4))
    if quotes and indent:
        indent -= 1
    found = _FENCE_ID.search(info)
    body_start = min(line_start + len(line) + 1, len(text))
    # A deeply indented or nested opening may not be a real fence, so a later opening in its body
    # may be the real one: the block then ends only where every open fence has ended.
    # VI: Dòng mở thụt sâu hoặc lồng nhau có thể không phải fence thật, nên một dòng mở nằm trong
    # VI: thân mới có thể là thật: khối chỉ kết thúc khi mọi fence đang mở đều đã đóng.
    certain = re.fullmatch(r" {0,3}", opening["prefix"])
    position, body, fences = body_start, [], [fence]
    end, body_end, closed = len(text), len(text), False
    while position < len(text):
        raw = _line_at(text, position)
        rest = raw.rstrip("\r")
        for _ in range(quotes):
            rest = re.sub(r"^[ \t]*> ?", "", rest, count=1)
        inner = None if certain else _FENCE_OPEN.match(raw.rstrip("\r"))
        ending = _FENCE_CLOSE.match(rest)
        if inner:
            fences.append(inner["fence"])
        elif ending and len(ending[1].expandtabs(4)) <= max(3, indent):
            fences = [open_ for open_ in fences if not ending[2].startswith(open_)]
            if not fences:
                body_end, end, closed = position, position + len(raw.rstrip("\r")), True
                break
        body.append(re.sub(rf"^ {{0,{indent}}}", "", rest))
        position += len(raw) + 1
    return SecretBlock(
        start=line_start + opening.start("fence"),
        end=end,
        info_end=line_start + opening.start("info") + (found.end() if found else 0),
        body_start=body_start,
        body_end=body_end,
        id=found[1] if found else "",
        body="\n".join(body),
        inline=False,
        raw=text[line_start + opening.start("fence") : end],
        prefix=prefix,
        closed=closed,
    )


def _inline_blocks(text: str, start: int, limit: int, end: int) -> list[SecretBlock]:
    """Find inline secrets, including one that opens where a stray span seems to close.

    Only a full Markdown parser can tell which of two such spans is real, so both are hidden; the
    first then ends before the shared backticks and is marked as not closed.
    VI: Tìm bí mật inline, kể cả bí mật mở đúng chỗ một span lẻ có vẻ đóng lại. Chỉ parser Markdown
    VI: đầy đủ mới biết span nào là thật, nên cả hai đều bị che; span trước kết thúc ngay trước dãy
    VI: backtick dùng chung và được đánh dấu là chưa đóng.

    ``limit`` to ``end`` are the marks of the fence that follows, which may close a span too.
    VI: Từ ``limit`` tới ``end`` là dấu của fence theo sau, dấu này cũng có thể đóng một span.
    """
    blocks = []
    match = _INLINE.search(text, start, end)
    while match:
        body = match["body"][1:]
        if match["pad"] and body.endswith(" "):
            body = body[:-1]
        closing = match.end("body")
        shared = _INLINE.match(text, closing, end)
        closed = shared is None and closing < limit
        stop = match.end() if closed else closing
        blocks.append(
            SecretBlock(
                start=match.start(),
                end=stop,
                info_end=match.start("body"),
                body_start=match.start("body"),
                body_end=closing,
                id=match["id"],
                body=body,
                inline=True,
                raw=text[match.start() : stop],
                closed=closed,
            )
        )
        match = shared or _INLINE.search(text, stop, end)
    return blocks


def parse_secret_blocks(description: str | None) -> list[SecretBlock]:
    """Return every secret in document order.

    A fence without a closing line runs to the end of the text, as in CommonMark.
    VI: Trả mọi bí mật theo thứ tự tài liệu. Fence không có dòng đóng kéo dài tới hết văn bản,
    VI: đúng như CommonMark.
    """
    if not description or "flowie-secret" not in description:
        return []
    blocks: list[SecretBlock] = []
    position = scanned = 0
    while position < len(description):
        line = _line_at(description, position)
        block = _fence_block(description, position, line)
        if block:
            fence_end = description.index("flowie-secret", block.start)
            blocks += _inline_blocks(description, scanned, block.start, fence_end)
            blocks.append(block)
            scanned = position = block.end
            line = _line_at(description, position)
        position += len(line) + 1
    return blocks + _inline_blocks(
        description, scanned, len(description) + 1, len(description)
    )


def _render(block: SecretBlock, body: str) -> str:
    """Write a secret again with a fence its body cannot close early.

    VI: Ghi lại bí mật với fence mà thân của nó không thể đóng sớm.
    """
    runs = {len(run) for run in re.findall(r"`+", body)}
    if block.inline:
        ticks = "`" * next(n for n in range(1, len(runs) + 2) if n not in runs)
        pad = " " if body.endswith("`") else ""
        return f"{ticks}{pad}flowie-secret id={block.id}{' ' + body if body else ''}{pad}{ticks}"
    fence = "`" * max(3, max(runs, default=0) + 1)
    lines = [f"{fence}flowie-secret id={block.id}", *(body.split("\n") if body else []), fence]
    return "\n".join(
        [lines[0], *(block.prefix + line if line else block.prefix.rstrip() for line in lines[1:])]
    )


def normalize_description(description: str | None) -> str | None:
    """Give every secret its own id and close an open top-level fence.

    Copying a secret in the editor copies its id too. Two bodies under one id would collapse into
    one at the next locked save, so the later copy gets a new id.
    VI: Cho mỗi bí mật một id riêng và đóng fence còn mở ở cấp ngoài cùng. Sao chép bí mật trong
    VI: editor chép cả id; hai thân chung một id sẽ bị gộp làm một ở lần lưu lúc khóa kế tiếp, nên
    VI: bản đứng sau được cấp id mới.
    """
    if not description:
        return description
    text, seen, edits = description, set(), []
    for block in parse_secret_blocks(description):
        fresh = block.id if block.id and block.id not in seen else cuid()
        seen.add(fresh)
        edits.append((block, fresh))
    for block, fresh in reversed(edits):
        if not block.closed and not block.inline and not block.prefix:
            fence = re.match(r"`+|~+", text[block.start :])
            assert fence
            text = text.rstrip("\n") + "\n" + fence[0]
        if fresh != block.id:
            head = text[block.start : block.body_start]
            head = re.sub(
                r"flowie-secret([\s>]+id=[A-Za-z0-9_-]+)?",
                f"flowie-secret id={fresh}",
                head,
                count=1,
            )
            text = text[: block.start] + head + text[block.body_start :]
    return text


def redact_description(description: str | None, unlocked: bool) -> str | None:
    """Drop every secret body unless the reader's unlock window is active.

    VI: Bỏ thân mọi bí mật trừ khi phiên mở khóa của người đọc còn hạn.
    """
    if unlocked or not description:
        return description
    text = description
    for block in reversed(parse_secret_blocks(description)):
        gap = "" if block.inline else "\n"
        text = text[: block.info_end] + gap + text[block.body_end :]
    return text


def merge_secret_blocks(
    incoming: str | None, stored: str | None, unlocked: bool
) -> str | None:
    """Keep stored secret bodies when a locked account saves a changed description.

    A secret is matched by form and id and takes the stored syntax, or a fence that fits the stored
    body when it moved: the locked editor only saw an empty body and may have sent a shorter fence. A new secret
    keeps what the client submitted. When the account is unlocked the incoming text wins as sent.
    VI: Giữ thân bí mật đã lưu khi tài khoản đang khóa lưu mô tả thay đổi. Bí mật được khớp theo
    VI: dạng và id rồi lấy cú pháp đã lưu, hoặc fence vừa với thân đã lưu nếu khối bị dời chỗ:
    VI: editor lúc khóa chỉ thấy thân rỗng nên có thể gửi fence ngắn hơn. Bí mật mới giữ nội dung client gửi. Khi tài khoản
    VI: đã mở khóa, bản gửi lên được dùng nguyên vẹn.
    """
    if unlocked or not incoming or not stored:
        return incoming
    originals = {
        (block.inline, block.id): block for block in parse_secret_blocks(stored) if block.id
    }
    text = incoming
    for block in reversed(parse_secret_blocks(incoming)):
        original = originals.get((block.inline, block.id))
        if original is None:
            continue
        same_place = (original.prefix, original.closed) == (block.prefix, block.closed)
        secret = original.raw if same_place else _render(block, original.body)
        if original.closed and not block.closed:
            # The closing marker was deleted: what follows is the user's text, not the secret.
            # VI: Dấu đóng đã bị xóa: phần theo sau là chữ của người dùng, không phải bí mật.
            secret += "\n" + text[block.body_start : block.body_end]
        text = text[: block.start] + secret + text[block.end :]
    return text
