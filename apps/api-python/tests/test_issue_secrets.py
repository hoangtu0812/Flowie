"""Secret blocks in issue descriptions and the account 30-minute unlock window (DTD-1831).

VI: Khối bí mật trong mô tả issue và phiên mở khóa 30 phút theo tài khoản (DTD-1831).
"""

import asyncio
import csv
import os
from dataclasses import replace
from datetime import UTC, timedelta
from io import StringIO
from types import SimpleNamespace

import pytest
from argon2 import PasswordHasher
from cryptography.fernet import Fernet
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from starlette.requests import Request

from app.core.clock import utcnow
from app.core.config import Settings, _async_database_url
from app.core.errors import ApiError
from app.core.identifiers import cuid
from app.modules.data_exchange.contracts import IssueExport
from app.modules.data_exchange.exports import export_issues
from app.modules.identity.auth import create_workspace_bootstrap
from app.modules.identity.security.mfa import actions as mfa_actions
from app.modules.identity.security.mfa.crypto import totp
from app.modules.identity.security.sessions import (
    active_identity,
    create_session,
    decode_access,
)
from app.modules.work_items.contracts import CreateIssueInput, UpdateIssueInput
from app.modules.work_items.issue_queries import issue_row
from app.modules.work_items.issue_secrets.api import (
    SecretVerification,
    lock,
    reopen,
    status,
    unlock,
)
from app.modules.work_items.issue_secrets.blocks import (
    merge_secret_blocks,
    normalize_description,
    parse_secret_blocks,
    redact_description,
)
from app.modules.work_items.issues import create_issue, update_issue


def test_secret_block_parsing_redaction_and_merge_round_trip():
    source = (
        "Intro\n\n```flowie-secret\nfirst\nsecond\n```\n\n"
        "Outro\n\n````flowie-secret id=keep\ncontains ``` fence\n````"
    )
    blocks = parse_secret_blocks(source)
    assert [block.body for block in blocks] == [
        "first\nsecond",
        "contains ``` fence",
    ]
    normalized = normalize_description(source)
    assert normalized is not None
    ids = [block.id for block in parse_secret_blocks(normalized)]
    assert ids[0] and ids[1] == "keep"
    redacted = redact_description(normalized, False)
    assert redacted is not None
    assert "first" not in redacted and "contains" not in redacted
    assert "Intro" in redacted and "Outro" in redacted
    assert "keep" in redacted
    # A locked edit keeps stored bodies by id even when the client sends empty bodies.
    assert merge_secret_blocks(redacted, normalized, False) == normalized
    edited = redacted.replace("Intro", "Intro edited")
    merged = merge_secret_blocks(edited, normalized, False)
    assert merged is not None and merged.startswith("Intro edited")
    assert "first\nsecond" in merged and "contains ``` fence" in merged
    # An unlocked account may replace the secret body directly.
    changed = normalized.replace("first\nsecond", "new secret")
    assert merge_secret_blocks(changed, normalized, True) == changed
    assert redact_description(normalized, True) == normalized


# Every form the web client reads as a secret must be hidden from a locked reader and restored
# unchanged by a locked save (DTD-1843).
# VI: Mọi dạng mà web đọc là bí mật phải được che với người đọc đang khóa và được phục hồi nguyên
# VI: vẹn khi lưu lúc khóa (DTD-1843).
@pytest.mark.parametrize(
    "source",
    [
        "Login `flowie-secret id=a HIDDEN` then go",
        "| Name | Value |\n| --- | --- |\n| pw | `flowie-secret id=a HIDDEN%7Cx` |",
        "``flowie-secret id=a HIDDEN ` x``",
        "`flowie-secret id=a HIDDEN`\n`flowie-secret id=b HIDDEN two`",
        "A stray ` mark\n\n- `flowie-secret id=a HIDDEN`",
        "- one\n  - two\n\n    - three\n\n      ```flowie-secret id=a\n      HIDDEN\n        kept indent\n      ```\n",
        "1. ```flowie-secret id=a\n   HIDDEN\n   ```",
        "> ```flowie-secret id=a\n> HIDDEN\n> ```\n> after",
        "```flowie-secret id=a\nHIDDEN\n    ```\nHIDDEN tail\n```",
        "Text\n\n```flowie-secret id=a\nHIDDEN",
    ],
)
def test_every_secret_form_is_hidden_and_survives_a_locked_save(source):
    redacted = redact_description(source, False)
    assert redacted is not None and "HIDDEN" not in redacted
    assert "id=a" in redacted
    merged = merge_secret_blocks(redacted, source, False)
    bodies = [block.body for block in parse_secret_blocks(source)]
    assert all("HIDDEN" in body for body in bodies)
    assert [block.body for block in parse_secret_blocks(merged)] == bodies
    assert "HIDDEN" not in (redact_description(merged, False) or "")


