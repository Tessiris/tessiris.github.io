"""Sync static/ into docs/ with relative paths for GitHub Pages (<user>.github.io/<repo>)."""

from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parent
STATIC = ROOT / "static"
DOCS = ROOT / "docs"


def main() -> None:
    if DOCS.exists():
        shutil.rmtree(DOCS)
    shutil.copytree(STATIC, DOCS)

    # Rewrite /static/... absolute paths to relative ./... so GitHub Pages subpaths work flawlessly
    idx = DOCS / "index.html"
    html = idx.read_text(encoding="utf-8")
    html = html.replace('href="/static/', 'href="./')
    html = html.replace('src="/static/', 'src="./')
    idx.write_text(html, encoding="utf-8")

    # Add .nojekyll so GitHub Pages serves everything directly
    (DOCS / ".nojekyll").write_text("", encoding="utf-8")
    print(f"[OK] Synced GitHub Pages site to: {DOCS}")


if __name__ == "__main__":
    main()
