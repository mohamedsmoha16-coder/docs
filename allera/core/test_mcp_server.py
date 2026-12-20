"""End-to-end test: spawn the real MCP server over stdio and call it with the official client."""
from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

import anyio
from mcp.client.client import Client
from mcp.client.stdio import StdioServerParameters

HERE = Path(__file__).resolve().parent
EXPECTED_TOOLS = {
    "allera_status", "allera_calculate", "allera_memory_save",
    "allera_memory_recall", "allera_memory_history", "allera_search_corpus", "allera_ask", "allera_ask_grounded",
    # added by the merge with allera.py (default surface; write tools are opt-in)
    "allera_workspace_list", "allera_workspace_read", "allera_scan_secrets", "allera_check_claims",
    "allera_validate_sources", "allera_task_list", "allera_task_add", "allera_task_update",
    "allera_lessons_record", "allera_lessons_find", "allera_research", "allera_probe",
}


def _params(state_dir: str) -> StdioServerParameters:
    env = dict(os.environ)
    env["ALLERA_STATE_DIR"] = state_dir
    return StdioServerParameters(command=sys.executable, args=[str(HERE / "allera_mcp_server.py")],
                                 cwd=str(HERE), env=env)


def _data(result):
    """Structured content of a tool result (falls back to text if absent)."""
    return result.structured_content if getattr(result, "structured_content", None) is not None else result


class McpServerTests(unittest.TestCase):
    def run_session(self, scenario):
        with tempfile.TemporaryDirectory() as state_dir:
            async def main():
                async with Client(_params(state_dir)) as client:
                    return await scenario(client)
            return anyio.run(main)

    def test_lists_expected_tools_with_read_only_hints(self) -> None:
        async def scenario(client):
            tools = (await client.list_tools()).tools
            return {t.name: t for t in tools}
        tools = self.run_session(scenario)
        self.assertEqual(set(tools), EXPECTED_TOOLS)
        self.assertTrue(tools["allera_calculate"].annotations.read_only_hint)
        self.assertFalse(tools["allera_memory_save"].annotations.read_only_hint)
        self.assertFalse(tools["allera_memory_save"].annotations.destructive_hint)

    def test_calculate_and_rejects_code(self) -> None:
        async def scenario(client):
            ok = await client.call_tool("allera_calculate", {"expression": "2 + 3 * 4"})
            bad = await client.call_tool("allera_calculate", {"expression": "__import__('os').system('echo x')"})
            zero = await client.call_tool("allera_calculate", {"expression": "1/0"})
            return ok, bad, zero
        ok, bad, zero = self.run_session(scenario)
        self.assertFalse(ok.is_error)
        self.assertEqual(_data(ok)["result"], 14)
        self.assertTrue(bad.is_error)
        self.assertTrue(zero.is_error)

    def test_memory_roundtrip_and_history(self) -> None:
        async def scenario(client):
            await client.call_tool("allera_memory_save", {"key": "color", "value": "blue"})
            await client.call_tool("allera_memory_save", {"key": "color", "value": "green"})
            got = await client.call_tool("allera_memory_recall", {"key": "color"})
            hist = await client.call_tool("allera_memory_history", {"key": "color"})
            missing = await client.call_tool("allera_memory_recall", {"key": "nope"})
            return got, hist, missing
        got, hist, missing = self.run_session(scenario)
        self.assertEqual(_data(got)["value"], "green")
        self.assertEqual([v["value"] for v in _data(hist)["versions"]], ["green", "blue"])
        self.assertFalse(_data(missing)["found"])

    def test_status_is_honest_and_search_is_labelled_unverified(self) -> None:
        async def scenario(client):
            status = await client.call_tool("allera_status", {})
            search = await client.call_tool("allera_search_corpus", {"query": "vLLM PagedAttention"})
            return status, search
        status, search = self.run_session(scenario)
        self.assertFalse(_data(status)["model_loaded"])
        self.assertFalse(_data(status)["external_api"])
        self.assertIn("did not verify", _data(search)["note"])


if __name__ == "__main__":
    unittest.main()
