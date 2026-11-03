"""Build a screen prototype from its template: inline tokens.css and the copy table of copy/vi.md.

Usage (from repo root): python3 docs/design/tools/build_screen.py C01-demo
Reads docs/design/screens/src/<name>.tpl.html, writes docs/design/screens/<name>.html.
"""
import json
import re
import sys
from pathlib import Path

root = Path(__file__).resolve().parents[3]
name = sys.argv[1]
tpl = (root / f"docs/design/screens/src/{name}.tpl.html").read_text(encoding="utf-8")
tokens = (root / "packages/ui/tokens/tokens.css").read_text(encoding="utf-8").rstrip("\n")

copy = {}
for line in (root / "docs/design/copy/vi.md").read_text(encoding="utf-8").splitlines():
    match = re.match(r"^\| `([a-z0-9_.]+)` \| (.*) \|\s*$", line)
    if match:
        copy[match.group(1)] = match.group(2)

out = tpl.replace("/*@@TOKENS@@*/", tokens).replace(
    "/*@@COPY@@*/", json.dumps(copy, ensure_ascii=False, indent=0).replace("\n", "")
)
(root / f"docs/design/screens/{name}.html").write_text(out, encoding="utf-8")

used = set(re.findall(r"t\('([a-z0-9_]+(?:\.[a-z0-9_]+)+)'", tpl))
print("keys in vi.md:", len(copy), "used:", len(used), "missing:", sorted(used - set(copy)))
