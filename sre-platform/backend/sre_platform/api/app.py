"""FastAPI uygulaması: yaşam döngüsü, correlation ID, yapılandırılmış erişim logu, güvenli CORS, hata eşlemesi."""
from __future__ import annotations

import logging
import re
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.exc import TimeoutError as PoolTimeout

from ..core.config import PlatformSettings, get_settings
from ..core.logging import correlation_id, new_correlation_id, setup_logging
from ..repositories.base import Conflict, InvalidTransition, NotFound
from ..services.runs import RunRegistry
from ..services.telemetry import TelemetryService

log = logging.getLogger("sre.api")
CID_RE = re.compile(r"^[A-Za-z0-9._:-]{8,64}$")


# Standart hata gövdesiyle (kod, mesaj, correlation ID) JSON yanıtı üretir.
def _err(status: int, code: str, msg: str, details=None) -> JSONResponse:
    return JSONResponse({"error": code, "message": msg, "correlation_id": correlation_id.get(), "details": details},
                        status_code=status, headers={"X-Correlation-ID": correlation_id.get()})


# Açılışta şema sürümünü doğrular, uygulama kataloğunu ve ilk admin'i hazırlar.
async def bootstrap(rt) -> None:
    """Açılışta: şema sürümü doğrula, uygulama kataloğunu ve ilk admini hazırla (idempotent)."""
    import asyncio

    from ..db.migrate import check_ready
    from ..db.session import transaction
    from ..repositories import applications, users
    ok, detail = await asyncio.to_thread(check_ready, rt.ps.database_url)
    if not ok:
        raise RuntimeError(f"veritabanı şeması hazır değil ({detail}); önce 'sre-platform migrate' çalıştırın")
    async with transaction(rt.sm) as s:
        await applications.sync_from_config(s, rt.agent.cfg)
        from ..builder.service import ensure_system_agent
        await ensure_system_agent(s)            # gömülü SRE Agent kaydı (migration tohumu silinmişse yeniden)
        if await users.ensure_admin(s, rt.ps.admin_username, rt.ps.admin_password):
            log.info("ilk admin kullanıcı oluşturuldu", extra={"username": rt.ps.admin_username})
    from ..settings.runtime import apply_startup
    await apply_startup(rt)                     # connector/LLM profili tohumlama + 'restart' ayarlarının uygulanması


