"""Text and files of a portal post: what is accepted, and how pictures keep their place.

The browser sends the text and its files in one request. A picture sits in the text as
`![name](upload:KEY)`, where KEY names one of the files; storing the post turns the key into the
stored attachment's address. File types are recognised from their bytes, never from the browser's
word, so an SVG or HTML file renamed to .png is refused.
VI: Chữ và tệp của một bài gửi qua cổng: nhận loại nào, và ảnh giữ đúng chỗ ra sao. Trình duyệt gửi
VI: chữ cùng tệp trong một request. Ảnh nằm trong chữ dưới dạng `![tên](upload:KEY)`, với KEY chỉ tới
VI: một tệp; khi lưu bài, khoá được đổi thành địa chỉ của attachment đã lưu. Loại tệp được nhận diện
VI: từ byte, không tin lời khai của trình duyệt, nên tệp SVG hay HTML đổi đuôi thành .png bị từ chối.
"""

from __future__ import annotations

import asyncio
import re
import unicodedata
from collections.abc import AsyncIterator, Collection, Iterable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import timedelta
from io import BytesIO
from secrets import token_urlsafe
from typing import Any
from zipfile import BadZipFile, ZipFile

from fastapi import Request
from sqlalchemy.ext.asyncio import AsyncSession
from starlette.datastructures import UploadFile

from ...core.errors import ApiError
from ...core.identifiers import cuid
from ...storage.minio import MinioStorage
from ..attachments.commands import STORE_ATTACHMENT_INSERT_ATTACHMENTS
from ..identity.users_api import _avatar_content_type

