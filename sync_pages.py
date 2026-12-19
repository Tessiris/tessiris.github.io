"""Sync static/ into docs/ with relative paths and automatic cache-busting for GitHub Pages."""

from pathlib import Path
import re
import shutil
import time

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
DOCS = ROOT / "docs"


def main() -> None:
    if DOCS.exists():
        shutil.rmtree(DOCS)
    shutil.copytree(STATIC, DOCS)

    ver = str(int(time.time()))

    # Rewrite /static/... absolute paths to relative ./... and append cache-busting ?v=
    idx = DOCS / "index.html"
    html = idx.read_text(encoding="utf-8")
    html = html.replace('href="/static/', 'href="./')
    html = html.replace('src="/static/', 'src="./')
    html = html.replace('href="./css/lattice.css"', f'href="./css/lattice.css?v={ver}"')
    html = html.replace('src="./js/app.js"', f'src="./js/app.js?v={ver}"')
    idx.write_text(html, encoding="utf-8")

    # Also cache-bust relative ES module imports inside docs/js/*.js so browsers never serve stale modules
    for js_file in (DOCS / "js").glob("*.js"):
        src = js_file.read_text(encoding="utf-8")
        updated = re.sub(r'from\s+"(\./[^"]+?\.js)"', rf'from "\1?v={ver}"', src)
        js_file.write_text(updated, encoding="utf-8")

    (DOCS / ".nojekyll").write_text("", encoding="utf-8")
    print(f"[OK] Synced cache-busted GitHub Pages site (v={ver}) to: {DOCS}")


if __name__ == "__main__":
    main()
