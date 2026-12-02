import asyncio
import os
from dataclasses import replace
from uuid import uuid4

import httpx
import pytest

from app.core.errors import ApiError
from app.modules.developer_machines.service import normalize_code


def test_normalize_code_accepts_loose_input_and_rejects_ambiguous_characters():
    assert normalize_code(' abcd efgh ') == 'ABCD-EFGH'
    assert normalize_code('wxyz-2345') == 'WXYZ-2345'
    for bad in ['ABCD-EFG', 'ABCD-EFGO', 'ABCD-EFG1', '']:
        with pytest.raises(ApiError):
            normalize_code(bad)


@pytest.mark.skipif(not os.getenv('MCP_TEST_DATABASE_URL'), reason='Test database not configured')
def test_pairing_one_active_machine_and_revocation():
    from sqlalchemy import text

    from app.core.config import Settings
    from app.db.session import get_session
    from app.main import create_app
    from app.modules.developer_machines import service
    from tests.seeded_workspace import seeded_workspace

    async def run():
        async with seeded_workspace() as (factory, workspace, member):
            async with factory() as db:
                seed, owner = await workspace(db)
                stranger = await member(db, seed['workspace_id'], name='Stranger')
                await db.commit()

            app = create_app(replace(Settings.from_environment(), auth_jwt_secret='machine-test-secret-at-least-32-characters-' + uuid4().hex))

            async def session_dependency():
                async with factory() as db:
                    yield db

            app.dependency_overrides[get_session] = session_dependency
            secret = app.state.settings.auth_jwt_secret
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url='http://testserver') as client:

                async def pair(name):
                    started = (await client.post('/api/v1/developer-machines/pairings', json={'name': name, 'os': 'macOS'})).json()['data']
                    exchange = {'deviceCode': started['deviceCode']}
                    pending = (await client.post('/api/v1/developer-machines/pairings/token', json=exchange)).json()['data']
                    async with factory() as db:
                        seen = await service.lookup_pairing(db, secret, owner, started['userCode'].lower())
                        await service.approve_pairing(db, secret, owner, started['userCode'])
                        with pytest.raises(ApiError) as again:
                            await service.approve_pairing(db, secret, owner, started['userCode'])
                    done = (await client.post('/api/v1/developer-machines/pairings/token', json=exchange)).json()['data']
                    reused = await client.post('/api/v1/developer-machines/pairings/token', json=exchange)
                    assert started['verificationUrl'].endswith('/pair-machine?code=' + started['userCode'])
                    assert pending == {'status': 'pending'} and seen['machineName'] == name
                    assert again.value.status_code == 404 and reused.status_code == 410
                    return done

                first, second = await pair('MacBook'), await pair('Windows desktop')
                token = first['token']
                assert token.startswith('flowie_machine_')
                # The first paired machine becomes active; later ones wait until chosen.
                assert first['machine']['active'] and not second['machine']['active']

                self_ok = await client.get('/api/v1/developer-machines/self', headers={'Authorization': f'Bearer {token}'})
                assert self_ok.status_code == 200 and self_ok.json()['data']['id'] == first['machine']['id']

                async with factory() as db:
                    await service.activate(db, owner, second['machine']['id'])
                    listed = await service.list_machines(db, owner)
                    assert [(m['name'], m['active'], m['online']) for m in listed] == [
                        ('MacBook', False, False), ('Windows desktop', True, False)
                    ]
                    for action in (
                        service.activate(db, stranger, first['machine']['id']),
                        service.revoke(db, stranger, first['machine']['id']),
                        service.rename(db, stranger, first['machine']['id'], service.MachineRename(name='Mine')),
                    ):
                        with pytest.raises(ApiError) as denied:
                            await action
                        assert denied.value.status_code == 404
                    assert await service.list_machines(db, stranger) == []
                    renamed = await service.rename(db, owner, first['machine']['id'], service.MachineRename(name=' Work Mac '))
                    assert renamed['name'] == 'Work Mac'
                    await service.revoke(db, owner, second['machine']['id'])
                    assert [m['name'] for m in await service.list_machines(db, owner)] == ['Work Mac']
                    with pytest.raises(ApiError):
                        await service.activate(db, owner, second['machine']['id'])
                    await service.revoke(db, owner, first['machine']['id'])
                    audit = (
                        await db.execute(
                            text("SELECT action FROM audit_logs WHERE actor_id=:user AND entity_type='developer-machine'"),
                            {'user': owner['id']},
                        )
                    ).scalars().all()
                    assert sorted(set(audit)) == ['developer_machine.activated', 'developer_machine.paired', 'developer_machine.revoked']

                revoked = await client.get('/api/v1/developer-machines/self', headers={'Authorization': f'Bearer {token}'})
                missing = await client.get('/api/v1/developer-machines/self')
                assert (revoked.status_code, missing.status_code) == (401, 401)

                # An expired pairing is gone even after approval.
                started = (await client.post('/api/v1/developer-machines/pairings', json={'name': 'Late'})).json()['data']
                async with factory() as db:
                    await service.approve_pairing(db, secret, owner, started['userCode'])
                    await db.execute(
                        text("UPDATE developer_machine_pairings SET expires_at=expires_at-interval '11 minutes' WHERE user_code=:code"),
                        {'code': started['userCode']},
                    )
                    await db.commit()
                late = await client.post('/api/v1/developer-machines/pairings/token', json={'deviceCode': started['deviceCode']})
                assert late.status_code == 410

                async with factory() as db:
                    await db.execute(text('DELETE FROM audit_logs WHERE actor_id=:user'), {'user': owner['id']})
                    await db.commit()

    asyncio.run(run())