# FastAPI uygulamasını kurar: lifespan, middleware, hata işleyicileri ve route'lar.
def create_app(settings: PlatformSettings | None = None, *, runtime_factory=None) -> FastAPI:
    setup_logging()

    # Açılışta runtime'ı kurar, kapanışta kapatır.
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        ps = settings or get_settings()
        from ..agent.runtime import create_runtime
        rt = await (runtime_factory(ps) if runtime_factory else create_runtime(ps))
        await bootstrap(rt)
        app.state.rt = rt
        app.state.runs = RunRegistry()
        app.state.telemetry = TelemetryService(rt)
        log.info("sre-backend hazır", extra={"llm": rt.llm_enabled, "mcp": bool(rt.agent.mcp_url)})
        try:
            yield
        finally:
            await app.state.runs.shutdown()
            await rt.close()

    ps0 = settings
    try:
        ps_cfg = ps0 or get_settings()
    except RuntimeError:
        ps_cfg = None
    docs = bool(ps_cfg and ps_cfg.api_docs)       # varsayılan kapalı: kimliksiz API şeması/keşif yüzeyi yok
    app = FastAPI(title="airlab SRE Agent Management Platform", version="0.1.0", lifespan=lifespan,
                  docs_url="/api/docs" if docs else None, openapi_url="/api/openapi.json" if docs else None,
                  redoc_url=None)
    from ..security import context as sec_ctx
    trusted = sec_ctx.parse_networks(ps_cfg.trusted_proxies if ps_cfg else ())
    origins = list((ps0.cors_origins if ps0 else None) or [])
    if not origins:
        try:
            origins = list(get_settings().cors_origins)
        except RuntimeError:
            origins = []
    if origins:                                   # aynı origin (nginx proxy) için CORS gerekmez; yalnız beyaz liste
        app.add_middleware(CORSMiddleware, allow_origins=origins, allow_credentials=False,
                           allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"], allow_headers=["Authorization", "Content-Type",
                                                                                  "Last-Event-ID", "X-Request-ID"],
                           expose_headers=["X-Correlation-ID"])

    # Her isteğe correlation ID ve istemci IP'si atar, güvenlik header'larını ekler.
    @app.middleware("http")
    async def correlate(request: Request, call_next):
        cid = request.headers.get("X-Request-ID", "")
        cid = cid if CID_RE.match(cid) else new_correlation_id()
        token = correlation_id.set(cid)
        sec_ctx.client_ip.set(sec_ctx.resolve_client_ip(request.client.host if request.client else None,
                                                        request.headers.get("x-forwarded-for"), trusted))
        sec_ctx.session_id.set(None)
        sec_ctx.api_key.set(None)
        t0 = time.monotonic()
        try:
            response = await call_next(request)
        except Exception:  # noqa: BLE001
            log.exception("işlenmemiş hata", extra={"path": request.url.path})
            response = _err(500, "internal_error", "beklenmeyen bir hata oluştu")
        response.headers["X-Correlation-ID"] = cid
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        if request.url.path not in ("/api/health",):
            log.info("http", extra={"method": request.method, "path": request.url.path, "status": response.status_code,
                                    "ms": int((time.monotonic() - t0) * 1000),
                                    "user": getattr(request.state, "user_id", None)})
        correlation_id.reset(token)
        return response

    # Bulunamayan kayıt hatasını 404 yanıtına çevirir.
    @app.exception_handler(NotFound)
    async def _nf(_, e):
        return _err(404, "not_found", str(e))

    # Çakışma hatasını 409 yanıtına çevirir.
    @app.exception_handler(Conflict)
    async def _cf(_, e):
        return _err(409, "conflict", str(e))

    # Geçersiz durum geçişini 409 yanıtına çevirir.
    @app.exception_handler(InvalidTransition)
    async def _it(_, e):
        return _err(409, "invalid_transition", str(e))

    # ValueError'ı 422 yanıtına çevirir; yalnız UserError mesajı istemciye gider.
    @app.exception_handler(ValueError)
    async def _ve(request: Request, e):
        # P1.9: yalnız UserError mesajı istemciye gider; diğer ValueError'lar iç ayrıntı (yol, SQL, kütüphane
        # mesajı) taşıyabilir → genel mesaj, ayrıntı redakte edilerek log'a.
        from airlab_agent.errors import UserError
        if isinstance(e, UserError):
            return _err(422, "invalid_value", str(e))
        log.warning("beklenmeyen ValueError", extra={"path": request.url.path, "err_type": type(e).__name__,
                                                       "err": str(e)[:500]})
        return _err(422, "invalid_value", "istek değeri işlenemedi")

    from pydantic import ValidationError

    from ..settings.runtime import RunNotAllowed
    from ..settings.service import SettingsConflict, SettingsInvalid

    # Ayar revizyon çakışmasını 409 yanıtına çevirir.
    @app.exception_handler(SettingsConflict)
    async def _sc(_, e: SettingsConflict):
        return _err(409, "revision_conflict", str(e), {"current_revision": e.current})

    # Geçersiz ayarı 422 yanıtına çevirir.
    @app.exception_handler(SettingsInvalid)
    async def _si(_, e: SettingsInvalid):
        return _err(422, "invalid_settings", str(e), e.details or None)

    # Policy'nin reddettiği çalıştırmayı audit'e yazar ve hata yanıtı döner.
    @app.exception_handler(RunNotAllowed)
    async def _rn(request: Request, e):
        from ..security import audit
        await audit.record_separate(request.app.state.rt.sm, actor=_actor(request), action="run.denied", section="agent",
                                    target=f"{request.method} {request.url.path}"[:128], result="denied",
                                    reason_code=e.reason_code, detail=str(e),
                                    after={"policy_version": getattr(e.decision, "policy_version", None)})
        return _err(409, "agent_disabled", str(e))

    # İsteği yapan kullanıcının adını döner.
    def _actor(request: Request) -> str:
        return getattr(request.state, "username", None) or getattr(request.state, "user_id", None) or "anonymous"

    # Pydantic validation hatasını 422 yanıtına çevirir.
    @app.exception_handler(ValidationError)
    async def _pv(_, e: ValidationError):
        details = [{"loc": list(x.get("loc", [])), "msg": x.get("msg"), "type": x.get("type")} for x in e.errors()]
        return _err(422, "validation_error", "ayar doğrulanamadı", details)

    # Veritabanı bütünlük hatasını ayrıntı sızdırmadan 409 yanıtına çevirir.
    @app.exception_handler(IntegrityError)
    async def _ie(_, e):
        # P1.9: DB mesajı (constraint / kolon / değer) istemciye gitmez; yalnız log'a
        log.warning("integrity error", extra={"err": str(getattr(e, "orig", e)).split("\n")[0][:300]})
        return _err(409, "integrity_error", "veri bütünlüğü kuralı ihlal edildi")

    # Connection Pool timeout'unu 503 yanıtına çevirir.
    @app.exception_handler(PoolTimeout)
    async def _pt(_, e):
        return _err(503, "db_busy", "veritabanı Connection Pool dolu; kısa süre sonra tekrar deneyin")

    # Veritabanı erişim hatasını 503 yanıtına çevirir.
    @app.exception_handler(OperationalError)
    async def _oe(_, e):
        log.error("veritabanı hatası", extra={"err": str(getattr(e, 'orig', e))[:300]})
        return _err(503, "db_unavailable", "veritabanına erişilemiyor")

    # HTTPException'ı standart hata gövdesine çevirir.
    @app.exception_handler(HTTPException)
    async def _he(_, e: HTTPException):
        code = {401: "unauthorized", 403: "forbidden", 404: "not_found", 409: "conflict",
                429: "rate_limited"}.get(e.status_code, "http_error")
        r = _err(e.status_code, code, str(e.detail))
        for k, v in (e.headers or {}).items():
            r.headers[k] = v
        return r

    from ..memory.manager import MemoryError_

    # Memory hatasını HTTP yanıtına çevirir.
    @app.exception_handler(MemoryError_)
    async def _mem(_, e: MemoryError_):
        code = {403: "forbidden", 404: "not_found", 409: "conflict"}.get(e.status, "memory_policy")
        return _err(e.status, code, e.message, e.details or None)

    from ..middleware.service import MiddlewareError

    # Middleware hatasını HTTP yanıtına çevirir.
    @app.exception_handler(MiddlewareError)
    async def _mwe(_, e: MiddlewareError):
        code = {403: "forbidden", 404: "not_found", 409: "conflict"}.get(e.status, "middleware_config_invalid")
        return _err(e.status, code, e.message, e.detail or None)

    from ..guardrails.service import GuardrailError

    # Guardrail hatasını HTTP yanıtına çevirir.
    @app.exception_handler(GuardrailError)
    async def _gre(_, e: GuardrailError):
        return _err(e.status, e.code, e.message, e.details or None)

    from ..builder.package import PackageInvalid, SensitiveContent
    from ..builder.service import Invalid as AgentInvalid
    from ..builder.service import NotRunnable

    # Geçersiz agent tanımını 422 yanıtına çevirir.
    @app.exception_handler(AgentInvalid)
    async def _ai(_, e: AgentInvalid):
        return _err(422, "agent_invalid", e.message, e.issues)

    # Çalıştırılamayan agent hatasını 409 yanıtına çevirir.
    @app.exception_handler(NotRunnable)
    async def _nr(_, e: NotRunnable):
        return _err(409, e.code, e.message)

    # Hassas içerik nedeniyle engellenen dışa aktarmayı 422 yanıtına çevirir.
    @app.exception_handler(SensitiveContent)
    async def _sens(_, e: SensitiveContent):
        return _err(422, "sensitive_content", "dışa aktarma engellendi: serbest metin alanlarında hassas bilgi var; "
                                              "alanları düzeltip tekrar deneyin", e.fields)

    # Geçersiz agent paketini 422 yanıtına çevirir.
    @app.exception_handler(PackageInvalid)
    async def _pkg(_, e: PackageInvalid):
        return _err(422, "package_invalid", e.message, e.issues or None)

    # İstek validation hatasını 422 yanıtına çevirir.
    @app.exception_handler(RequestValidationError)
    async def _rv(_, e: RequestValidationError):
        details = [{"loc": list(x.get("loc", [])), "msg": x.get("msg"), "type": x.get("type")} for x in e.errors()]
        return _err(422, "validation_error", "istek doğrulanamadı", details)

    from .routes import agent, agents, auth, catalog, agent_traces, context_windows, mcp_calls, memory, middleware, records
    from .routes import guardrails as guardrail_routes
    from .routes import settings as settings_routes
    from .routes import evaluations as evaluation_routes
    for r in (auth.router, catalog.router, catalog.system, agent.router, records.router, mcp_calls.router, agent_traces.router,
              memory.router, middleware.router, context_windows.router, agents.router, guardrail_routes.router,
              settings_routes.router, evaluation_routes.router):
        app.include_router(r, prefix="/api")
    return app
