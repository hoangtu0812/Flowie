"""Signing in to the phone app through the phone's browser, on a real database (DTD-2462).

`browser` keeps cookies under their own `Path` as a browser does; `phone` has none, and sends what the
app sends. Each test has a secret of its own, which keeps its request limits apart from the others'.
VI: Đăng nhập app điện thoại bằng trình duyệt của điện thoại, trên cơ sở dữ liệu thật (DTD-2462).
VI: `browser` giữ cookie theo đúng `Path` như trình duyệt; `phone` không có cookie nào và gửi đúng thứ app
VI: gửi. Mỗi bài có khoá riêng, nên giới hạn số lần của bài này không lẫn với bài khác.
"""

import asyncio
import json
import logging
import os
from base64 import urlsafe_b64encode
from contextlib import asynccontextmanager
from dataclasses import replace
from datetime import timedelta
from hashlib import sha256
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
from argon2 import PasswordHasher
from cryptography.fernet import Fernet
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.clock import utcnow
from app.core.config import Settings, _async_database_url
from app.core.identifiers import cuid, hash_token
from app.db.session import get_session
from app.main import create_app
from app.modules.identity import auth
from app.modules.identity.security.mfa.crypto import (
    encrypt_secret,
    new_secret,
    recovery_hash,
)
from app.modules.identity.security.sessions import access_token, decode_access

