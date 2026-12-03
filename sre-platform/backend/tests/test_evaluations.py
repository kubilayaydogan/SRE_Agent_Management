"""Agent Evaluation uçları: çalıştırma, liste, ayrıntı, yetki."""
from __future__ import annotations

from test_api import api_settings, lg_ready, login, mkuser, with_client  # noqa: E402,F401


def test_evaluation_run_list_detail_and_permissions(api_settings, tmp_path):
    async def fn(c, app):
        h = await login(c)
        viewer = await mkuser(c, h, "eval-viewer", "viewer")
        empty = (await c.get("/api/evaluations", headers=h)).json()
        denied = await c.post("/api/evaluations/run", headers=viewer)
        ran = await c.post("/api/evaluations/run", headers=h)
        lst = (await c.get("/api/evaluations", headers=h)).json()
        det = await c.get(f"/api/evaluations/{ran.json()['id']}", headers=h)
        bad = await c.get("/api/evaluations/eval-..%2Fx", headers=h)
        missing = await c.get("/api/evaluations/eval-yok", headers=h)
        return locals()
    r = with_client(api_settings, tmp_path, fn)
    assert r["empty"]["available"] is True and r["empty"]["runs"] == [] and r["empty"]["latest"] is None
    assert r["denied"].status_code == 403
    assert r["ran"].status_code == 200, r["ran"].text
    res = r["ran"].json()
    assert res["total"] >= 30 and res["passed"] == res["total"], [x for x in res["rows"] if not x["passed"]]
    row = next(x for x in res["rows"] if x["case"] == "row_lock")
    assert row["primary"] == "row_lock" and row["expected"]["primary"] == "row_lock" and row["passed"]
    assert row["expected"]["sources"] == ["reservation-service"] and row["score"] >= 50 and row["duration_ms"] >= 0
    normal = next(x for x in res["rows"] if x["case"] == "normal")
    assert normal["expected"]["has_primary"] and normal["expected"]["primary"] is None and normal["primary"] is None
    assert [x["id"] for x in r["lst"]["runs"]] == [res["id"]] and r["lst"]["latest"]["id"] == res["id"]
    assert r["lst"]["runs"][0]["failed_cases"] == [] and r["lst"]["runs"][0]["started_by"] == "admin"
    assert r["det"].status_code == 200 and r["det"].json()["rows"] == res["rows"]
    assert r["bad"].status_code == 404 and r["missing"].status_code == 404
