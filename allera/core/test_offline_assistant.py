"""Offline tests for the bounded ALLERA local assistant."""
from __future__ import annotations

import ast
import json
import tempfile
import unittest
from pathlib import Path

from offline_assistant import OfflineAssistant


class OfflineAssistantTests(unittest.TestCase):
    def setUp(self) -> None:
        self.temp = tempfile.TemporaryDirectory()
        self.root = Path(self.temp.name)
        self.db = self.root / "memory.sqlite3"
        self.corpus = self.root / "corpus.json"
        self.corpus.write_text(json.dumps({
            "documented": [{"title": "Paged cache", "content": "PagedAttention reuses key value cache pages."}],
            "undocumented": [{"title": "Hidden", "content": "This must not be returned."}],
        }), encoding="utf-8")
        self.agent = OfflineAssistant(db_path=self.db, corpus_path=self.corpus)

    def tearDown(self) -> None:
        self.temp.cleanup()

    def test_capability_status_is_honest_and_offline(self) -> None:
        result = self.agent.process("status")
        self.assertEqual(result["mode"], "capability_status")
        self.assertFalse(result["capabilities"]["model_loaded"])
        self.assertFalse(result["capabilities"]["external_api"])

    def test_bounded_arithmetic(self) -> None:
        self.assertEqual(self.agent.process("calculate 7 * (3 + 2)")["answer"], "35")
        self.assertEqual(self.agent.process("احسب 2 ** 5")["answer"], "32")

    def test_arithmetic_rejects_code_execution(self) -> None:
        with self.assertRaises(ValueError):
            self.agent.process("calculate __import__('os').system('whoami')")
        with self.assertRaises(ValueError):
            self.agent.process("calculate 2 ** 100000")

    def test_division_by_zero_returns_bounded_error(self) -> None:
        with self.assertRaises(ValueError):
            self.agent.process("calc 1 / 0")

    def test_memory_requires_explicit_command_and_persists(self) -> None:
        stored = self.agent.process("remember project: local-only")
        self.assertTrue(stored["saved"])
        another = OfflineAssistant(db_path=self.db, corpus_path=self.corpus)
        self.assertEqual(another.process("recall project")["answer"], "local-only")

    def test_memory_sql_uses_exact_key(self) -> None:
        self.agent.process("remember alpha: one")
        self.agent.process("remember beta: two")
        self.assertEqual(self.agent.process("recall alpha")["answer"], "one")
        self.assertEqual(self.agent.process("recall beta")["answer"], "two")

    def test_memory_history_preserves_overwritten_values(self) -> None:
        self.agent.process("remember preference: first")
        self.agent.process("remember preference: revised")
        result = self.agent.process("history preference")
        self.assertEqual(result["mode"], "memory_history")
        self.assertEqual([entry["value"] for entry in result["sources"]], ["revised", "first"])
        self.assertEqual(self.agent.process("recall preference")["answer"], "revised")

    def test_local_search_only_returns_documented_items(self) -> None:
        result = self.agent.process("PagedAttention cache pages")
        self.assertEqual(result["mode"], "local_lexical_search")
        self.assertEqual(len(result["sources"]), 1)
        self.assertNotIn("Hidden", str(result["sources"]))
        self.assertNotIn("url", result["sources"][0])

    def test_manus_context_is_ephemeral_and_provenance_labeled(self) -> None:
        items = [{"title": "Regional grid storage report", "source_id": "https://example.org/report",
                  "content": "Grid-scale storage capacity grew across the region in 2025."}]
        result = self.agent.process("grid storage capacity", manus_context=items)
        self.assertEqual(result["mode"], "manus_context_lexical_search")
        self.assertEqual(result["sources"][0]["source_id"], "https://example.org/report")
        self.assertIn("not independently verified", result["sources"][0]["provenance"])
        self.assertFalse(result["saved"])
        self.assertIsNone(self.agent._memory_get("external_context"))

    def test_manus_context_rejects_credential_like_content(self) -> None:
        items = [{"title": "Unsafe", "source_id": "example.org", "content": "api_key=secret-value-123"}]
        with self.assertRaisesRegex(ValueError, "credential"):
            self.agent.process("anything", manus_context=items)

    def test_unknown_request_is_not_misrepresented_as_inference(self) -> None:
        result = self.agent.process("write a poem about a comet")
        self.assertEqual(result["mode"], "unsupported_local_request")
        self.assertIn("نموذجًا عامًا", result["answer"])

    def test_request_bounds(self) -> None:
        with self.assertRaises(ValueError):
            self.agent.process(" ")
        with self.assertRaises(ValueError):
            self.agent.process("x" * 12_001)

    def test_module_contains_no_network_or_dynamic_execution_calls(self) -> None:
        source = Path(__file__).with_name("offline_assistant.py").read_text(encoding="utf-8")
        tree = ast.parse(source)
        forbidden = {"eval", "exec", "urlopen", "socket", "requests", "httpx"}
        used = {node.func.id for node in ast.walk(tree) if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)}
        self.assertFalse(forbidden & used)


if __name__ == "__main__":
    unittest.main()
