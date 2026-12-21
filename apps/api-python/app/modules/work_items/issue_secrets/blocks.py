"""Parse, redact and merge ``flowie-secret`` blocks inside an issue description (DTD-1831).

A secret block is a fenced code block whose info string is ``flowie-secret`` with an optional
``id=<token>`` meta flag. The body is plain text (never rendered as Markdown). These helpers are
pure text transforms so the same rules run on create, update, issue reads and exports:

- ``normalize_description`` adds a stable id to blocks that lack one, so later locked edits can
  preserve the stored body by id;
- ``redact_description`` removes every secret body when the reader is locked;
- ``merge_secret_blocks`` restores stored bodies for matching ids when a locked account saves an
  edited description, so normal text edits never wipe a secret the person cannot see.

VI: Phân tích, che và gộp khối ``flowie-secret`` trong mô tả issue (DTD-1831). Khối bí mật là
VI: code fence có info string ``flowie-secret`` kèm meta ``id=<token>`` tùy chọn. Thân khối là văn
VI: bản thường (không render Markdown). Các hàm thuần chạy cùng quy tắc lúc tạo, sửa, đọc issue và
VI: xuất dữ liệu:
VI: - ``normalize_description`` gán id ổn định cho khối thiếu id để sau này sửa lúc khóa vẫn giữ
VI:   được thân khối theo id;
VI: - ``redact_description`` xóa thân mọi khối bí mật khi người đọc đang khóa;
VI: - ``merge_secret_blocks`` phục hồi thân đã lưu theo id khớp khi tài khoản đang khóa lưu mô tả
VI:   đã sửa, nên sửa văn bản thường không bao giờ ghi mất bí mật người đó không nhìn thấy.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from ....core.identifiers import cuid

SECRET_LANGUAGE = "flowie-secret"
SECRET_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]+$")
_OPEN = re.compile(
    r"^( {0,3})(`{3,})flowie-secret(?:[ \t]+id=([A-Za-z0-9_-]+))?[ \t]*$"
)
_CLOSE = re.compile(r"^( {0,3})(`{3,})[ \t]*$")


@dataclass(frozen=True)
class SecretBlock:
    """One fenced secret block: zero-based line indexes and the body without fence lines.

    VI: Một khối bí mật có fence: chỉ số dòng bắt đầu từ 0 và thân khối không gồm dòng fence.
    """

    start: int
    end: int
    id: str
    body: str


def parse_secret_blocks(description: str | None) -> list[SecretBlock]:
    """Return every closed ``flowie-secret`` fence in document order.

    An unclosed opening line is ordinary text, matching CommonMark so malformed input never
    hides the rest of the description. A closing fence must be at least as long as the opening.
    VI: Trả mọi fence ``flowie-secret`` đã đóng theo thứ tự tài liệu. Dòng mở chưa đóng được coi
    là văn bản thường giống CommonMark để đầu vào lỗi không che phần còn lại. Fence đóng phải dài
    ít nhất bằng fence mở.
    """
    if not description:
        return []
    lines = description.split("\n")
    blocks: list[SecretBlock] = []
    index = 0
    while index < len(lines):
        opening = _OPEN.match(lines[index].rstrip("\r"))
        if not opening:
            index += 1
            continue
        fence_length = len(opening.group(2))
        closing = index + 1
        while closing < len(lines):
            candidate = _CLOSE.match(lines[closing].rstrip("\r"))
            if candidate and len(candidate.group(2)) >= fence_length:
                break
            closing += 1
        if closing >= len(lines):
            index += 1
            continue
        blocks.append(
            SecretBlock(
                start=index,
                end=closing,
                id=opening.group(3) or "",
                body="\n".join(lines[index + 1 : closing]),
            )
        )
        index = closing + 1
    return blocks


def has_secret_blocks(description: str | None) -> bool:
    """Whether the text contains at least one closed secret block.

    VI: Văn bản có chứa ít nhất một khối bí mật đã đóng hay không.
    """
    return bool(parse_secret_blocks(description))


def normalize_description(description: str | None) -> str | None:
    """Give every secret block without an id a generated one; other text is untouched.

    VI: Gán id tự sinh cho mọi khối bí mật thiếu id; phần văn bản khác giữ nguyên.
    """
    if not description:
        return description
    blocks = parse_secret_blocks(description)
    if not blocks:
        return description
    lines = description.split("\n")
    for block in reversed(blocks):
        if block.id:
            continue
        opening = _OPEN.match(lines[block.start].rstrip("\r"))
        if not opening:
            continue
        suffix = "\r" if lines[block.start].endswith("\r") else ""
        lines[block.start] = (
            f"{opening.group(1)}{opening.group(2)}flowie-secret "
            f"id={cuid()}{suffix}"
        )
    return "\n".join(lines)


def redact_description(description: str | None, unlocked: bool) -> str | None:
    """Drop every secret body unless the reader's unlock window is active.

    VI: Bỏ thân mọi khối bí mật trừ khi phiên mở khóa của người đọc còn hạn.
    """
    if unlocked or not description:
        return description
    blocks = parse_secret_blocks(description)
    if not blocks:
        return description
    lines = description.split("\n")
    for block in reversed(blocks):
        del lines[block.start + 1 : block.end]
    return "\n".join(lines)


def merge_secret_blocks(
    incoming: str | None, stored: str | None, unlocked: bool
) -> str | None:
    """Keep stored secret bodies when a locked account saves a changed description.

    Incoming blocks are matched to stored blocks by id. A matching block takes the stored body
    (including its line endings) while keeping the incoming fence and surrounding text; a new
    block keeps whatever content the client submitted. When the account is unlocked the
    incoming description wins as sent. Ids are generated afterwards for new blocks.
    VI: Giữ thân bí mật đã lưu khi tài khoản đang khóa lưu mô tả thay đổi. Khối gửi lên khớp khối
    đã lưu theo id sẽ lấy thân đã lưu (kể cả xuống dòng) nhưng giữ fence và văn bản xung quanh của
    bản gửi lên; khối mới giữ nội dung client gửi. Khi tài khoản đã mở khóa, bản gửi lên thắng
    nguyên như gửi. Id cho khối mới được sinh sau đó.
    """
    if unlocked or not incoming or not stored:
        return incoming
    stored_bodies = {
        block.id: block.body for block in parse_secret_blocks(stored) if block.id
    }
    if not stored_bodies:
        return incoming
    blocks = parse_secret_blocks(incoming)
    if not blocks:
        return incoming
    lines = incoming.split("\n")
    for block in reversed(blocks):
        if block.id not in stored_bodies:
            continue
        body = stored_bodies[block.id]
        replacement = body.split("\n") if body else []
        lines[block.start + 1 : block.end] = replacement
    return "\n".join(lines)