SOCKET_SECRET = 'socket-secret-at-least-32-characters-' + uuid4().hex

REMOTE_CASES = [
    ('https://github.com/hoangtu0812/Flowie.git', 'github.com/hoangtu0812/Flowie'),
    ('git@github.com:hoangtu0812/Flowie.git', 'github.com/hoangtu0812/Flowie'),
    ('https://user:secret@GitHub.com/hoangtu0812/Flowie', 'github.com/hoangtu0812/Flowie'),
    ('ssh://git@github.com:22/hoangtu0812/Flowie.git', 'github.com/hoangtu0812/Flowie'),
    ('https://bsr-its@dev.azure.com/bsr-its/Platform/_git/api', 'dev.azure.com/bsr-its/Platform/_git/api'),
    ('git@ssh.dev.azure.com:v3/bsr-its/Platform/api', 'dev.azure.com/bsr-its/Platform/_git/api'),
    ('/Users/me/code/flowie', None),
    ('C:\\code\\flowie', None),
    ('https://github.com/../etc', None),
]


@pytest.mark.parametrize(('remote', 'expected'), REMOTE_CASES)
def test_canonical_repo_url_matches_https_and_ssh_and_drops_credentials(remote, expected):
    from app.modules.developer_machines.service import canonical_repo_url

    assert canonical_repo_url(remote) == expected


def test_heartbeat_rejects_unknown_fields_and_keeps_only_remote_urls():
    from pydantic import ValidationError

    from app.modules.developer_machines.service import Heartbeat

    beat = Heartbeat.model_validate({'type': 'heartbeat', 'repos': ['git@github.com:a/b.git', '/tmp/x', 'https://github.com/a/b']})
    assert beat.repo_urls() == ['github.com/a/b']
    for bad in ({'type': 'job'}, {'type': 'heartbeat', 'path': '/Users/me'}, {'type': 'heartbeat', 'repos': ['x'] * 51}):
        with pytest.raises(ValidationError):
            Heartbeat.model_validate(bad)


@pytest.mark.skipif(not os.getenv('MCP_TEST_DATABASE_URL'), reason='Test database not configured')
def test_machine_socket_records_heartbeats_and_closes_when_revoked():
    import json
    from types import SimpleNamespace

    from app.modules.developer_machines import service
    from app.modules.developer_machines.connection import MAX_PER_MINUTE, serve_machine
    from tests.seeded_workspace import seeded_workspace

    class Socket:
        def __init__(self, factory, token, messages):
            self.headers = {'authorization': f'Bearer {token}'} if token else {}
            self.app = SimpleNamespace(state=SimpleNamespace(session_factory=factory))
            self.inbox = asyncio.Queue()
            for message in messages:
                self.inbox.put_nowait(message)
            self.sent, self.code, self.accepted = [], None, False

        async def accept(self):
            self.accepted = True

        async def close(self, *, code):
            self.code = code

        async def receive_text(self):
            return await self.inbox.get()

        async def send_text(self, text):
            self.sent.append(json.loads(text))

    async def run():
        async with seeded_workspace() as (factory, workspace, _member):
            async with factory() as db:
                _seed, owner = await workspace(db)
                await db.commit()
                started = await service.start_pairing(db, SOCKET_SECRET, 'ip', 'http://web', service.PairingStart(name='Mac'))
                await service.approve_pairing(db, SOCKET_SECRET, owner, started['userCode'])
                paired = await service.exchange_pairing(db, started['deviceCode'])
            token = paired['token']
            beat = json.dumps({
                'type': 'heartbeat', 'os': 'macOS 26', 'agentVersion': '0.1.0', 'claudeVersion': '2.1.0 (Claude Code)',
                'claudeLoggedIn': True, 'repos': ['git@github.com:hoangtu0812/Flowie.git'],
            })

            anonymous = Socket(factory, None, [])
            await serve_machine(anonymous)
            assert (anonymous.accepted, anonymous.code) == (False, 4401)

            live = Socket(factory, token, [beat])
            task = asyncio.create_task(serve_machine(live, idle_timeout=0.3))
            await asyncio.wait_for(task, 2)
            assert live.sent == [{'type': 'ack', 'machineId': paired['machine']['id'], 'active': True, 'job': None, 'release': []}]
            assert live.code == 1001
            async with factory() as db:
                [machine] = await service.list_machines(db, owner)
            assert machine['online'] and machine['claudeLoggedIn'] and machine['os'] == 'macOS 26'
            assert machine['repos'] == [{'url': 'github.com/hoangtu0812/Flowie'}]

            bad = Socket(factory, token, ['{"type":"heartbeat","path":"/Users/me"}'])
            await asyncio.wait_for(serve_machine(bad), 2)
            assert bad.code == 1008

            flood = Socket(factory, token, [beat] * (MAX_PER_MINUTE + 1))
            await asyncio.wait_for(serve_machine(flood), 5)
            assert (len(flood.sent), flood.code) == (MAX_PER_MINUTE, 1008)

            revoked = Socket(factory, token, [])
            task = asyncio.create_task(serve_machine(revoked, idle_timeout=5))
            await asyncio.sleep(0.05)
            async with factory() as db:
                await service.revoke(db, owner, paired['machine']['id'])
            revoked.inbox.put_nowait(beat)
            await asyncio.wait_for(task, 2)
            assert (revoked.sent, revoked.code) == ([], 4401)

            async with factory() as db:
                from sqlalchemy import text

                await db.execute(text('DELETE FROM audit_logs WHERE actor_id=:user'), {'user': owner['id']})
                await db.commit()

    asyncio.run(run())
