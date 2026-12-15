from fastapi.testclient import TestClient
from starlette.applications import Starlette

from app.core.desktop_releases import DesktopReleases
from app.main import create_app


def test_release_files_are_sent_whole_and_nothing_else_is(tmp_path):
    releases = tmp_path / "releases"
    releases.mkdir()
    (releases / "latest.yml").write_text("version: 1.0.0")
    (tmp_path / "secret").write_text("secret")
    app = Starlette()
    app.mount("/api/v1/desktop", DesktopReleases(directory=releases))
    client = TestClient(app)

    whole = client.get("/api/v1/desktop/latest.yml", headers={"range": "bytes=0-1,2-3"})
    assert (whole.status_code, whole.text) == (200, "version: 1.0.0")
    assert client.get("/api/v1/desktop/").status_code == 404
    assert client.get("/api/v1/desktop/%2e%2e/secret").status_code == 404
    assert client.post("/api/v1/desktop/latest.yml").status_code == 405


def test_the_api_serves_the_release_folder():
    mounted = {route.name: route for route in create_app().routes}["desktop"]
    assert (mounted.path, str(mounted.app.directory)) == ("/api/v1/desktop", "/srv/desktop-releases")
