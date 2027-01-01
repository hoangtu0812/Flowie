from urllib.parse import urlsplit


def endpoint_cookie_path(address: str) -> str:
    """The `Path` that limits a cookie to the directory of the endpoint at this public address.

    The browser compares it with the address it calls, which keeps the proxy's prefix:
    'https://host/flowie/api/v1/auth/mfa/verify' gives '/flowie/api/v1/auth/mfa'. A fixed
    '/api/v1/...' is never sent back under '/flowie/api/...'. Empty when the address has no path.
    VI: `Path` giới hạn cookie trong thư mục của endpoint ở địa chỉ công khai này. Trình duyệt so nó
    VI: với địa chỉ nó gọi, vốn còn tiền tố của proxy: 'https://host/flowie/api/v1/auth/mfa/verify'
    VI: cho ra '/flowie/api/v1/auth/mfa'. Path cố định '/api/v1/...' không bao giờ được gửi lại dưới
    VI: '/flowie/api/...'. Trả về rỗng khi địa chỉ không có đường dẫn.
    """
    return urlsplit(address).path.rsplit('/', 1)[0]
