"""Run the issue-label step without network access."""
import json
import os
import re
import subprocess
import textwrap
from pathlib import Path
from unittest.mock import mock_open, patch

root = Path(__file__).resolve().parents[2]
workflow = (root / ".github/workflows/issue-triage.yml").read_text(encoding="utf-8")
code = textwrap.dedent(workflow.split("        run: |\n", 1)[1])
assert "pull_request" not in workflow and "checkout" not in workflow
assert "${{" not in code and "contents: write" not in workflow
for title, labels, wanted in (
    ("[Bug] Opens twice", [], "bug"), ("Feature: More contrast", [], "enhancement"),
    ("question: Which setup?", [], "question"), ("bug: x", ["question"], None),
    ("I found a bug", [], None), ("[question] A 'quoted' title", [], "question"),
    ("[buggy] Not a label", [], None), ("[good first issue] Not for automation", [], None),
):
    issue = {"title": title, "labels": labels, "number": 17}
    env = {"GITHUB_EVENT_PATH": "fixture.json", "GITHUB_REPOSITORY": "example/project"}
    with patch.dict(os.environ, env), patch("builtins.open", mock_open(read_data=json.dumps({"issue": issue}))), patch.object(subprocess, "run") as cli:
        exec(code, {})
        if wanted:
            cli.assert_called_once_with(["gh", "issue", "edit", "17", "--repo", "example/project", "--add-label", wanted], check=True)
        else:
            cli.assert_not_called()
print("Discovery checks passed.")
