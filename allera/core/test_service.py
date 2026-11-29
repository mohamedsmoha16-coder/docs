"""In-process service tests; TestClient does not open external network ports."""
from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from fastapi.testclient import TestClient

import gen7_serve as service
from offline_assistant import OfflineAssistant


class LocalServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.old_engine = service.engine
        service.engine = OfflineAssistant(db_path=Path(self.temp.name) / "test.sqlite3",
                                          corpus_path=Path(self.temp.name) / "missing-corpus.json")
        service.stats.update({"requests": 0, "errors": 0, "latencies_ms": []})
        self.client = TestClient(service.app)

    def tearDown(self) -> None:
        service.engine = self.old_engine
        self.temp.cleanup()

    def test_health_states_no_model_or_remote_api(self) -> None:
        response = self.client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertFalse(response.json()["model_loaded"])
        self.assertFalse(response.json()["external_api"])
        self.assertTrue(response.json()["loopback_only"])

    def test_infer_uses_safe_local_calculator(self) -> None:
        response = self.client.post("/infer", json={"prompt": "calc 6 * 7"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["result"], "42")
        self.assertEqual(response.json()["mode"], "safe_arithmetic")
        self.assertEqual(response.json()["external_api_calls"], 0)

    def test_unsupported_request_is_not_fake_inference(self) -> None:
        response = self.client.post("/infer", json={"prompt": "write a poem"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["mode"], "unsupported_local_request")
        self.assertNotEqual(response.json()["result"], "poem a write")

    def test_invalid_and_oversized_prompts_are_rejected(self) -> None:
        self.assertEqual(self.client.post("/infer", json={"prompt": " "}).status_code, 422)
        self.assertEqual(self.client.post("/infer", json={"prompt": "x" * 12_001}).status_code, 422)
        self.assertEqual(self.client.post("/infer", json={"prompt": "status", "api_key": "***"}).status_code, 422)

    def test_metrics_report_zero_external_calls(self) -> None:
        self.client.post("/infer", json={"prompt": "status"})
        response = self.client.get("/metrics")
        self.assertEqual(response.json()["external_api_calls"], 0)
        self.assertTrue(response.json()["local_only"])


if __name__ == "__main__":
    unittest.main()
