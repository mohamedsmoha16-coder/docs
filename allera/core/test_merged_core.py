"""End-to-end tests for the tools the MCP server takes from the stdlib-only core (allera.py).

Every test spawns the real server over stdio and talks to it with the official MCP client.
"""
from __future__ import annotations

import os
import sys
import tempfile
import unittest
from pathlib import Path

import anyio
from mcp.client.client import Client
from mcp.client.stdio import StdioServerParameters

import allera
import offline_assistant

HERE = Path(__file__).resolve().parent
CORE_TOOLS = {
    "allera_workspace_list", "allera_workspace_read", "allera_scan_secrets", "allera_check_claims",
    "allera_validate_sources", "allera_task_list", "allera_task_add", "allera_task_update",
    "allera_lessons_record", "allera_lessons_find", "allera_research", "allera_probe",
}
WRITE_TOOLS = {"allera_workspace_write", "allera_workspace_edit", "allera_workspace_restore"}
FORBIDDEN_TOKENS = {"exec", "delete", "clean", "clone", "rollback", "shell", "run"}
FORBIDDEN_NAMES = {"allera_update", "allera_self_update"}


def _data(result):
    return result.structured_content if getattr(result, "structured_content", None) is not None else result


class Session:
    def __init__(self, **extra_env: str) -> None:
        self.extra = extra_env

    def run(self, scenario, workspace: str | None = None):
        with tempfile.TemporaryDirectory() as state:
            env = {k: v for k, v in os.environ.items() if not k.startswith("ALLERA_")}
            env["ALLERA_STATE_DIR"] = state
            if workspace:
                env["ALLERA_WORKSPACE"] = workspace
            env.update(self.extra)
            params = StdioServerParameters(command=sys.executable, args=[str(HERE / "allera_mcp_server.py")],
                                           cwd=str(HERE), env=env)

            async def main():
                async with Client(params) as client:
                    return await scenario(client)
            return anyio.run(main)