def test_tilde_fences_are_secrets_and_plain_mentions_are_not():
    assert "HIDDEN" not in (
        redact_description("~~~flowie-secret id=a\nHIDDEN\n~~~", False) or ""
    )
    for text_only in [
        "The `flowie-secret` block",
        "`flowie-secret without an id`",
        "```ts\nconst value = 1;\n```",
    ]:
        assert parse_secret_blocks(text_only) == []
        assert normalize_description(text_only) == text_only


def test_a_locked_save_with_a_shorter_fence_never_exposes_the_body():
    stored = "````flowie-secret id=a\none\n```\nHIDDEN\n````"
    # The locked editor only knows an empty body, so it sends the shortest fence.
    merged = merge_secret_blocks("```flowie-secret id=a\n\n```", stored, False)
    assert merged == stored


def test_copied_and_unfinished_secrets_get_their_own_id_and_an_end():
    copied = "`flowie-secret id=a one` and `flowie-secret id=a two`"
    first, second = parse_secret_blocks(normalize_description(copied))
    assert (first.id, first.body, second.body) == ("a", "one", "two")
    assert second.id != "a"
    unfinished = normalize_description("```flowie-secret\nbody\n")
    (block,) = parse_secret_blocks(unfinished)
    assert block.closed and block.id and block.body == "body"


@pytest.mark.skipif(
    not os.getenv("MCP_TEST_DATABASE_URL"), reason="Test database not configured"
)
def test_secret_blocks_are_redacted_until_verified_and_expire_after_30_minutes():
    asyncio.run(verify_secret_unlock())


