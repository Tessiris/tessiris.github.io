"""Build standalone Windows desktop executable: D:\\EncryptedVideoChat\\dist\\Tessiris\\Tessiris.exe"""

from pathlib import Path
import PyInstaller.__main__

ROOT = Path(__file__).resolve().parent


def main() -> None:
    icon_file = ROOT / "static" / "assets" / "tessiris.ico"
    args = [
        str(ROOT / "desktop_app.py"),
        "--name=Tessiris",
        "--noconfirm",
        "--clean",
        "--windowed",
        "--onedir",
        f"--add-data={ROOT / 'static'};static",
        "--collect-submodules=aiohttp",
        "--collect-submodules=cryptography",
        "--hidden-import=PySide6.QtWebEngineWidgets",
        "--hidden-import=PySide6.QtWebEngineCore",
        "--hidden-import=PySide6.QtWebChannel",
        "--hidden-import=PySide6.QtNetwork",
        "--exclude-module=matplotlib",
        "--exclude-module=numpy",
        "--exclude-module=PyQt6",
        "--exclude-module=tkinter",
        "--exclude-module=pytest",
    ]
    if icon_file.exists():
        args.append(f"--icon={icon_file}")

    print("[TESSIRIS BUILD] Starting PyInstaller build for Tessiris.exe with Logo #1 ...")
    PyInstaller.__main__.run(args)
    exe_path = ROOT / "dist" / "Tessiris" / "Tessiris.exe"
    print(f"[TESSIRIS BUILD] Done! Executable path: {exe_path}")


if __name__ == "__main__":
    main()
