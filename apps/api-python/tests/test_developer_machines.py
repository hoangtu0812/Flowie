import asyncio
import os
from dataclasses import replace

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

            app = create_app(replace(Settings.from_environment(), auth_jwt_secret='machine-test-secret-at-least-32-characters'))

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
