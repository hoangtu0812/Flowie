# Made-up people for the trial of the phone on a real Flowie (DTD-2336). Runs in the API's container. VI: Người bịa để thử điện thoại với Flowie thật (DTD-2336). Chạy trong container của API.
import asyncio, json, os
from sqlalchemy import text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from app.core.identifiers import cuid
from app.core.clock import utcnow
from app.modules.identity.auth import create_workspace_bootstrap, password_hasher

PASSWORD = "Thu-nghiem-2026"

async def main():
    engine = create_async_engine(os.environ["DATABASE_URL"].replace("postgresql://", "postgresql+asyncpg://").split("?")[0])
    async with async_sessionmaker(engine, expire_on_commit=False)() as db:
        now, hashed, out = utcnow(), password_hasher.hash(PASSWORD), {"password": PASSWORD}
        async def person(key, name):
            one = {"id": cuid(), "name": name, "email": f"{key}@example.test", "password": hashed, "now": now}
            await db.execute(text("INSERT INTO users(id,name,email,password_hash,status,email_verified_at,created_at,updated_at) VALUES (:id,:name,:email,:password,'ACTIVE',:now,:now,:now)"), one)
            out[key] = {"id": one["id"], "email": one["email"]}
            return one["id"]
        async def joins(workspace, user):
            await db.execute(text("INSERT INTO workspace_members(id,workspace_id,user_id,status,role,created_at,updated_at) VALUES (:id,:workspace,:user,'ACTIVE','MEMBER',:now,:now)"), {"id": cuid(), "workspace": workspace, "user": user, "now": now})
        an = await person("an", "Lê An")
        seed = await create_workspace_bootstrap(db, user_id=an, organization_name="Thu", workspace_name="Thu nghiem", now=now)
        for key, name in [("binh", "Trần Bình"), ("chi", "Phạm Chi")]:
            await joins(seed["workspace_id"], await person(key, name))
        await db.execute(text("INSERT INTO projects(id,workspace_id,team_id,name,identifier,created_at,updated_at) VALUES (:id,:workspace,:team,'Ung dung noi bo','UDN',:now,:now)"), {"id": cuid(), "workspace": seed["workspace_id"], "team": seed["team_id"], "now": now})
        giang = await person("giang", "Vũ Giang")
        big = await create_workspace_bootstrap(db, user_id=giang, organization_name="Nhieu", workspace_name="Nhieu du lieu", now=now)
        await db.commit()
        print(json.dumps({**out, "workspace": seed["workspace_id"], "big": big["workspace_id"]}))
    await engine.dispose()
asyncio.run(main())