async def verify_secret_unlock():
    engine = create_async_engine(
        _async_database_url(os.environ["MCP_TEST_DATABASE_URL"])
    )
    factory = async_sessionmaker(engine, expire_on_commit=False)
    settings = replace(
        Settings.from_environment(),
        auth_jwt_secret="issue-secret-test-secret-32-characters",
        auth_cookie_secure=False,
        auth_mfa_encryption_keys=Fernet.generate_key().decode(),
    )
    request = Request(
        {
            "type": "http",
            "headers": [],
            "client": ("127.0.0.1", 1234),
            "method": "POST",
            "path": "/",
            "app": SimpleNamespace(state=SimpleNamespace(settings=settings)),
        }
    )
    owner_id = cuid()
    password = "Example-Secret-password-2026"
    email = owner_id + "@example.test"
    try:
        async with factory() as db:
            now = utcnow()
            await db.execute(
                text(
                    "INSERT INTO users(id,email,name,password_hash,status,created_at,updated_at)"
                    " VALUES (:id,:email,'Vault owner',:encoded,'ACTIVE',:now,:now)"
                ),
                {
                    "id": owner_id,
                    "email": email,
                    "encoded": PasswordHasher().hash(password),
                    "now": now,
                },
            )
            seed = await create_workspace_bootstrap(
                db,
                user_id=owner_id,
                organization_name="Secrets",
                workspace_name=cuid(),
                now=now,
            )
            workspace, team = seed["workspace_id"], seed["team_id"]
            await db.commit()
            owner = {"id": owner_id, "name": "Vault owner", "email": email}
            secret_body = "TOP SECRET\nline 2"
            original = (
                "Intro\n\n```flowie-secret\n"
                + secret_body
                + "\n```\n\nOutro"
            )
            created = (
                await create_issue(
                    CreateIssueInput(
                        workspaceId=workspace,
                        teamId=team,
                        title="Vault issue",
                        description=original,
                    ),
                    owner,
                    db,
                )
            )["data"]
            await db.commit()
            issue_id = created["id"]
            block_id = parse_secret_blocks(created["description"])[0].id
            assert block_id
            # Locked responses carry the fences and id but no secret body.
            assert created["secretUnlocked"] is False
            assert created["secretUnlockedUntil"] is None
            assert "TOP SECRET" not in created["description"]
            stored = (
                await db.execute(
                    text("SELECT description FROM issues WHERE id=:id"),
                    {"id": issue_id},
                )
            ).scalar_one()
            assert secret_body in stored
            assert block_id in stored

            # A normal edit while locked keeps the stored body by id.
            edited = (
                "Intro edited\n\n```flowie-secret id="
                + block_id
                + "\n\n```\n\nOutro"
            )
            updated = (
                await update_issue(
                    issue_id,
                    UpdateIssueInput(description=edited),
                    workspace,
                    owner,
                    db,
                )
            )["data"]
            await db.commit()
            assert "TOP SECRET" not in updated["description"]
            stored = (
                await db.execute(
                    text("SELECT description FROM issues WHERE id=:id"),
                    {"id": issue_id},
                )
            ).scalar_one()
            assert "Intro edited" in stored and secret_body in stored

            user_row = dict(
                (
                    await db.execute(
                        text("SELECT * FROM users WHERE id=:id"), {"id": owner_id}
                    )
                )
                .mappings()
                .one()
            )
            access, _ = await create_session(db, user_row, request, settings)
            actor = await active_identity(db, decode_access(access, settings))
            await db.commit()

            with pytest.raises(ApiError) as wrong:
                await unlock(
                    SecretVerification(password="wrong-password"),
                    request,
                    actor,
                    db,
                )
            assert wrong.value.status_code == 401
            count = (
                await db.execute(
                    text(
                        "SELECT COUNT(*) FROM issue_secret_unlocks WHERE user_id=:id"
                    ),
                    {"id": owner_id},
                )
            ).scalar_one()
            assert count == 0

            before = utcnow()
            unlocked = await unlock(
                SecretVerification(password=password), request, actor, db
            )
            until = unlocked["data"]["unlockedUntil"]
            assert unlocked["data"]["unlocked"] is True
            assert before + timedelta(minutes=29, seconds=50) <= until
            assert until <= before + timedelta(minutes=30, seconds=10)
            row = (
                (
                    await db.execute(
                        text(
                            "SELECT user_id,unlocked_until FROM issue_secret_unlocks WHERE user_id=:id"
                        ),
                        {"id": owner_id},
                    )
                )
                .mappings()
                .one()
            )
            assert row["user_id"] == owner_id
            assert row["unlocked_until"] == until
            status_data = (
                await status(request, actor, db)
            )["data"]
            assert status_data["unlocked"] is True
            assert status_data["hasPassword"] is True
            assert status_data["mfaEnabled"] is False

            revealed = await issue_row(db, issue_id, workspace, owner_id)
            assert revealed["secretUnlocked"] is True
            assert revealed["secretUnlockedUntil"] == until
            assert secret_body in revealed["description"]

            # Exports follow the same window as the issue screen.
            exported = await export_issues(
                db, owner, IssueExport(workspaceId=workspace)
            )
            rows = list(csv.reader(StringIO(exported.decode("utf-8-sig"))))
            assert any(secret_body in cell for row in rows for cell in row)

            # Locking hides the secret from every read at once; reopening within the verified 30
            # minutes needs no proof and never extends them (DTD-1843).
            # VI: Khóa lại ẩn bí mật ở mọi đường đọc ngay lập tức; mở lại trong 30 phút đã xác minh
            # VI: không cần bằng chứng và không kéo dài thêm (DTD-1843).
            assert (await lock(actor, db))["data"]["unlocked"] is False
            locked_row = await issue_row(db, issue_id, workspace, owner_id)
            assert locked_row["secretUnlocked"] is False
            assert "TOP SECRET" not in locked_row["description"]
            assert (await status(request, actor, db))["data"]["unlocked"] is False
            reopened = (await reopen(actor, db))["data"]
            assert reopened == {"unlocked": True, "unlockedUntil": until}
            await lock(actor, db)
            await db.execute(
                text(
                    "UPDATE issue_secret_unlocks SET verified_at=:old WHERE user_id=:id"
                ),
                {"id": owner_id, "old": utcnow() - timedelta(minutes=31)},
            )
            assert (await reopen(actor, db))["data"]["unlocked"] is False

            past = utcnow() - timedelta(seconds=1)
            await db.execute(
                text(
                    "UPDATE issue_secret_unlocks SET unlocked_until=:past WHERE user_id=:id"
                ),
                {"id": owner_id, "past": past},
            )
            await db.commit()
            expired = await issue_row(db, issue_id, workspace, owner_id)
            assert expired["secretUnlocked"] is False
            assert expired["secretUnlockedUntil"] is None
            assert "TOP SECRET" not in expired["description"]
            exported = await export_issues(
                db, owner, IssueExport(workspaceId=workspace)
            )
            rows = list(csv.reader(StringIO(exported.decode("utf-8-sig"))))
            assert all(secret_body not in cell for row in rows for cell in row)
            status_data = (await status(request, actor, db))["data"]
            assert status_data["unlocked"] is False
            assert status_data["unlockedUntil"] is None

            # MFA-enabled accounts must also supply an authenticator or recovery code; a password
            # alone never opens the window.
            setup = await mfa_actions.setup(db, actor, password, request, settings)
            counter = int(utcnow().replace(tzinfo=UTC).timestamp()) // 30
            proof = SimpleNamespace(
                password=password,
                code=totp(setup["secret"], counter),
                kind="AUTHENTICATOR",
            )
            codes, tokens = await mfa_actions.enable(
                db, actor, proof, request, settings
            )
            verified = await active_identity(db, decode_access(tokens[0], settings))
            assert verified is not None
            status_data = (await status(request, verified, db))["data"]
            assert status_data["mfaEnabled"] is True
            assert status_data["hasPassword"] is True
            with pytest.raises(ApiError) as no_code:
                await unlock(
                    SecretVerification(password=password), request, verified, db
                )
            assert no_code.value.status_code == 401
            with pytest.raises(ApiError) as bad_code:
                await unlock(
                    SecretVerification(
                        password=password, code="000000x", kind="AUTHENTICATOR"
                    ),
                    request,
                    verified,
                    db,
                )
            assert bad_code.value.status_code == 401
            # A recovery code opens the window once and is consumed.
            await unlock(
                SecretVerification(
                    password=password, code=codes[0], kind="RECOVERY"
                ),
                request,
                verified,
                db,
            )
            await db.commit()
            remaining = (
                await db.execute(
                    text(
                        "SELECT jsonb_array_length(coalesce(recovery_hashes,'[]'::jsonb))"
                        " FROM account_mfa WHERE user_id=:id"
                    ),
                    {"id": owner_id},
                )
            ).scalar_one()
            assert remaining == 9

            # Microsoft-only deployments verify through a recent Microsoft sign-in instead of a
            # Flowie password, and an older sign-in is rejected until the person signs in again.
            ms_settings = replace(
                settings,
                azure_ad_tenant_id="tenant",
                azure_ad_client_id="client",
                azure_ad_client_secret="secret",
                azure_ad_redirect_uri="https://example.test/callback",
            )
            request.app.state.settings = ms_settings
            sso_id = cuid()
            await db.execute(
                text(
                    "INSERT INTO users(id,email,name,password_hash,status,created_at,updated_at)"
                    " VALUES (:id,:email,'SSO owner',NULL,'ACTIVE',:now,:now)"
                ),
                {"id": sso_id, "email": sso_id + "@example.test", "now": utcnow()},
            )
            await db.commit()
            sso_user = dict(
                (
                    await db.execute(
                        text("SELECT * FROM users WHERE id=:id"), {"id": sso_id}
                    )
                )
                .mappings()
                .one()
            )
            fresh_access, _ = await create_session(
                db,
                sso_user,
                request,
                ms_settings,
                method="MICROSOFT",
                authenticated_at=utcnow(),
            )
            fresh_actor = await active_identity(
                db, decode_access(fresh_access, ms_settings)
            )
            assert fresh_actor is not None
            await db.commit()
            sso_status = (await status(request, fresh_actor, db))["data"]
            assert sso_status["hasPassword"] is False
            opened = await unlock(
                SecretVerification(), request, fresh_actor, db
            )
            assert opened["data"]["unlocked"] is True
            await db.commit()

            stale_access, _ = await create_session(
                db,
                sso_user,
                request,
                ms_settings,
                method="MICROSOFT",
                authenticated_at=utcnow() - timedelta(minutes=10),
            )
            stale_actor = await active_identity(
                db, decode_access(stale_access, ms_settings)
            )
            assert stale_actor is not None
            with pytest.raises(ApiError) as stale:
                await unlock(SecretVerification(), request, stale_actor, db)
            assert stale.value.status_code == 403
    finally:
        await engine.dispose()