class CoreToolsOverMcp(unittest.TestCase):
    def test_default_tool_surface_has_core_tools_and_no_dangerous_ones(self) -> None:
        async def scenario(client):
            return {t.name: t for t in (await client.list_tools()).tools}
        tools = Session().run(scenario)
        self.assertTrue(CORE_TOOLS <= set(tools))
        self.assertFalse(WRITE_TOOLS & set(tools), "write tools must be opt-in")
        for name in tools:
            self.assertFalse(FORBIDDEN_TOKENS & set(name.split("_")), name)
            self.assertNotIn(name, FORBIDDEN_NAMES)
        self.assertTrue(tools["allera_workspace_read"].annotations.read_only_hint)
        self.assertTrue(tools["allera_research"].annotations.open_world_hint)
        self.assertFalse(tools["allera_task_add"].annotations.idempotent_hint)

    def test_workspace_is_deny_by_default(self) -> None:
        async def scenario(client):
            return await client.call_tool("allera_workspace_list", {})
        result = Session().run(scenario)
        self.assertTrue(result.is_error)

    def test_workspace_read_list_confinement_and_redaction(self) -> None:
        with tempfile.TemporaryDirectory() as ws:
            root = Path(ws)
            (root / "notes.txt").write_text("hello\napi_key = 'abcd1234efgh5678'\n", encoding="utf-8")
            (root / ".env").write_text("TOKEN=zzzzzzzzzzzz\n", encoding="utf-8")
            (root / "secrets").mkdir()
            (root / "secrets" / "k.txt").write_text("x", encoding="utf-8")
            outside = Path(ws).parent / "outside-allera-test.txt"
            outside.write_text("outside", encoding="utf-8")
            try:
                async def scenario(client):
                    listing = await client.call_tool("allera_workspace_list", {})
                    read = await client.call_tool("allera_workspace_read", {"path": "notes.txt"})
                    env_read = await client.call_tool("allera_workspace_read", {"path": ".env"})
                    escape = await client.call_tool("allera_workspace_read", {"path": "../" + outside.name})
                    protected = await client.call_tool("allera_workspace_read", {"path": "secrets/k.txt"})
                    return listing, read, env_read, escape, protected
                listing, read, env_read, escape, protected = Session().run(scenario, workspace=ws)
            finally:
                outside.unlink(missing_ok=True)
        names = {e["name"] for e in _data(listing)["entries"]}
        self.assertEqual(names, {"notes.txt"})                 # .env and secrets/ hidden
        self.assertTrue(_data(read)["redacted"])
        self.assertNotIn("abcd1234efgh5678", _data(read)["content"])
        self.assertTrue(env_read.is_error and escape.is_error and protected.is_error)

    def test_scanners_never_echo_values(self) -> None:
        async def scenario(client):
            secret = await client.call_tool("allera_scan_secrets", {"text": "token: ghp_abcdefghijklmnopqrstuvwx1234\nok line"})
            clean = await client.call_tool("allera_scan_secrets", {"text": "nothing here"})
            claims = await client.call_tool("allera_check_claims", {"text": "Our engine is 100% accurate and uses quantum computing"})
            return secret, clean, claims
        secret, clean, claims = Session().run(scenario)
        self.assertFalse(_data(secret)["clean"])
        self.assertNotIn("ghp_abcdefghijklmnopqrstuvwx1234", str(_data(secret)))
        self.assertTrue(_data(clean)["clean"])
        self.assertGreaterEqual(_data(claims)["count"], 2)

    def test_tasks_and_lessons_persist_across_calls_and_reject_bad_input(self) -> None:
        async def scenario(client):
            added = await client.call_tool("allera_task_add", {"title": "merge projects", "priority": "high"})
            tid = _data(added)["id"]
            await client.call_tool("allera_task_update", {"task_id": tid, "status": "done"})
            listed = await client.call_tool("allera_task_list", {})
            bad_status = await client.call_tool("allera_task_update", {"task_id": tid, "status": "nonsense"})
            unknown = await client.call_tool("allera_task_update", {"task_id": "ffffffffffff", "status": "done"})
            await client.call_tool("allera_lessons_record", {"kind": "experience", "text": "stdio needs flushed output"})
            leak = await client.call_tool("allera_lessons_record", {"kind": "error", "text": "password=hunter2hunter2"})
            found = await client.call_tool("allera_lessons_find", {"keyword": "stdio"})
            return listed, bad_status, unknown, leak, found
        listed, bad_status, unknown, leak, found = Session().run(scenario)
        self.assertEqual(_data(listed)["tasks"][0]["status"], "done")
        self.assertTrue(bad_status.is_error and unknown.is_error and leak.is_error)
        self.assertEqual(_data(found)["count"], 1)

    def test_validate_sources_and_status_expose_core(self) -> None:
        good = {"title": "Spec", "url": "https://modelcontextprotocol.io/specification", "category": "official",
                "accessed": "2026-11-26", "reliability": 5}
        async def scenario(client):
            ok = await client.call_tool("allera_validate_sources", {"sources": [good]})
            bad = await client.call_tool("allera_validate_sources", {"sources": [{"title": "x"}]})
            status = await client.call_tool("allera_status", {})
            probe = await client.call_tool("allera_probe", {})
            return ok, bad, status, probe
        ok, bad, status, probe = Session().run(scenario)
        self.assertTrue(_data(ok)["valid"])
        self.assertFalse(_data(bad)["valid"])
        core = _data(status)["core"]
        self.assertEqual(core["version"], allera.VERSION)
        self.assertFalse(core["write_tools_enabled"])
        self.assertIn("command_execution", core["not_exposed_over_mcp"])
        self.assertIn("platform", _data(probe))

    def test_write_tools_exist_only_when_operator_opts_in_and_are_snapshotted(self) -> None:
        with tempfile.TemporaryDirectory() as ws:
            async def scenario(client):
                names = {t.name for t in (await client.list_tools()).tools}
                w1 = await client.call_tool("allera_workspace_write", {"path": "a.txt", "content": "one"})
                w2 = await client.call_tool("allera_workspace_edit", {"path": "a.txt", "old": "one", "new": "two"})
                rd = await client.call_tool("allera_workspace_read", {"path": "a.txt"})
                rs = await client.call_tool("allera_workspace_restore", {"path": "a.txt"})
                rd2 = await client.call_tool("allera_workspace_read", {"path": "a.txt"})
                traversal = await client.call_tool("allera_workspace_write", {"path": "../evil.txt", "content": "x"})
                protected = await client.call_tool("allera_workspace_write", {"path": ".env", "content": "x"})
                return names, w1, w2, rd, rs, rd2, traversal, protected
            names, w1, w2, rd, rs, rd2, traversal, protected = Session(ALLERA_MCP_WRITE="1").run(scenario, workspace=ws)
        self.assertTrue(WRITE_TOOLS <= names)
        self.assertEqual(_data(rd)["content"], "two")
        self.assertFalse(rs.is_error)
        self.assertEqual(_data(rd2)["content"], "one")      # restored from the snapshot taken before the edit
        self.assertTrue(traversal.is_error and protected.is_error)


class DeduplicationTests(unittest.TestCase):
    def test_offline_assistant_uses_the_core_scanner_not_its_own_regex(self) -> None:
        self.assertFalse(hasattr(offline_assistant, "_SECRET_RE"))
        with self.assertRaises(ValueError):
            offline_assistant._validate_manus_context(
                [{"title": "t", "source_id": "example.org", "content": "ghp_abcdefghijklmnopqrstuvwx1234"}])
        with self.assertRaises(ValueError):
            offline_assistant._validate_manus_context(
                [{"title": "t", "source_id": "example.org", "content": "password: hunter2hunter2"}])
        ok = offline_assistant._validate_manus_context(
            [{"title": "t", "source_id": "example.org", "content": "plain prose about caches"}])
        self.assertEqual(len(ok), 1)

    def test_single_state_directory_convention(self) -> None:
        self.assertEqual(allera.STATE_DEFAULT, Path(os.environ.get("ALLERA_STATE_DIR") or allera.ROOT / "state"))

    def test_core_stays_stdlib_only(self) -> None:
        third = {m for m in allera.script_imports(Path(allera.__file__).read_text(encoding="utf-8"))
                 if m not in sys.stdlib_module_names}
        self.assertFalse(third, third)


if __name__ == "__main__":
    unittest.main()