MAX_CONTENT = 20_000
MAX_INTRO = 300_000
CHANGED = "Someone else changed this. Copy your text, reload the page and try again."
MAX_FILE_BYTES = 10 * 1024 * 1024
MAX_FILES = 20
MAX_REQUEST_BYTES = 45 * 1024 * 1024
IMAGE = re.compile(r"!\[([^\]]*)\]\(\s*<?([^)\s>]*)>?[^)]*\)")
STORED_IMAGE = re.compile(r"/api/v1/attachments/([A-Za-z0-9_-]+)/preview")
UPLOAD_KEY = re.compile(r"[A-Za-z0-9-]{1,64}")
OFFICE = {
    "docx": ("word/document.xml", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"),
    "xlsx": ("xl/workbook.xml", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"),
}


@dataclass
class Upload:
    key: str
    filename: str
    mime_type: str
    body: bytes
    object_key: str
    id: str = field(default_factory=cuid)


@dataclass
class Draft:
    text: dict[str, str]
    uploads: list[Upload]
    # Files stored before that the new text or its list still uses.
    # VI: Các tệp đã lưu từ trước mà chữ hoặc danh sách tệp mới còn dùng.
    kept: set[str]


def _bad(message: str) -> ApiError:
    return ApiError(400, message, "Bad Request")


def file_type(filename: str, body: bytes) -> tuple[str, str] | None:
    """MIME type and extension of an accepted file, or None. The extension in the name must agree
    with the bytes, except for a picture, which a clipboard may name anything.
    VI: Kiểu MIME và đuôi của tệp được nhận, hoặc None. Đuôi trong tên phải khớp với byte, trừ ảnh vì
    VI: clipboard có thể đặt tên bất kỳ.
    """
    suffix = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    image = _avatar_content_type(body)
    if image is None and body[4:12] in (b"ftypavif", b"ftypavis"):
        image = ("image/avif", "avif")
    if image:
        return image if suffix not in ("pdf", "docx", "xlsx", "txt", "svg", "html", "htm") else None
    if suffix == "pdf" and body.startswith(b"%PDF-"):
        return "application/pdf", "pdf"
    if suffix in OFFICE:
        part, mime_type = OFFICE[suffix]
        try:
            with ZipFile(BytesIO(body)) as book:
                return (mime_type, suffix) if part in book.namelist() else None
        except BadZipFile:
            return None
    if suffix == "txt" and b"\0" not in body:
        return "text/plain", "txt"
    return None


def safe_filename(name: str, extension: str) -> str:
    """ASCII name for storage and download headers: accents go, the letters stay readable.
    VI: Tên ASCII cho kho lưu và header tải xuống: bỏ dấu nhưng chữ vẫn đọc được.
    """
    plain = unicodedata.normalize("NFD", name.replace("đ", "d").replace("Đ", "D"))
    plain = "".join(char for char in plain if not unicodedata.combining(char))
    stem = re.sub(r"[^a-zA-Z0-9._-]+", "_", plain.rsplit(".", 1)[0])[:120].strip("._") or "file"
    return f"{stem}.{extension}"


async def read_draft(request: Request, workspace_id: str, user_id: str, *, max_content: int = MAX_CONTENT, stored: Collection[str] = (), may_be_empty: bool = False) -> Draft:
    """Reads the multipart body by hand, so callers can refuse a person before their files arrive.
    `stored` are the files a text being changed already has; it may keep only those.
    VI: Đọc body multipart thủ công, để nơi gọi từ chối được người gửi trước khi tệp của họ tới. `stored`
    VI: là các tệp mà bài đang sửa đã có; chỉ được giữ lại những tệp đó.
    """
    # A chunked body carries no length; reading stops at the per-file and per-post checks below.
    # VI: Body dạng chunk không có độ dài; việc đọc dừng ở các kiểm tra từng tệp và cả bài bên dưới.
    length = request.headers.get("content-length", "")
    if length.isdigit() and int(length) > MAX_REQUEST_BYTES + 1024 * 1024:
        raise ApiError(413, "A post may hold at most 45 MB of files.", "Payload Too Large")
    async with request.form(max_files=MAX_FILES + 1, max_fields=MAX_FILES + len(stored) + 10) as form:
        text = {name: value for name in ("department", "content", "clientKey", "kind", "revision", "onBehalfOf") if isinstance(value := form.get(name), str)}
        files = [item for item in form.getlist("files") if isinstance(item, UploadFile)]
        keys = form.getlist("fileKeys")
        kept = {str(item) for item in form.getlist("keepFiles")}
        if not kept <= set(stored):
            raise ApiError(409, CHANGED, "Conflict")
        if len(files) > MAX_FILES:
            raise _bad("A post may hold at most 20 files.")
        if len(keys) != len(files) or len({str(key) for key in keys}) != len(files):
            raise _bad("Every file needs its own key.")
        uploads: list[Upload] = []
        total = 0
        for key, file in zip(keys, files, strict=True):
            name = file.filename or "file"
            if not isinstance(key, str) or not UPLOAD_KEY.fullmatch(key):
                raise _bad("Every file needs its own key.")
            body = await file.read(MAX_FILE_BYTES + 1)
            total += len(body)
            if not body:
                raise _bad(f"{name} is empty.")
            if len(body) > MAX_FILE_BYTES:
                raise _bad(f"{name} is over 10 MB.")
            if total > MAX_REQUEST_BYTES:
                raise ApiError(413, "A post may hold at most 45 MB of files.", "Payload Too Large")
            kind = file_type(name, body)
            if kind is None:
                raise _bad(f"{name} cannot be sent. Use PNG, JPEG, GIF, WebP, AVIF, PDF, DOCX, XLSX or TXT.")
            filename = safe_filename(name, kind[1])
            uploads.append(Upload(key, filename, kind[0], body, f"{workspace_id}/{user_id}/{token_urlsafe(18)}-{filename}"))
    # A browser sends every line break as CRLF. VI: Trình duyệt gửi mỗi lần xuống dòng dưới dạng CRLF.
    content = text.get("content", "").replace("\r\n", "\n").strip()
    if not content and not uploads and not kept and not may_be_empty:
        raise _bad("Write something or add a file.")
    content = place_images(content, uploads, stored)
    # Counted with the final addresses, so what was accepted once is accepted when it is edited.
    # VI: Đếm theo địa chỉ cuối cùng, nên bài đã nhận một lần thì lúc sửa vẫn được nhận.
    if len(content) > max_content:
        raise _bad(f"The text may be at most {max_content:,} characters.")
    text["content"] = content
    return Draft(text, uploads, kept | (set(STORED_IMAGE.findall(content)) & set(stored)))


def department_of(draft: Draft) -> str | None:
    department = " ".join(draft.text.get("department", "").split())
    if len(department) > 120:
        raise _bad("The department may be at most 120 characters.")
    return department or None


def place_images(content: str, uploads: list[Upload], stored: Collection[str] = ()) -> str:
    """Points every picture in the text at its stored file. A picture that came with no file, or
    that lives on another site, is refused: it would be lost or would load from outside.
    VI: Trỏ mọi ảnh trong chữ tới tệp đã lưu. Ảnh không kèm tệp, hoặc nằm ở trang khác, bị từ chối:
    VI: nó sẽ bị mất hoặc tải từ bên ngoài.
    """
    images = {f"upload:{upload.key}": upload for upload in uploads if upload.mime_type.startswith("image/")}

    def placed(found: re.Match[str]) -> str:
        known = STORED_IMAGE.fullmatch(found.group(2))
        if known and known.group(1) in stored:
            return found.group(0)
        upload = images.get(found.group(2))
        if upload is None:
            raise _bad("A picture in the text has no file with it. Paste it again or attach it.")
        return f"![{found.group(1)}](/api/v1/attachments/{upload.id}/preview)"

    return IMAGE.sub(placed, content)


@asynccontextmanager
async def stored_files(settings: Any, uploads: list[Upload]) -> AsyncIterator[None]:
    """Stores the files, then runs the block that writes the database; if either fails, the stored
    files are deleted, so a failed post leaves nothing behind.
    VI: Lưu tệp rồi chạy khối ghi database; một trong hai lỗi thì xoá các tệp đã lưu, nên bài gửi hỏng
    VI: không để lại gì.
    """
    storage = MinioStorage(settings)
    try:
        # Every upload ends before a failure is raised, so none lands after the clean-up.
        # VI: Mọi lần tải đều kết thúc trước khi báo lỗi, nên không tệp nào tới sau lúc dọn.
        outcomes = await asyncio.gather(*(storage.put(item.object_key, item.body, item.mime_type) for item in uploads), return_exceptions=True)
        for outcome in outcomes:
            if isinstance(outcome, BaseException):
                raise outcome
        yield
    except BaseException:
        await asyncio.gather(*(storage.delete(item.object_key) for item in uploads), return_exceptions=True)
        raise


async def store_files(db: AsyncSession, settings: Any, uploads: list[Upload]) -> None:
    """Stores files for a transaction that somebody else commits. Their keys stay on the session, so
    that caller can delete them with `discard_files` when the transaction fails.
    VI: Lưu tệp cho một transaction do nơi khác commit. Khoá của tệp nằm lại trên session, để nơi đó
    VI: xoá bằng `discard_files` khi transaction hỏng.
    """
    db.info.setdefault("stored_files", []).extend(item.object_key for item in uploads)
    storage = MinioStorage(settings)
    outcomes = await asyncio.gather(*(storage.put(item.object_key, item.body, item.mime_type) for item in uploads), return_exceptions=True)
    for outcome in outcomes:
        if isinstance(outcome, BaseException):
            raise outcome


async def discard_files(db: AsyncSession, settings: Any) -> None:
    keys = db.info.pop("stored_files", [])
    if keys:
        await remove_files(settings, keys)


async def remove_files(settings: Any, keys: Iterable[str]) -> None:
    """Deletes files whose rows are already gone; one that cannot be deleted now is only wasted space.
    VI: Xoá các tệp đã mất dòng trong database; tệp chưa xoá được lúc này chỉ tốn chỗ lưu.
    """
    storage = MinioStorage(settings)
    await asyncio.gather(*(storage.delete(key) for key in keys), return_exceptions=True)


async def load_file(settings: Any, object_key: str) -> bytes:
    return await MinioStorage(settings).get(object_key)


async def record_files(db: AsyncSession, workspace_id: str, user_id: str, entity_id: str, uploads: list[Upload], now: Any, *, entity_type: str = "intake-submission") -> None:
    # Lists sort by time, so one millisecond apart keeps the order the sender chose.
    # VI: Danh sách xếp theo thời gian, nên cách nhau một mili giây là giữ đúng thứ tự người gửi chọn.
    for index, item in enumerate(uploads):
        await db.execute(
            STORE_ATTACHMENT_INSERT_ATTACHMENTS,
            {"id": item.id, "workspace_id": workspace_id, "uploaded_by": user_id, "entity_type": entity_type, "entity_id": entity_id,
             "object_key": item.object_key, "filename": item.filename, "mime_type": item.mime_type, "size": len(item.body), "now": now + timedelta(milliseconds=index)},
        )


def excerpt(content: str) -> str:
    """First words of a post for a list, without its pictures. VI: Vài chữ đầu của bài cho danh sách, bỏ ảnh."""
    plain = " ".join(IMAGE.sub(" ", content).split())
    return plain if len(plain) <= 200 else f"{plain[:199]}…"
