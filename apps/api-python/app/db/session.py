from __future__ import annotations

from collections.abc import AsyncIterator

from fastapi import Request
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)

from ..core.config import Settings


def create_session_factory(settings: Settings) -> tuple[async_sessionmaker[AsyncSession], AsyncEngine]:
    # No JIT: the permission filters inflate the estimated cost, and compiling them took 2.6 s of a
    # 2.9 s notification list (DTD-2300).
    # VI: Tắt JIT: điều kiện kiểm quyền làm chi phí ước tính rất cao, và biên dịch chúng chiếm 2,6 giây
    # VI: trong 2,9 giây của danh sách thông báo (DTD-2300).
    engine = create_async_engine(
        settings.database_url, pool_pre_ping=True, connect_args={'server_settings': {'jit': 'off'}}
    )
    return async_sessionmaker(engine, expire_on_commit=False), engine


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    factory: async_sessionmaker[AsyncSession] = request.app.state.session_factory
    async with factory() as session:
        yield session
