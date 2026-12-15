from starlette.staticfiles import StaticFiles


class DesktopReleases(StaticFiles):
    """Serves the Flowie Desktop installers and the files that announce them.

    Whole files only: the Starlette release in use takes quadratic time on a crafted Range header
    (CVE-2025-62727), and anyone can call this address.
    VI: Phát bộ cài Flowie Desktop và các file báo phiên bản mới.
    VI: Chỉ gửi nguyên file: bản Starlette đang dùng tốn thời gian bậc hai với header Range cố ý dựng
    VI: (CVE-2025-62727), mà ai cũng gọi được địa chỉ này.
    """

    async def __call__(self, scope, receive, send):
        headers = [header for header in scope["headers"] if header[0] != b"range"]
        await super().__call__({**scope, "headers": headers}, receive, send)
