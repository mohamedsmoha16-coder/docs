"""ALLERA V7 local scheduler core.

This module provides bounded request batching and page-allocation bookkeeping.
It does not load model weights, compute KV tensors, or perform inference.
"""
from __future__ import annotations

import asyncio
import hashlib
import json
import logging
import time
from dataclasses import dataclass, field
from typing import Any

from pydantic import BaseModel, Field

log = logging.getLogger("allera.v7")


class ModelSpec(BaseModel):
    """Truthful runtime metadata; this package currently has no loaded model."""
    name: str = "allera-v7-local-scheduler"
    version: str = "7.0.1-local"
    params_b: float = 0.0
    quant: str = "none"

    def fingerprint(self) -> str:
        raw = f"{self.name}:{self.version}:{self.params_b}:{self.quant}"
        return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:12]


class BlockPool(BaseModel):
    total: int = Field(default=1024, ge=0)
    free: int = Field(default=1024, ge=0)
    used: int = Field(default=0, ge=0)

    def alloc(self, n: int) -> bool:
        if not isinstance(n, int) or n < 0:
            raise ValueError("allocation size must be a non-negative integer")
        if n > self.free:
            return False
        self.free -= n
        self.used += n
        return True

    def free_blocks(self, n: int) -> None:
        if not isinstance(n, int) or n < 0 or n > self.used:
            raise ValueError("free size must be within the allocated block count")
        self.free += n
        self.used -= n


@dataclass(slots=True)
class KVPage:
    page_id: int
    ref_count: int = 0


class PagedKVCache:
    """Small in-memory page allocator; not a model KV cache or prefix engine."""

    def __init__(self, pages: int = 1024) -> None:
        if not isinstance(pages, int) or pages < 0:
            raise ValueError("pages must be a non-negative integer")
        self.pool = {i: KVPage(i) for i in range(pages)}
        self.free_ids: list[int] = list(range(pages))
        self.prefix_index: dict[str, list[int]] = {}
        self.stats: dict[str, int] = {"alloc": 0, "reuse": 0, "free": 0}

    def alloc(self, n: int) -> list[int] | None:
        if not isinstance(n, int) or n < 0:
            raise ValueError("allocation size must be a non-negative integer")
        if n > len(self.free_ids):
            return None
        ids = self.free_ids[:n]
        self.free_ids = self.free_ids[n:]
        for page_id in ids:
            self.pool[page_id].ref_count += 1
        self.stats["alloc"] += 1
        return ids

    def release(self, ids: list[int]) -> None:
        if len(ids) != len(set(ids)):
            raise ValueError("the same page cannot be released twice in one call")
        for page_id in ids:
            if page_id not in self.pool or self.pool[page_id].ref_count <= 0:
                raise ValueError(f"page {page_id!r} is not currently allocated")
        for page_id in ids:
            page = self.pool[page_id]
            page.ref_count -= 1
            if page.ref_count == 0:
                self.free_ids.append(page_id)
        self.free_ids.sort()
        if ids:
            self.stats["free"] += 1

    def register_prefix(self, key: str, ids: list[int]) -> None:
        """Record a live allocation label; no model-prefix reuse is performed."""
        if not isinstance(key, str) or not key.strip():
            raise ValueError("prefix key must be a non-empty string")
        if not ids or any(page_id not in self.pool or self.pool[page_id].ref_count <= 0 for page_id in ids):
            raise ValueError("prefix labels must refer to currently allocated pages")
        self.prefix_index[key] = list(ids)

    def lookup_prefix(self, key: str) -> list[int] | None:
        ids = self.prefix_index.get(key)
        if ids is None or any(self.pool[page_id].ref_count <= 0 for page_id in ids):
            return None
        self.stats["reuse"] += 1
        return list(ids)


@dataclass
class Request:
    req_id: str
    tokens: list[str]
    blocks: list[int] = field(default_factory=list)


class ContinuousBatcher:
    """Bounded request scheduler; it creates plans but performs no inference."""

    def __init__(self, cache: PagedKVCache, max_batch: int = 32) -> None:
        if not isinstance(max_batch, int) or max_batch < 1:
            raise ValueError("max_batch must be a positive integer")
        self.cache = cache
        self.max_batch = max_batch
        self.active: list[Request] = []
        self.metrics: dict[str, float] = {"schedule_ms": 0.0, "steps": 0}

    def add(self, req: Request) -> bool:
        if not req.req_id or any(active.req_id == req.req_id for active in self.active):
            return False
        if len(self.active) >= self.max_batch:
            return False
        if not isinstance(req.tokens, list):
            raise TypeError("tokens must be a list")
        blocks_needed = max(1, (len(req.tokens) + 3) // 4)
        ids = self.cache.alloc(blocks_needed)
        if ids is None:
            return False
        req.blocks = ids
        self.active.append(req)
        return True

    def step(self) -> dict[str, Any]:
        started = time.perf_counter()
        plan = {request.req_id: len(request.blocks) for request in self.active}
        self.metrics["schedule_ms"] = (time.perf_counter() - started) * 1000
        self.metrics["steps"] += 1
        return plan

    def retire(self, req_id: str) -> None:
        for request in list(self.active):
            if request.req_id == req_id:
                self.cache.release(request.blocks)
                request.blocks = []
                self.active.remove(request)
                return


class Gen7Engine:
    """Existing package entrypoint for scheduling metadata only."""

    def __init__(self) -> None:
        self.spec = ModelSpec()
        self.cache = PagedKVCache(pages=256)
        self.batcher = ContinuousBatcher(self.cache, max_batch=16)
        self.log: list[dict[str, Any]] = []

    async def run(self, prompts: list[list[str]]) -> dict[str, Any]:
        await asyncio.sleep(0)
        accepted: list[str] = []
        rejected: list[str] = []
        for index, tokens in enumerate(prompts):
            req_id = f"req-{index}"
            if self.batcher.add(Request(req_id=req_id, tokens=tokens)):
                accepted.append(req_id)
            else:
                rejected.append(req_id)
        plan = self.batcher.step()
        self.log.append({"event": "schedule_only", "size": len(plan), "at": time.time()})
        for req_id in accepted:
            self.batcher.retire(req_id)
        return {
            "spec": self.spec.model_dump(),
            "fingerprint": self.spec.fingerprint(),
            "batch_plan": plan,
            "accepted_requests": accepted,
            "rejected_requests": rejected,
            "cache_stats": dict(self.cache.stats),
            "metrics": dict(self.batcher.metrics),
            "pages": {"total": 256, "free": len(self.cache.free_ids)},
            "scheduler_only": True,
            "inference_performed": False,
            "external_api_calls": 0,
        }


if __name__ == "__main__":
    async def main() -> None:
        engine = Gen7Engine()
        output = await engine.run([["You", "are", "helpful"], ["You", "are", "helpful", "and", "concise"]])
        print(json.dumps(output, indent=2))

    asyncio.run(main())
