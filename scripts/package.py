#!/usr/bin/env python3
"""Package Organizate into a clean Chrome Web Store .zip archive inside dist/."""
import json
import os
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST_DIR = os.path.join(ROOT, "dist")
INCLUDE_PATHS = ["manifest.json", "assets", "src"]
EXCLUDE_SUFFIXES = (".DS_Store", ".map", ".svg")


def main():
    with open(os.path.join(ROOT, "manifest.json"), "r", encoding="utf-8") as f:
        manifest = json.load(f)

    version = manifest.get("version", "1.0.0")
    os.makedirs(DIST_DIR, exist_ok=True)
    zip_path = os.path.join(DIST_DIR, f"organizate-v{version}.zip")

    file_count = 0
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for rel in INCLUDE_PATHS:
            full = os.path.join(ROOT, rel)
            if os.path.isfile(full):
                zf.write(full, rel)
                file_count += 1
            elif os.path.isdir(full):
                for dirpath, _, filenames in os.walk(full):
                    for name in sorted(filenames):
                        if name.endswith(EXCLUDE_SUFFIXES):
                            continue
                        abs_file = os.path.join(dirpath, name)
                        arc_name = os.path.relpath(abs_file, ROOT)
                        zf.write(abs_file, arc_name)
                        file_count += 1

    print(f"Created {zip_path} ({file_count} files)")


if __name__ == "__main__":
    main()
