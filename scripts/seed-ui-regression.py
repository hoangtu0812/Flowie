"""Seed synthetic UI regression data only in a loopback test database."""
import asyncio
import json
import os
import sys
from pathlib import Path
from urllib.parse import urlsplit

from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'apps/api-python'))
from app.core.clock import utcnow
from app.core.config import _async_database_url
from app.core.identifiers import cuid
from app.modules.identity.auth import create_workspace_bootstrap, password_hasher
from app.modules.work_items.contracts import CreateDocumentInput, CreateIssueInput
from app.modules.work_items.documents import create_document
from app.modules.work_items.issues import create_issue


async def main():
    url = os.environ['FLOWIE_E2E_DATABASE_URL']
    parsed = urlsplit(url)
    if parsed.hostname not in {'localhost', '127.0.0.1', '::1'} or parsed.username != 'flowie_test' or not parsed.path.startswith('/flowie_'):
        raise SystemExit('UI fixtures require a loopback flowie_test database named flowie_*.')
    engine = create_async_engine(_async_database_url(url))
    factory = async_sessionmaker(engine, expire_on_commit=False)
    password = 'Synthetic-E2E-Only-2026!'
    try:
        async with factory() as db:
            user = {'id': cuid(), 'name': 'Regression Owner', 'email': f'{cuid()}@example.test', 'avatarUrl': None}
            now = utcnow()
            await db.execute(text("INSERT INTO users(id,name,email,password_hash,status,email_verified_at,created_at,updated_at) VALUES (:id,:name,:email,:password,'ACTIVE',:now,:now,:now)"), {**user, 'password': password_hasher.hash(password), 'now': now})
            seed = await create_workspace_bootstrap(db, user_id=user['id'], organization_name='Regression', workspace_name='UI Regression ' + cuid(), now=now)
            folder, project = cuid(), cuid()
            await db.execute(text("INSERT INTO document_folders(id,workspace_id,team_id,name,created_at,updated_at) VALUES (:id,:workspace,:team,'Regression notes',:now,:now)"), {'id': folder, 'workspace': seed['workspace_id'], 'team': seed['team_id'], 'now': now})
            await db.execute(text("INSERT INTO projects(id,workspace_id,team_id,name,identifier,created_at,updated_at) VALUES (:id,:workspace,:team,'Regression project','REG',:now,:now)"), {'id': project, 'workspace': seed['workspace_id'], 'team': seed['team_id'], 'now': now})
            status = (await db.execute(text("SELECT id FROM issue_statuses WHERE workspace_id=:workspace AND category='UNSTARTED' LIMIT 1"), {'workspace': seed['workspace_id']})).scalar_one()
            issues = []
            for title, assigned in [('Assigned regression task', True), ('Unassigned regression bug', False)]:
                issue = (await create_issue(CreateIssueInput(workspaceId=seed['workspace_id'], teamId=seed['team_id'], projectId=project, title=title, statusId=status, assigneeId=user['id'] if assigned else None), user, db))['data']
                issues.append(issue)
            document = (await create_document(CreateDocumentInput(workspaceId=seed['workspace_id'], teamId=seed['team_id'], folderId=folder, title='Regression Markdown notes', content='# Regression\n\n```python\nprint("safe")\n```\n\n| Status | Count |\n| --- | --- |\n| Open | 2 |\n\n1. Reproduce\n2. Verify\n\n- [x] Fixture ready\n\n<script>alert(1)</script>\n[Unsafe](javascript:alert(1))'), user, db))['data']
            await db.execute(text("INSERT INTO notifications(id,workspace_id,user_id,type,entity_type,entity_id,data,created_at) VALUES (:id,:workspace,:user,'issue.assignment','issue',:issue,CAST(:data AS jsonb),:now)"), {
                'id': cuid(), 'workspace': seed['workspace_id'], 'user': user['id'], 'issue': issues[0]['id'], 'now': now,
                'data': json.dumps({'title': issues[0]['title'], 'entityPath': '/issue/' + issues[0]['identifier'], 'actor': {'id': user['id'], 'name': user['name']}}),
            })
            # Separate accounts: a platform role changes where sign-in lands, which the workspace specs must not see.
            # VI: Tài khoản riêng: vai trò hệ thống đổi trang sau đăng nhập, các spec workspace không được bị ảnh hưởng.
            platform_users = {}
            for key, name, role in [('superAdminEmail', 'Regression Super Admin', 'SUPER_ADMIN'), ('adminViewerEmail', 'Regression Admin Viewer', 'VIEWER'), ('plainUserEmail', 'Regression Plain User', None)]:
                platform_users[key] = f'{cuid()}@example.test'
                await db.execute(text("""INSERT INTO users(id,name,email,password_hash,status,email_verified_at,is_platform_admin,platform_role,created_at,updated_at)
                    VALUES (:id,:name,:email,:password,'ACTIVE',:now,:admin,CAST(:role AS "PlatformRole"),:now,:now)"""), {'id': cuid(), 'name': name, 'email': platform_users[key], 'password': password_hasher.hash(password), 'admin': role is not None, 'role': role, 'now': now})
            # A workspace member in no team: the Service Desk requester, who must not see team work.
            # VI: Thành viên workspace không thuộc team nào: người yêu cầu Service Desk, không được thấy việc của team.
            # The second one is the outsider of a chat between the other two people (DTD-2334).
            # VI: Người thứ hai là người ngoài của cuộc trò chuyện giữa hai người còn lại (DTD-2334).
            for key, name in [('deskRequesterEmail', 'Regression Requester'), ('chatMemberEmail', 'Regression Colleague Lan')]:
                member = {'id': cuid(), 'name': name, 'email': f'{cuid()}@example.test'}
                await db.execute(text("""INSERT INTO users(id,name,email,password_hash,status,email_verified_at,created_at,updated_at)
                    VALUES (:id,:name,:email,:password,'ACTIVE',:now,:now,:now)"""), {**member, 'password': password_hasher.hash(password), 'now': now})
                await db.execute(text("""INSERT INTO workspace_members(id,workspace_id,user_id,status,role,created_at,updated_at)
                    VALUES (:id,:workspace,:user,'ACTIVE','MEMBER',:now,:now)"""), {'id': cuid(), 'workspace': seed['workspace_id'], 'user': member['id'], 'now': now})
                platform_users[key] = member['email']
            # The last of them, Lan, has a workspace of her own, to read a chat of this one from there (DTD-2434).
            # VI: Người sau cùng, Lan, có workspace riêng, để đọc từ đó một cuộc trò chuyện của workspace này (DTD-2434).
            other = await create_workspace_bootstrap(db, user_id=member['id'], organization_name='Regression Lan', workspace_name='UI Regression Lan ' + cuid(), now=now)
            platform_users['chatMemberSlug'] = other['slug']
            # Company accounts outside the workspace, and a request portal they reach only by its link.
            # VI: Tài khoản công ty ngoài workspace, và một cổng nhận yêu cầu họ chỉ vào được bằng link.
            for key, name in [('intakeSenderEmail', 'Regression Sender'), ('intakeColleagueEmail', 'Regression Colleague')]:
                person = {'id': cuid(), 'name': name, 'email': f'{cuid()}@example.test'}
                platform_users[key] = person['email']
                await db.execute(text("""INSERT INTO users(id,name,email,password_hash,status,email_verified_at,created_at,updated_at)
                    VALUES (:id,:name,:email,:password,'ACTIVE',:now,:now,:now)"""), {**person, 'password': password_hasher.hash(password), 'now': now})
                await db.execute(text("""INSERT INTO user_identities(id,user_id,provider,provider_account_id,tenant_id,created_at,updated_at)
                    VALUES (:id,:user,'MICROSOFT',:account,'regression',:now,:now)"""), {'id': cuid(), 'user': person['id'], 'account': 'regression:' + person['id'], 'now': now})
            platform_users |= {'intakePortalId': cuid(), 'intakeToken': cuid()}
            await db.execute(text("""INSERT INTO intake_portals(id,workspace_id,team_id,name,intro,share_token,status,created_by,created_at,updated_at)
                VALUES (:id,:workspace,:team,'Regression portal','Send us what slows you down.',:token,'open',:user,:now,:now)"""),
                {'id': platform_users['intakePortalId'], 'token': platform_users['intakeToken'], 'workspace': seed['workspace_id'], 'team': seed['team_id'], 'user': user['id'], 'now': now})
            await db.execute(text('INSERT INTO intake_portal_projects(portal_id,project_id) VALUES (:portal,:project)'), {'portal': platform_users['intakePortalId'], 'project': project})
            await db.commit()
            output = {**seed, **platform_users, 'legacy_slug': seed['slug'], 'slug': seed['slug'], 'userId': user['id'], 'email': user['email'], 'password': password,
                'projectId': project, 'documentId': document['id'], 'documentTitle': document['title'],
                'issues': [{'id': item['id'], 'identifier': item['identifier'], 'title': item['title']} for item in issues]}
            target = ROOT / 'apps/web/.e2e-fixture.json'
            target.write_text(json.dumps(output), encoding='utf-8')
            print(json.dumps({'workspace': seed['workspace_id'], 'fixture': str(target), 'issues': len(issues)}))
    finally:
        await engine.dispose()


asyncio.run(main())
