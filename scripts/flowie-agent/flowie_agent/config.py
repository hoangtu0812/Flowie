"""Where the agent keeps its settings and its machine token.

Settings (API address, machine name, mapped repositories) are a JSON file in the user's
configuration folder. The machine token is a credential, so it goes to the operating system's
credential store through `keyring` (macOS Keychain, Windows Credential Manager) and never to disk.
VI: Nơi agent lưu cấu hình và machine token.
VI: Cấu hình (địa chỉ API, tên máy, các repo đã map) là file JSON trong thư mục cấu hình của user.
VI: Machine token là thông tin xác thực nên được lưu vào kho credential của hệ điều hành qua `keyring`
VI: (macOS Keychain, Windows Credential Manager), không bao giờ ghi ra đĩa.
"""

from __future__ import annotations

import json
import os
import sys
from pathlib import Path

KEYRING_SERVICE = "flowie-agent"


def config_dir() -> Path:
    if override := os.environ.get("FLOWIE_AGENT_HOME"):
        return Path(override)
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / "flowie-agent"
    if os.name == "nt":
        return Path(os.environ.get("APPDATA", Path.home())) / "flowie-agent"
    return Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "flowie-agent"


def config_path() -> Path:
    return config_dir() / "config.json"


def load() -> dict:
    try:
        return json.loads(config_path().read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}


def save(config: dict) -> None:
    path = config_path()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(config, indent=2), encoding="utf-8")


def get_token(api: str) -> str | None:
    import keyring

    return keyring.get_password(KEYRING_SERVICE, api)


def set_token(api: str, token: str) -> None:
    import keyring

    keyring.set_password(KEYRING_SERVICE, api, token)


def delete_token(api: str) -> None:
    import keyring
    from keyring.errors import PasswordDeleteError

    try:
        keyring.delete_password(KEYRING_SERVICE, api)
    except PasswordDeleteError:
        pass
