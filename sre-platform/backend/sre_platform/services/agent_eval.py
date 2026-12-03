"""Agent değerlendirmesi (evaluation): doğru cevabı bilinen sentetik senaryolarda analiz graph'ını çalıştırır.

Senaryolar (`sre-agent/eval/scenarios.py`) agent'a yalnız telemetry biçiminde girdi verir; beklenen sonuçlar
(`labels.yaml`) agent'a hiçbir aşamada verilmez, yalnız sonuç karşılaştırmasında okunur. Çalıştırma çevrimdışıdır:
Dynatrace MCP ve LLM çağrılmaz (sahte gateway, `use_llm=False`), platform ayarları yerine agent'ın varsayılan
yapılandırması kullanılır ve platform veritabanına investigation yazılmaz. Sonuçlar veri dizininde JSON olarak saklanır.
"""
from __future__ import annotations

import json
import os
import sys
import tempfile
import threading
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

KEEP = 30                                   # saklanan son çalıştırma sayısı
_LOCK = threading.Lock()


class EvalUnavailable(RuntimeError):
    """Senaryo dosyaları bu kurulumda yok."""


class EvalBusy(RuntimeError):
    """Başka bir değerlendirme sürüyor."""


# Senaryo ve etiket dosyalarının dizinlerini (eval, synth) döner.
def _dirs() -> tuple[Path, Path]:
    env = os.environ.get("AGENT_EVAL_DIR")
    if env:
        return Path(env), Path(env)
    root = Path(__file__).resolve().parents[4] / "sre-agent"
    return root / "eval", root / "tests"


# Senaryo dosyaları var mı?
def available() -> bool:
    ev, syn = _dirs()
    return (ev / "scenarios.py").is_file() and (ev / "labels.yaml").is_file() and (syn / "synth.py").is_file()


# Sonuç dosyalarının dizinini döner (yoksa oluşturur).
def _store(data_dir: Path) -> Path:
    p = Path(data_dir) / "eval-results"
    p.mkdir(parents=True, exist_ok=True)
    return p


# Etiketi ekranda gösterilecek "beklenen" özetine çevirir.
def _expected(label: dict) -> dict[str, Any]:
    return {"has_primary": "primary" in label, "primary": label.get("primary"),
            "primary_any": label.get("primary_any"),
            "sources": label.get("sources") or label.get("sources_any") or [],
            "affected": label.get("affected") or [], "mechanisms": label.get("mechanisms") or [],
            "not_mechanisms": label.get("not_mechanisms") or [], "impacted": label.get("impacted") or [],
            "not_impacted": label.get("not_impacted") or [], "min_score": label.get("min_score"),
            "max_score": label.get("max_score")}


# Tüm sentetik senaryoları çalıştırır ve sonucu saklar (senkron; thread içinde çağrılır).
def run_synthetic(data_dir: Path, started_by: str | None = None) -> dict[str, Any]:
    if not available():
        raise EvalUnavailable("senaryo dosyaları bu kurulumda yok")
    if not _LOCK.acquire(blocking=False):
        raise EvalBusy("başka bir değerlendirme sürüyor")
    try:
        import yaml
        ev, syn = _dirs()
        for d in (str(syn), str(ev)):
            if d not in sys.path:
                sys.path.insert(0, d)
        from airlab_agent.config import Settings
        from airlab_agent.graph import run_analysis
        from airlab_agent.tracing import without_tracing
        from run_eval import _brief, check
        from scenarios import SCENARIOS
        from synth import FakeGateway, build, cfg, windows

        labels = yaml.safe_load((ev / "labels.yaml").read_text(encoding="utf-8"))
        started = datetime.now(timezone.utc)
        t0 = time.monotonic()
        rows = []
        with tempfile.TemporaryDirectory(prefix="airlab-eval-") as tmp:
            s = Settings(data_dir=Path(tmp), cfg=cfg())
            for name in SCENARIOS:
                t = time.monotonic()
                label = labels.get(name) or {}
                try:
                    ws = windows()
                    base, win, kw = SCENARIOS[name]()
                    gw = FakeGateway(build(base, win, ws, **kw))
                    st = without_tracing(run_analysis, s, lambda gw=gw: gw, ws[1].start, ws[1].end, use_llm=False,
                                         fixture=True, run_id=f"eval-{name}")
                    r = json.loads(Path(st["report_paths"][0]).read_text(encoding="utf-8"))
                    row = {"fails": check(label, r), **_brief(r), "band": r["risk"]["overall"].get("band"),
                           "mechanisms": [m["id"] for m in r["mechanisms"]], "status": r.get("status")}
                except Exception as e:  # noqa: BLE001 — tek senaryonun hatası çalıştırmayı durdurmaz
                    row = {"fails": [f"çalıştırma hatası: {type(e).__name__}: {str(e)[:200]}"], "score": None,
                           "primary": None, "confidence": None, "sources": [], "affected": [], "impacted": [],
                           "coverage": None, "band": None, "mechanisms": [], "status": "error"}
                rows.append({"case": name, "expected": _expected(label), "passed": not row["fails"],
                             "duration_ms": int((time.monotonic() - t) * 1000), **row})
        res = {"id": f"eval-{started:%Y%m%d-%H%M%S}-{uuid.uuid4().hex[:4]}", "kind": "synthetic",
               "started_at": started.isoformat(), "duration_ms": int((time.monotonic() - t0) * 1000),
               "started_by": started_by, "total": len(rows), "passed": sum(1 for x in rows if x["passed"]),
               "llm": False, "rows": rows}
        store = _store(data_dir)
        (store / f"{res['id']}.json").write_text(json.dumps(res, ensure_ascii=False), encoding="utf-8")
        for old in sorted(store.glob("eval-*.json"), reverse=True)[KEEP:]:
            old.unlink(missing_ok=True)
        return res
    finally:
        _LOCK.release()


# Saklanan çalıştırmaların özetini (yeniden eskiye) döner.
def list_runs(data_dir: Path) -> list[dict[str, Any]]:
    out = []
    for p in sorted(_store(data_dir).glob("eval-*.json"), reverse=True):
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001 — bozuk dosya listeyi bozmaz
            continue
        out.append({k: d.get(k) for k in ("id", "kind", "started_at", "duration_ms", "started_by", "total", "passed")}
                   | {"failed_cases": [r["case"] for r in d.get("rows", []) if not r.get("passed")]})
    return out


# Tek çalıştırmanın tamamını döner; yoksa None.
def get_run(data_dir: Path, run_id: str) -> dict[str, Any] | None:
    if not run_id.startswith("eval-") or any(c in run_id for c in "/\\."):
        return None
    p = _store(data_dir) / f"{run_id}.json"
    if not p.is_file():
        return None
    return json.loads(p.read_text(encoding="utf-8"))
