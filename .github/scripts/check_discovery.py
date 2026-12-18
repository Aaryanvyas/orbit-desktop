"""Check the published page metadata and run the issue-label step without network access."""
import json
import os
import re
import subprocess
import textwrap
from html.parser import HTMLParser
from pathlib import Path
from unittest.mock import mock_open, patch

root = Path(__file__).resolve().parents[2]
class Metadata(HTMLParser):
    def __init__(self):
        super().__init__()
        self.values = {}
    def handle_starttag(self, name, attrs):
        attrs = dict(attrs)
        if name == "meta" and "property" in attrs:
            self.values[attrs["property"]] = attrs.get("content")

page = (root / "docs/index.html").read_text(encoding="utf-8")
head = Metadata()
head.feed(page)
og = head.values
assert og["og:title"] == re.search(r"<title>(.+?)</title>", page)[1]
assert og["og:title"].startswith("Orbit AI for ") and og["og:site_name"] == "Orbit AI"
assert og["og:type"] == "website" and og["og:description"] and og["og:image:alt"]
assert og["og:url"].startswith("https://orcaonmars.github.io/")
assert og["og:image"] == og["og:url"] + "brand/orbit-banner.jpg"
assert (root / "docs/brand/orbit-banner.jpg").is_file()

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
