"""Renders UI Map screens to PNG for agents (DTD-1128).

A separate container so that the HTML agents write, which runs its scripts here, never shares a
process or a secret with the API: this service has no database, storage or auth configuration,
publishes no port, and its pages may only load the CDNs the HTML preview allows (everything else,
including other containers, is aborted). Each render gets a fresh browser context and a time limit.
VI: Render màn hình UI Map thành PNG cho agent (DTD-1128). Là container riêng để HTML do agent
VI: viết, vốn chạy script ở đây, không bao giờ chung tiến trình hay secret với API: service này
VI: không có cấu hình database, storage hay xác thực, không mở cổng ra ngoài, và trang chỉ được tải
VI: từ các CDN mà bản xem trước HTML cho phép (mọi thứ khác, kể cả container khác, đều bị chặn).
VI: Mỗi lần render dùng một browser context mới và có giới hạn thời gian.
"""

from __future__ import annotations

import asyncio
import hmac
import os
from contextlib import asynccontextmanager
from urllib.parse import urlsplit

from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import Response
from playwright.async_api import Route, async_playwright
from pydantic import BaseModel, Field

ALLOWED_HOSTS = {
    "cdn.jsdelivr.net", "unpkg.com", "cdnjs.cloudflare.com", "cdn.tailwindcss.com",
    "fonts.googleapis.com", "fonts.gstatic.com",
}
TOKEN = os.getenv("UI_RENDERER_TOKEN", "")
TIMEOUT_MS = 10_000
SLOTS = asyncio.Semaphore(int(os.getenv("UI_RENDERER_CONCURRENCY", "2")))


def allowed(url: str) -> bool:
    parts = urlsplit(url)
    if parts.scheme in {"data", "blob", "about"}:
        return True
    return parts.scheme == "https" and (parts.hostname or "") in ALLOWED_HOSTS


class RenderInput(BaseModel):
    html: str = Field(max_length=1_500_000)
    width: int = Field(default=1280, ge=320, le=2560)
    height: int = Field(default=800, ge=320, le=4000)
    fullPage: bool = False


@asynccontextmanager
async def lifespan(app: FastAPI):
    async with async_playwright() as playwright:
        app.state.browser = await playwright.chromium.launch(args=["--disable-dev-shm-usage"])
        yield
        await app.state.browser.close()


app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)


async def guard(route: Route) -> None:
    if allowed(route.request.url):
        await route.continue_()
    else:
        await route.abort("blockedbyclient")


@app.get("/healthz")
async def healthz() -> dict:
    return {"ok": app.state.browser.is_connected()}


@app.post("/render")
async def render(payload: RenderInput, authorization: str = Header(default="")) -> Response:
    if TOKEN and not hmac.compare_digest(authorization, f"Bearer {TOKEN}"):
        raise HTTPException(401, "Unauthorized")
    async with SLOTS:
        context = await app.state.browser.new_context(
            viewport={"width": payload.width, "height": payload.height},
            service_workers="block", accept_downloads=False,
        )
        try:
            page = await context.new_page()
            await page.route("**/*", guard)
            try:
                await page.set_content(payload.html, wait_until="load", timeout=TIMEOUT_MS)
                await page.wait_for_load_state("networkidle", timeout=3_000)
            except Exception:  # noqa: BLE001 - a slow CDN still yields what has rendered so far
                pass
            image = await page.screenshot(full_page=payload.fullPage, timeout=TIMEOUT_MS)
        finally:
            await context.close()
    return Response(image, media_type="image/png")