pytestmark = pytest.mark.skipif(not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured")

ORIGIN = "http://testserver"
PASSWORD = "Example-app-password-2026"
VERIFIER, STATE = "v" * 43, "s" * 43
CHALLENGE = urlsafe_b64encode(sha256(VERIFIER.encode()).digest()).rstrip(b"=").decode()


@asynccontextmanager
async def world(prefix="", **changes):
    engine = create_async_engine(_async_database_url(os.environ["MCP_TEST_DATABASE_URL"]))
    factory = async_sessionmaker(engine, expire_on_commit=False)
    settings = replace(
        Settings.from_environment(),
        app_url=f"{ORIGIN}{prefix}",
        api_public_url=f"{ORIGIN}{prefix}/api/v1",
        auth_jwt_secret=f"app-sign-in-test-secret-{cuid()}",
        auth_cookie_secure=False,
        auth_mfa_encryption_keys=Fernet.generate_key().decode(),
        **changes,
    )
    app = create_app(settings)

    async def session_dependency():
        async with factory() as db:
            yield db

    app.dependency_overrides[get_session] = session_dependency

    async def proxy(scope, receive, send):
        # Takes the prefix off before the API sees the request, as the documented proxy does.
        # VI: Bỏ tiền tố trước khi API nhận yêu cầu, như proxy trong tài liệu triển khai.
        path = scope["path"].removeprefix(prefix)
        await app({**scope, "path": path, "raw_path": path.encode()}, receive, send)

    def client(agent, **headers):
        return httpx.AsyncClient(
            transport=httpx.ASGITransport(app=proxy),
            base_url=f"{ORIGIN}{prefix}/api/v1/auth/",
            headers={"user-agent": agent, **headers},
        )

    async def sql(statement, **values):
        async with factory() as db:
            result = await db.execute(text(statement), values)
            rows = result.mappings().all() if result.returns_rows else []
            await db.commit()
            return rows

    user = SimpleNamespace(id=cuid(), email=f"{cuid()}@example.test")
    now = utcnow()
    try:
        await sql(
            "INSERT INTO users(id,email,name,password_hash,status,created_at,updated_at) VALUES (:id,:email,'Phone owner',:hash,'ACTIVE',:now,:now)",
            id=user.id, email=user.email, hash=PasswordHasher().hash(PASSWORD), now=now,
        )
        async with client("Browser on a phone") as browser, client("Flowie AI, Android") as phone:
            yield SimpleNamespace(settings=settings, browser=browser, phone=phone, sql=sql, user=user)
    finally:
        await sql("DELETE FROM users WHERE id=:id", id=user.id)
        await engine.dispose()


async def sign_in(w):
    answer = await w.browser.post("login", json={"email": w.user.email, "password": PASSWORD})
    assert answer.status_code == 200, answer.text


async def allow(w, *, origin=ORIGIN, challenge=CHALLENGE, state=STATE):
    headers = {} if origin is None else {"origin": origin}
    answer = await w.browser.post("app/codes", data={"challenge": challenge, "state": state}, headers=headers)
    assert answer.status_code == 303, answer.text
    assert "no-store" in answer.headers["cache-control"] and "set-cookie" not in answer.headers
    return answer.headers["location"]


async def code_for(w):
    address = urlsplit(await allow(w))
    asked = parse_qs(address.query)
    assert (address.scheme, address.netloc, address.path) == ("flowie", "signed-in", "")
    assert asked.keys() == {"code", "state"} and asked["state"] == [STATE]
    return asked["code"][0]


async def exchange(w, code, verifier=VERIFIER):
    return await w.phone.post("app/token", json={"code": code, "verifier": verifier})


async def refused(w, code, verifier=VERIFIER):
    answer = await exchange(w, code, verifier)
    assert answer.status_code == 400, answer.text
    assert answer.json()["message"] == "This sign-in cannot be completed. Start again in the app."
    assert await w.sql("SELECT id FROM sessions WHERE user_id=:id AND user_agent='Flowie AI, Android'", id=w.user.id) == []


def holding(access):
    return {"cookie": f"flowie_access={access}"}


@pytest.mark.parametrize("prefix", ["", "/flowie"])
def test_an_account_with_two_steps_signs_the_app_in_as_a_device_of_its_own(prefix, caplog):
    asyncio.run(whole_sign_in(prefix, caplog))


async def whole_sign_in(prefix, caplog):
    caplog.set_level(logging.DEBUG)
    async with world(prefix) as w:
        recovery = "abc123ff" * 4
        await w.sql(
            "INSERT INTO account_mfa(user_id,secret_cipher,enabled_at,recovery_hashes) VALUES (:user,:cipher,:now,CAST(:hashes AS jsonb))",
            user=w.user.id,
            cipher=encrypt_secret(w.settings, w.user.id, new_secret()),
            now=utcnow() - timedelta(minutes=1),
            hashes=json.dumps([recovery_hash(w.user.id, recovery)]),
        )
        page = f"/auth/app?challenge={CHALLENGE}&state={STATE}"
        first = await w.browser.post("login", json={"email": w.user.email, "password": PASSWORD, "next": page})
        assert first.json() == {"data": {"mfaRequired": True}}
        second = await w.browser.post("mfa/verify", json={"code": recovery, "kind": "RECOVERY"})
        assert second.status_code == 200 and second.json()["data"]["next"] == page

        code = await code_for(w)
        answer = await exchange(w, code)
        assert answer.status_code == 200, answer.text
        assert "set-cookie" not in answer.headers and "no-store" in answer.headers["cache-control"]
        tokens = answer.json()["data"]
        assert {key: tokens["user"][key] for key in ("id", "name", "email")} == {
            "id": w.user.id, "name": "Phone owner", "email": w.user.email,
        }
        assert (await exchange(w, code)).status_code == 400

        # A row of its own, with the proof the browser session holds. VI: Một dòng riêng, mang bằng chứng
        # VI: xác minh của phiên trình duyệt.
        rows = {
            row["user_agent"]: row
            for row in await w.sql("SELECT user_agent,auth_method,authenticated_at,mfa_verified_at FROM sessions WHERE user_id=:id", id=w.user.id)
        }
        phone, browser = rows["Flowie AI, Android"], rows["Browser on a phone"]
        assert phone["mfa_verified_at"] is not None
        for key in ("auth_method", "authenticated_at", "mfa_verified_at"):
            assert phone[key] == browser[key]

        # Refreshing by body answers in the body and sets no cookie; an old token is spent.
        # VI: Làm mới bằng thân thì trả trong thân và không đặt cookie; token cũ hết hiệu lực.
        renewed = await w.phone.post("refresh", json={"refreshToken": tokens["refreshToken"]})
        assert renewed.status_code == 200 and "set-cookie" not in renewed.headers
        fresh = renewed.json()["data"]
        assert fresh["refreshToken"] != tokens["refreshToken"] and fresh["user"]["id"] == w.user.id
        by_cookie = await w.browser.post("refresh")
        assert by_cookie.status_code == 200 and "flowie_refresh" in by_cookie.cookies
        assert "refreshToken" not in by_cookie.json()["data"]

        devices = (await w.phone.get("sessions", headers=holding(fresh["accessToken"]))).json()["data"]
        assert {row["userAgent"]: row["current"] for row in devices} == {"Flowie AI, Android": True, "Browser on a phone": False}

        # Signing out after the access token ran out still ends this session, and only this one.
        # VI: Đăng xuất khi access đã hết hạn vẫn kết thúc phiên này, và chỉ phiên này.
        actor = decode_access(fresh["accessToken"], w.settings)
        stale = access_token({"id": w.user.id, "auth_version": actor["ver"]}, actor["sid"], replace(w.settings, auth_access_token_ttl_seconds=-60))
        out = await w.phone.post("logout", json={"refreshToken": fresh["refreshToken"]}, headers=holding(stale))
        assert out.status_code == 204 and "set-cookie" not in out.headers
        assert (await w.phone.get("sessions", headers=holding(fresh["accessToken"]))).status_code == 401
        assert (await w.phone.post("refresh", json={"refreshToken": fresh["refreshToken"]})).status_code == 401
        assert (await w.browser.get("sessions")).status_code == 200

        stored = str(await w.sql("SELECT * FROM app_sign_in_codes WHERE user_id=:id", id=w.user.id))
        assert hash_token(code) in stored and code not in stored and VERIFIER not in stored
        for secret in (code, VERIFIER, tokens["accessToken"], tokens["refreshToken"], fresh["refreshToken"]):
            assert secret not in caplog.text


def test_the_browser_can_sign_the_phone_out_alone():
    async def run():
        async with world() as w:
            await sign_in(w)
            tokens = (await exchange(w, await code_for(w))).json()["data"]
            phone = next(row for row in (await w.browser.get("sessions")).json()["data"] if row["userAgent"] == "Flowie AI, Android")
            assert (await w.browser.delete(f"sessions/{phone['id']}")).status_code == 200
            assert (await w.phone.get("sessions", headers=holding(tokens["accessToken"]))).status_code == 401
            assert (await w.phone.post("refresh", json={"refreshToken": tokens["refreshToken"]})).status_code == 401
            assert (await w.browser.get("sessions")).status_code == 200

    asyncio.run(run())


async def phone_session(w):
    await sign_in(w)
    return (await exchange(w, await code_for(w))).json()["data"]["refreshToken"]


async def renew(w, token, attempt="a"):
    answer = await w.phone.post("refresh", json={"refreshToken": token, "attempt": attempt * 43})
    return answer.json()["data"] if answer.status_code == 200 else answer.status_code


def test_a_refresh_whose_answer_was_lost_can_be_asked_again():
    async def run():
        async with world() as w:
            first = await phone_session(w)
            second = (await renew(w, first))["refreshToken"]
            # Days later, as after a phone was off. VI: Nhiều ngày sau, như khi điện thoại bị tắt.
            await w.sql("UPDATE sessions SET last_used_at=last_used_at-interval '9 days',created_at=created_at-interval '9 days' WHERE user_id=:id", id=w.user.id)
            again = await renew(w, first)
            assert again != 401, "the phone is signed out because one answer was lost"
            assert again["refreshToken"] == second != first
            assert (await w.phone.get("sessions", headers=holding(again["accessToken"]))).status_code == 200
            # The new one goes on as always. VI: Token mới dùng tiếp như thường.
            third = (await renew(w, second, "b"))["refreshToken"]
            assert third not in (first, second)
            assert len(await w.sql("SELECT id FROM sessions WHERE user_id=:id AND revoked_at IS NULL", id=w.user.id)) == 2

    asyncio.run(run())


def test_two_refreshes_at_once_give_one_token():
    async def run():
        async with world() as w:
            first = await phone_session(w)
            answers = await asyncio.gather(*(renew(w, first) for _ in range(4)))
            assert 401 not in answers
            assert len({answer["refreshToken"] for answer in answers}) == 1

    asyncio.run(run())


@pytest.mark.parametrize("more,attempt", [(0, "x"), (1, "a"), (3, "x")], ids=["another attempt", "the attempt of two refreshes ago", "a thief far ahead"])
def test_an_old_refresh_token_ends_the_session(more, attempt):
    async def run():
        async with world() as w:
            first = await phone_session(w)
            newest = await renew(w, first)
            for count in range(more):
                newest = await renew(w, newest["refreshToken"], str(count))
            assert await renew(w, first, attempt) == 401
            assert (await w.phone.get("sessions", headers=holding(newest["accessToken"]))).status_code == 401
            assert await renew(w, newest["refreshToken"], "y") == 401
            events = (await w.browser.get(f"{ORIGIN}/api/v1/account-security/events?kind=SESSION_REVOKED")).json()["data"]
            assert [event["method"] for event in events] == ["REFRESH_REUSED"]
            # Only the phone is signed out. VI: Chỉ điện thoại bị đăng xuất.
            assert (await w.browser.post("refresh")).status_code == 200

    asyncio.run(run())


@pytest.mark.parametrize(
    "between",
    [
        "UPDATE sessions SET revoked_at=now() WHERE user_id=:id",
        "UPDATE sessions SET expires_at=now()-interval '1 second' WHERE user_id=:id",
        "UPDATE users SET status='SUSPENDED' WHERE id=:id",
    ],
    ids=["revoked", "ran out", "account locked"],
)
def test_asking_again_opens_no_session_that_has_ended(between):
    async def run():
        async with world() as w:
            first = await phone_session(w)
            await renew(w, first)
            await w.sql(between, id=w.user.id)
            assert await renew(w, first) == 401

    asyncio.run(run())


def test_signing_out_works_with_the_token_before_the_lost_answer():
    async def run():
        async with world() as w:
            first = await phone_session(w)
            newest = await renew(w, first)
            assert (await w.phone.post("logout", json={"refreshToken": first})).status_code == 204
            assert await renew(w, newest["refreshToken"], "b") == 401 == await renew(w, first)
            assert (await w.phone.get("sessions", headers=holding(newest["accessToken"]))).status_code == 401

    asyncio.run(run())


def test_a_made_up_refresh_token_ends_nothing():
    async def run():
        async with world() as w:
            first = await phone_session(w)
            newest = (await renew(w, (await renew(w, first))["refreshToken"], "b"))["refreshToken"]
            session, count, proof = newest.split(".")
            for wrong in (f"{session}.0.{proof}", f"{session}.9.{proof}", f"{session}.0.", session, f"{session}.٠.{proof}", f"{session}.{'9' * 400}.{proof}"):
                assert await renew(w, wrong) == 401
                assert (await w.phone.post("logout", json={"refreshToken": wrong})).status_code == 204
            assert (await w.phone.post("refresh", json={"refreshToken": newest, "attempt": "short"})).status_code == 400
            assert count == "2" and await renew(w, newest, "c") != 401

    asyncio.run(run())


def test_a_browser_gets_no_second_use_of_a_refresh_token():
    async def run():
        async with world() as w:
            await sign_in(w)
            first = w.browser.cookies["flowie_refresh"]
            assert (await w.browser.post("refresh")).status_code == 200
            assert await renew(w, first) == 401
            # As before, and the session goes on. VI: Như trước, và phiên vẫn đi tiếp.
            assert (await w.browser.post("refresh")).status_code == 200

    asyncio.run(run())


def test_one_code_makes_one_session_even_when_asked_twice_at_once():
    async def run():
        async with world() as w:
            await sign_in(w)
            code = await code_for(w)
            answers = await asyncio.gather(exchange(w, code), exchange(w, code))
            assert sorted(answer.status_code for answer in answers) == [200, 400]

    asyncio.run(run())


def test_a_wrong_verifier_spends_the_code():
    async def run():
        async with world() as w:
            await sign_in(w)
            code = await code_for(w)
            await refused(w, code, "w" * 43)
            await refused(w, code)

    asyncio.run(run())


@pytest.mark.parametrize(
    "between",
    [
        "UPDATE app_sign_in_codes SET expires_at=expires_at-interval '61 seconds' WHERE user_id=:id",
        "UPDATE sessions SET revoked_at=now() WHERE user_id=:id",
        "UPDATE users SET status='SUSPENDED' WHERE id=:id",
        "UPDATE users SET auth_version=auth_version+1 WHERE id=:id",
    ],
    ids=["a minute later", "session revoked", "account locked", "password changed"],
)
def test_a_code_dies_with_its_minute_its_session_and_its_account(between):
    async def run():
        async with world() as w:
            await sign_in(w)
            code = await code_for(w)
            await w.sql(between, id=w.user.id)
            await refused(w, code)

    asyncio.run(run())


def test_only_flowies_own_page_gets_a_code():
    async def run():
        async with world() as w:
            page = f"{ORIGIN}/auth/app?"
            kept = f"challenge={CHALLENGE}&state={STATE}&error="
            # Signed out. VI: Chưa đăng nhập.
            assert await allow(w) == f"{page}{kept}expired"
            await sign_in(w)
            for origin in (None, "null", "http://other.testserver", "https://testserver", "http://testserver:81"):
                assert await allow(w, origin=origin) == f"{page}{kept}refused"
            for wrong in (
                {"state": "x&code=stolen"}, {"state": ""}, {"state": STATE + "\n"}, {"state": "é" * 43},
                {"challenge": CHALLENGE + "="}, {"challenge": VERIFIER[:42]},
            ):
                assert await allow(w, **wrong) == f"{page}error=refused"
            actor = decode_access(w.browser.cookies["flowie_access"], w.settings)
            old = access_token({"id": w.user.id, "auth_version": actor["ver"]}, actor["sid"], replace(w.settings, auth_access_token_ttl_seconds=-60))
            w.browser.cookies.clear()
            w.browser.headers["cookie"] = f"flowie_access={old}"
            assert await allow(w) == f"{page}{kept}expired"
            assert await w.sql("SELECT id FROM app_sign_in_codes WHERE user_id=:id", id=w.user.id) == []

    asyncio.run(run())


def test_codes_and_exchanges_are_counted():
    async def run():
        async with world(auth_login_account_limit=1) as w:
            await sign_in(w)
            await code_for(w)
            assert (await allow(w)).endswith("&error=limit")
        async with world(auth_login_ip_limit=1) as w:
            assert (await exchange(w, "c" * 43)).status_code == 400
            assert (await exchange(w, "c" * 43)).status_code == 429

    asyncio.run(run())


def test_a_failed_microsoft_sign_in_keeps_the_page_that_asked(monkeypatch):
    async def run():
        async def fail(*args):
            raise ValueError("The sign-in was cancelled.")

        monkeypatch.setattr(auth, "_microsoft_client", lambda _: SimpleNamespace(complete_flow=fail))
        async with world() as w:
            flow = auth._microsoft_flow_token({}, next_path="/auth/app?state=x", timezone_name="UTC", settings=w.settings)
            answer = await w.browser.get("microsoft/callback", headers={"cookie": f"{auth.MICROSOFT_FLOW_COOKIE}={flow}"})
            back = urlsplit(answer.headers["location"])
            assert back.path == "/auth/login"
            assert parse_qs(back.query) == {
                "azure_error": ["Microsoft sign-in could not be completed."], "next": ["/auth/app?state=x"],
            }

    asyncio.run(run())
