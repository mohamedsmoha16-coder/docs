"""ALLERA V7 local service.

Loopback-only API for bounded offline utilities. It does not load an LLM,
call a network API, or claim model inference.
"""
from __future__ import annotations

import os
import time
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from offline_assistant import MAX_PROMPT_CHARS, OfflineAssistant

engine = OfflineAssistant()
stats: dict[str, Any] = {"requests": 0, "errors": 0, "latencies_ms": []}
_ALLOWED_CLIENTS = {"127.0.0.1", "::1", "::ffff:127.0.0.1", "testclient", "testserver"}
MAX_BODY_BYTES = 32_768


class InferenceRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    prompt: str = Field(min_length=1, max_length=MAX_PROMPT_CHARS)


class InferenceResponse(BaseModel):
    result: str
    mode: str
    local_only: bool = True
    external_api_calls: int = 0
    sources: list[dict[str, Any]] = Field(default_factory=list)
    saved: bool = False
    capabilities: dict[str, Any] | None = None


app = FastAPI(title="ALLERA V7 Local Runtime", version="7.0.1-local", docs_url="/docs", redoc_url=None)


@app.middleware("http")
async def loopback_and_size_guard(request: Request, call_next):
    client_host = request.client.host if request.client else ""
    if client_host not in _ALLOWED_CLIENTS:
        return JSONResponse(status_code=403, content={"detail": "loopback clients only"})
    raw_length = request.headers.get("content-length")
    if raw_length:
        try:
            if int(raw_length) > MAX_BODY_BYTES:
                return JSONResponse(status_code=413, content={"detail": "request body too large"})
        except ValueError:
            return JSONResponse(status_code=400, content={"detail": "invalid content-length"})
    return await call_next(request)


@app.get("/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "engine": "offline-local-utilities",
        "model_loaded": False,
        "external_api": False,
        "loopback_only": True,
        "version": "7.0.1-local",
    }


@app.get("/capabilities")
async def capabilities() -> dict[str, Any]:
    return engine.capabilities()


@app.post("/infer", response_model=InferenceResponse)
async def infer(req: InferenceRequest) -> InferenceResponse:
    started = time.perf_counter()
    try:
        result = engine.process(req.prompt)
    except (ValueError, TypeError) as exc:
        stats["errors"] += 1
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    latency = round((time.perf_counter() - started) * 1000, 3)
    stats["requests"] += 1
    stats["latencies_ms"].append(latency)
    if len(stats["latencies_ms"]) > 1_000:
        del stats["latencies_ms"][:-1_000]
    return InferenceResponse(
        result=result["answer"],
        mode=result["mode"],
        sources=result.get("sources", []),
        saved=bool(result.get("saved", False)),
        capabilities=result.get("capabilities"),
    )


@app.get("/metrics")
async def metrics() -> dict[str, Any]:
    latencies = sorted(stats["latencies_ms"])
    p50 = latencies[len(latencies) // 2] if latencies else 0.0
    return {"requests": stats["requests"], "errors": stats["errors"], "p50_ms": p50,
            "local_only": True, "external_api_calls": 0}


if __name__ == "__main__":
    import uvicorn

    port = int(os.environ.get("ALLERA_PORT", "8731"))
    if not 1 <= port <= 65_535:
        raise SystemExit("ALLERA_PORT must be between 1 and 65535")
    uvicorn.run(app, host="127.0.0.1", port=port, log_level="warning")
