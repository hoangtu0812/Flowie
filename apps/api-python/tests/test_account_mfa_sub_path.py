"""Two-factor sign-in at the host root and under a sub-path such as /flowie (DTD-2456).

The client keeps cookies as a browser does: one is sent back only under its own `Path`.
VI: Đăng nhập hai lớp ở gốc tên miền và dưới đường dẫn con như /flowie (DTD-2456). Client giữ cookie
VI: như trình duyệt: mỗi cookie chỉ được gửi lại dưới đúng `Path` của nó.
"""

import asyncio
import json
import os
from dataclasses import replace
from datetime import timedelta
from types import SimpleNamespace

import httpx
import pytest
from argon2 import PasswordHasher
from cryptography.fernet import Fernet
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.clock import utcnow
from app.core.config import Settings, _async_database_url
from app.core.identifiers import cuid
from app.db.session import get_session
from app.main import create_app
from app.modules.identity import auth
from app.modules.identity.security.mfa.crypto import (
    encrypt_secret,
    new_secret,
    recovery_hash,
)
from app.modules.identity.security.mfa.login import COOKIE
from app.services.microsoft_identity import MicrosoftProfile


@pytest.mark.skipif(
    not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured"
)
@pytest.mark.parametrize("prefix", ["", "/flowie"])
def test_a_second_factor_completes_either_sign_in_and_clears_its_cookie(monkeypatch, prefix):
    asyncio.run(verify_sign_ins(monkeypatch, prefix))


async def verify_sign_ins(monkeypatch, prefix):
    engine = create_async_engine(_async_database_url(os.environ["MCP_TEST_DATABASE_URL"]))
    factory = async_sessionmaker(engine, expire_on_commit=False)
    settings = replace(
        Settings.from_environment(),
        auth_jwt_secret="mfa-sub-path-at-least-32-characters",
        auth_cookie_secure=False,
        auth_mfa_encryption_keys=Fernet.generate_key().decode(),
        api_public_url=f"http://testserver{prefix}/api/v1",
    )
    identifier, password = cuid(), "Example-MFA-password-2026"
    email, codes = identifier + "@example.test", ["abc123ff" * 4, "def456aa" * 4]

    app = create_app(settings)

    async def session_dependency():
        async with factory() as db:
            yield db

    app.dependency_overrides[get_session] = session_dependency

    async def proxy(scope, receive, send):
        # Takes the prefix off before the API sees the request, as the documented proxy does.
        # VI: Bỏ tiền tố trước khi API nhận yêu cầu, như proxy trong tài liệu triển khai.
        assert scope["path"].startswith(prefix + "/api/")
        path = scope["path"].removeprefix(prefix)
        await app({**scope, "path": path, "raw_path": path.encode()}, receive, send)

    async def finish(client, code):
        challenge = next(cookie for cookie in client.cookies.jar if cookie.name == COOKIE)
        assert challenge.path == f"{prefix}/api/v1/auth/mfa"
        assert "flowie_access" not in client.cookies
        result = await client.post(
            f"{prefix}/api/v1/auth/mfa/verify", json={"code": code, "kind": "RECOVERY"}
        )
        assert result.status_code == 200, result.text
        assert COOKIE not in client.cookies and "flowie_access" in client.cookies
        assert (await client.get(f"{prefix}/api/v1/users/me")).status_code == 200

    def browser():
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=proxy), base_url="http://testserver"
        )

    try:
        async with factory() as db:
            now = utcnow()
            await db.execute(
                text(
                    "INSERT INTO users(id,email,name,password_hash,status,created_at,updated_at) VALUES (:id,:email,'MFA sub-path',:hash,'ACTIVE',:now,:now)"
                ),
                {"id": identifier, "email": email, "hash": PasswordHasher().hash(password), "now": now},
            )
            await db.execute(
                text(
                    "INSERT INTO account_mfa(user_id,secret_cipher,enabled_at,recovery_hashes) VALUES (:user,:cipher,:now,CAST(:hashes AS jsonb))"
                ),
                {
                    "user": identifier,
                    "cipher": encrypt_secret(settings, identifier, new_secret()),
                    "now": now - timedelta(minutes=1),
                    "hashes": json.dumps([recovery_hash(identifier, code) for code in codes]),
                },
            )
            await db.commit()

        async with browser() as client:
            login = await client.post(
                f"{prefix}/api/v1/auth/login", json={"email": email, "password": password}
            )
            assert login.json() == {"data": {"mfaRequired": True}}
            await finish(client, codes[0])

        # Only the answers of Microsoft are made up; the callback and the database are real.
        # VI: Chỉ câu trả lời của Microsoft là giả; callback và cơ sở dữ liệu là thật.
        async def complete(*args):
            return MicrosoftProfile(cuid(), "tenant", email, "MFA Microsoft", None), "graph-token"

        async def photo(*args):
            return None

        monkeypatch.setattr(
            auth,
            "_microsoft_client",
            lambda _: SimpleNamespace(complete_flow=complete, download_photo=photo),
        )
        async with browser() as client:
            client.cookies.set(
                auth.MICROSOFT_FLOW_COOKIE,
                auth._microsoft_flow_token(
                    {}, next_path="/safe/path", timezone_name="UTC", settings=settings
                ),
            )
            callback = await client.get(f"{prefix}/api/v1/auth/microsoft/callback")
            assert callback.headers["location"].endswith("/auth/mfa?next=%2Fsafe%2Fpath")
            await finish(client, codes[1])
    finally:
        async with factory() as db:
            await db.execute(text("DELETE FROM users WHERE id=:id"), {"id": identifier})
            await db.commit()
        await engine.dispose()
