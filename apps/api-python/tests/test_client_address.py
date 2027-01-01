"""Which address the API takes for the person calling it, with the command its image runs (DTD-2455).

Sign-in limits and the list of devices use that address. Uvicorn itself is started, because reading
`X-Forwarded-For` is its work and its settings come from the command line and the environment.
VI: API lấy địa chỉ nào làm địa chỉ của người gọi, với đúng lệnh image của nó chạy (DTD-2455).
VI: Giới hạn đăng nhập và danh sách thiết bị dùng địa chỉ này. Bài thử chạy chính Uvicorn, vì đọc
VI: `X-Forwarded-For` là việc của nó và thiết lập đến từ dòng lệnh cùng biến môi trường.
"""

import json
import os
import re
import socket
import subprocess
import sys
import time
from contextlib import contextmanager
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[3]
# Loopback addresses other than 127.0.0.1, which Uvicorn trusts unless told otherwise.
# VI: Địa chỉ loopback khác 127.0.0.1, vì Uvicorn mặc định tin 127.0.0.1.
PROXY, STRANGER = "127.0.0.2", "127.0.0.3"
ECHO = """
async def app(scope, receive, send):
    if scope["type"] != "http":
        return
    await send({"type": "http.response.start", "status": 200, "headers": []})
    await send({"type": "http.response.body", "body": scope["client"][0].encode()})
"""


@contextmanager
def api(folder, trusted=None):
    """Runs the image's command on a free port and gives a function that asks it who is calling.
    VI: Chạy lệnh của image trên một cổng trống và trả về hàm hỏi nó ai đang gọi."""
    dockerfile = (ROOT / "infrastructure/docker/python-api.Dockerfile").read_text(encoding="utf-8")
    command = json.loads(re.findall(r"^CMD (\[.*\])$", dockerfile, re.MULTILINE)[-1])
    with socket.socket() as free:
        free.bind(("127.0.0.1", 0))
        port = str(free.getsockname()[1])
    swaps = {"python": sys.executable, "app.main:app": "echo_client:app", "0.0.0.0": "127.0.0.1", "4000": port}
    assert swaps.keys() <= set(command)
    (folder / "echo_client.py").write_text(ECHO, encoding="utf-8")
    environment = {key: value for key, value in os.environ.items() if key != "FORWARDED_ALLOW_IPS"}
    if trusted:
        environment["FORWARDED_ALLOW_IPS"] = trusted
    process = subprocess.Popen([swaps.get(part, part) for part in command], cwd=folder, env=environment)

    def seen(peer, forwarded):
        with httpx.Client(transport=httpx.HTTPTransport(local_address=peer), timeout=5) as client:
            return client.get(f"http://127.0.0.1:{port}/", headers={"x-forwarded-for": forwarded}).text

    try:
        deadline = time.monotonic() + 30
        while True:
            try:
                seen(PROXY, "")
                break
            except httpx.TransportError:
                assert process.poll() is None and time.monotonic() < deadline, "Uvicorn did not start"
                time.sleep(0.1)
        yield seen
    finally:
        process.terminate()
        process.wait(timeout=10)


def test_a_proxy_nobody_named_is_not_believed(tmp_path):
    with api(tmp_path) as seen:
        # Everyone behind it shares its address, but nobody can choose the address they are seen with.
        # VI: Mọi người sau proxy chung một địa chỉ, nhưng không ai tự chọn được địa chỉ của mình.
        assert seen(PROXY, "203.0.113.7") == seen(PROXY, "203.0.113.8") == PROXY


def test_a_named_proxy_gives_each_person_their_own_address(tmp_path):
    with api(tmp_path, PROXY) as seen:
        assert seen(PROXY, "203.0.113.7") == "203.0.113.7"
        assert seen(PROXY, "203.0.113.8") == "203.0.113.8"
        # A proxy adds the real address at the end, after whatever the person sent.
        # VI: Proxy thêm địa chỉ thật vào cuối, sau những gì người gọi tự gửi.
        assert seen(PROXY, "198.51.100.1, 203.0.113.7") == "203.0.113.7"
        assert seen(STRANGER, "203.0.113.7") == STRANGER


def test_two_proxies_in_a_row_are_both_named(tmp_path):
    with api(tmp_path, f"{PROXY},192.0.2.0/24") as seen:
        assert seen(PROXY, "198.51.100.1, 203.0.113.7, 192.0.2.10") == "203.0.113.7"


def test_compose_hands_the_setting_over_and_trusts_only_loopback_without_it():
    compose = (ROOT / "docker-compose.yml").read_text(encoding="utf-8")
    assert "         FORWARDED_ALLOW_IPS: ${FORWARDED_ALLOW_IPS:-127.0.0.1}\n" in compose
