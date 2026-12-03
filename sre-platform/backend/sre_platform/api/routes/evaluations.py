"""Agent Evaluation: doğru cevabı bilinen senaryolarda agent'ın isabeti (çevrimdışı; MCP ve LLM çağrılmaz)."""
from __future__ import annotations

import asyncio

from fastapi import APIRouter, Depends, HTTPException, Request

from ...db.models import User
from ...security import audit
from ...security.permissions import P
from ...services import agent_eval
from ..deps import require_perm as perm

router = APIRouter(tags=["evaluations"])


# Değerlendirme çalıştırmalarının listesini ve en son çalıştırmanın ayrıntısını döner.
@router.get("/evaluations")
async def evaluations(request: Request, _: User = Depends(perm(P.OBSERVABILITY_READ))) -> dict:
    d = request.app.state.rt.agent.data_dir
    runs = await asyncio.to_thread(agent_eval.list_runs, d)
    latest = await asyncio.to_thread(agent_eval.get_run, d, runs[0]["id"]) if runs else None
    return {"available": agent_eval.available(), "runs": runs, "latest": latest}


# Tek bir değerlendirme çalıştırmasını döner.
@router.get("/evaluations/{run_id}")
async def evaluation(run_id: str, request: Request, _: User = Depends(perm(P.OBSERVABILITY_READ))) -> dict:
    r = await asyncio.to_thread(agent_eval.get_run, request.app.state.rt.agent.data_dir, run_id)
    if r is None:
        raise HTTPException(404, "değerlendirme bulunamadı")
    return r


# Sentetik senaryoları şimdi çalıştırır (birkaç saniye) ve sonucu döner.
@router.post("/evaluations/run")
async def run(request: Request, u: User = Depends(perm(P.AGENT_RUN))) -> dict:
    rt = request.app.state.rt
    try:
        res = await asyncio.to_thread(agent_eval.run_synthetic, rt.agent.data_dir, u.username)
    except agent_eval.EvalBusy:
        raise HTTPException(409, "başka bir değerlendirme sürüyor") from None
    except agent_eval.EvalUnavailable:
        raise HTTPException(503, "senaryo dosyaları bu kurulumda yok") from None
    await audit.record_separate(rt.sm, actor=u.username, action="agent.evaluation.run", section="agent",
                                target=res["id"], after={"passed": res["passed"], "total": res["total"]})
    return res
