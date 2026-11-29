"""Behavioral tests for the honest scheduler-only Gen7 core."""
from __future__ import annotations

import asyncio
import unittest

from gen7_engine import ContinuousBatcher, Gen7Engine, PagedKVCache, Request


class Gen7EngineTests(unittest.TestCase):
    def test_cache_releases_once_and_rejects_double_free(self) -> None:
        cache = PagedKVCache(pages=4)
        ids = cache.alloc(2)
        self.assertEqual(ids, [0, 1])
        cache.release(ids)
        self.assertEqual(cache.free_ids, [0, 1, 2, 3])
        with self.assertRaises(ValueError):
            cache.release(ids)

    def test_allocation_failure_and_input_validation(self) -> None:
        cache = PagedKVCache(pages=2)
        self.assertIsNone(cache.alloc(3))
        with self.assertRaises(ValueError):
            cache.alloc(-1)

    def test_prefix_index_is_metadata_and_stales_after_release(self) -> None:
        cache = PagedKVCache(pages=2)
        ids = cache.alloc(1)
        cache.register_prefix("prompt", ids)
        self.assertEqual(cache.lookup_prefix("prompt"), ids)
        cache.release(ids)
        self.assertIsNone(cache.lookup_prefix("prompt"))

    def test_batcher_rejects_duplicate_id_and_retires_cleanly(self) -> None:
        cache = PagedKVCache(pages=8)
        batcher = ContinuousBatcher(cache, max_batch=2)
        self.assertTrue(batcher.add(Request("same", ["one", "two", "three", "four", "five"])))
        self.assertEqual(len(batcher.active[0].blocks), 2)
        self.assertFalse(batcher.add(Request("same", ["duplicate"])))
        batcher.retire("same")
        self.assertEqual(len(cache.free_ids), 8)
        self.assertEqual(batcher.active, [])

    def test_engine_reports_scheduler_only_and_releases_pages(self) -> None:
        engine = Gen7Engine()
        first = asyncio.run(engine.run([["a", "b", "c", "d", "e"]]))
        second = asyncio.run(engine.run([["x"]]))
        self.assertTrue(first["batch_plan"])
        self.assertEqual(first["spec"]["params_b"], 0.0)
        self.assertEqual(first["spec"]["quant"], "none")
        self.assertTrue(first["scheduler_only"])
        self.assertFalse(first["inference_performed"])
        self.assertEqual(first["external_api_calls"], 0)
        self.assertEqual(first["pages"]["free"], 256)
        self.assertEqual(second["pages"]["free"], 256)


if __name__ == "__main__":
    unittest.main()
