"""
TESSIRIS (by Quasar Labs) Desktop Executable Entrypoint
-------------------------------------------------------
Packaged via PyInstaller into `dist/Tessiris/Tessiris.exe` with Logo #1 `.ico`.
"""

from __future__ import annotations

import asyncio
import os
import socket
import sys
import threading
import time
import urllib.request

# Wine compatibility on Linux: Chromium's Windows sandbox layer requires disabling under Wine
if any(k in os.environ for k in ("WINEPREFIX", "WINELOADERNOEXEC", "WINEDLLOVERRIDES")):
    os.environ.setdefault("QTWEBENGINE_DISABLE_SANDBOX", "1")
    os.environ.setdefault("QTWEBENGINE_CHROMIUM_FLAGS", "--no-sandbox --disable-gpu-sandbox")

from aiohttp import web
from PySide6.QtCore import QUrl
from PySide6.QtGui import QIcon
from PySide6.QtWebEngineCore import QWebEnginePage, QWebEngineSettings
from PySide6.QtWebEngineWidgets import QWebEngineView
from PySide6.QtWidgets import QApplication, QMainWindow

from lattice.server import STATIC_DIR, create_app


def _find_free_port(preferred: int = 8000) -> int:
    for port in (preferred, 0):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind(("127.0.0.1", port))
                return s.getsockname()[1]
            except OSError:
                continue
    return 8080


class TessirisWebPage(QWebEnginePage):
    """Auto-grants WebRTC camera/microphone/screen-capture permissions inside the local app."""

    def __init__(self, parent=None) -> None:
        super().__init__(parent)
        self.featurePermissionRequested.connect(self._on_feature_requested)

    def _on_feature_requested(self, security_origin: QUrl, feature: QWebEnginePage.Feature) -> None:
        allowed = {
            QWebEnginePage.Feature.MediaAudioCapture,
            QWebEnginePage.Feature.MediaVideoCapture,
            QWebEnginePage.Feature.MediaAudioVideoCapture,
            QWebEnginePage.Feature.DesktopVideoCapture,
            QWebEnginePage.Feature.DesktopAudioVideoCapture,
            QWebEnginePage.Feature.Notifications,
        }
        policy = (
            QWebEnginePage.PermissionPolicy.PermissionGrantedByUser
            if feature in allowed
            else QWebEnginePage.PermissionPolicy.PermissionDeniedByUser
        )
        self.setFeaturePermission(security_origin, feature, policy)


def _start_embedded_relay(host: str, port: int) -> None:
    loop = asyncio.new_event_loop()
    asyncio.set_event_loop(loop)
    app = create_app()
    runner = web.AppRunner(app)
    loop.run_until_complete(runner.setup())
    site = web.TCPSite(runner, host, port)
    loop.run_until_complete(site.start())
    loop.run_forever()


def _wait_until_ready(url: str, timeout_sec: float = 15.0) -> None:
    deadline = time.monotonic() + timeout_sec
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(f"{url}/api/health", timeout=1.0) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.15)


def main() -> None:
    host = "127.0.0.1"
    port = _find_free_port(8000)
    url = f"http://{host}:{port}"

    server_thread = threading.Thread(target=_start_embedded_relay, args=(host, port), daemon=True)
    server_thread.start()
    _wait_until_ready(url)

    qt_app = QApplication(sys.argv)
    qt_app.setApplicationName("TESSIRIS — Quasar Labs")

    icon_path = STATIC_DIR / "assets" / "tessiris.ico"
    app_icon = QIcon(str(icon_path)) if icon_path.exists() else QIcon()
    if not app_icon.isNull():
        qt_app.setWindowIcon(app_icon)

    window = QMainWindow()
    window.setWindowTitle(f"TESSIRIS — Post-Quantum Communications | Quasar Labs")
    if not app_icon.isNull():
        window.setWindowIcon(app_icon)
    window.resize(1440, 900)

    view = QWebEngineView(window)
    page = TessirisWebPage(view)
    settings = page.settings()
    settings.setAttribute(QWebEngineSettings.WebAttribute.LocalContentCanAccessRemoteUrls, True)
    settings.setAttribute(QWebEngineSettings.WebAttribute.JavascriptCanAccessClipboard, True)
    settings.setAttribute(QWebEngineSettings.WebAttribute.PlaybackRequiresUserGesture, False)
    view.setPage(page)
    view.load(QUrl(url))

    window.setCentralWidget(view)
    window.show()
    sys.exit(qt_app.exec())


if __name__ == "__main__":
    main()
