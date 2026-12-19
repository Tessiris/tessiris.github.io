"""
TESSIRIS (by Quasar Labs) — Post-Quantum Unified Communications Launcher
------------------------------------------------------------------------
Usage:
  python main.py                # Start local server on http://127.0.0.1:8000
  python main.py --open         # Start server and open in your browser
  python main.py --desktop      # Launch native PySide6 Qt6 Desktop App
  python main.py --port 8443    # Custom port
"""

from __future__ import annotations

import argparse
import threading
import webbrowser

from aiohttp import web

from lattice import __brand__, __protocol__, __vendor__, __version__
from lattice.server import create_app


def main() -> None:
    parser = argparse.ArgumentParser(description="TESSIRIS Post-Quantum Communications Server")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8000, help="Bind port (default: 8000)")
    parser.add_argument("--open", action="store_true", help="Open Tessiris in default browser")
    parser.add_argument("--desktop", action="store_true", help="Launch native PySide6 desktop app")
    args = parser.parse_args()

    if args.desktop:
        from desktop_app import main as run_desktop
        run_desktop()
        return

    url = f"http://{args.host}:{args.port}"
    print("=" * 74)
    print(f"  {__brand__} v{__version__} by {__vendor__} — Post-Quantum Unified Communications")
    print(f"  Protocol : {__protocol__}")
    print(f"  Relay    : {url}  (WebSocket: ws://{args.host}:{args.port}/ws)")
    print("  Mode     : Zero-Retention Relay (0 bytes stored, never sees plaintext)")
    print("=" * 74)

    if args.open:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()

    app = create_app()
    web.run_app(app, host=args.host, port=args.port)


if __name__ == "__main__":
    main()
