#!/usr/bin/env python3
"""ニューブロック シミュレーターを、ヘッドレスのブラウザ経由で使う。

  newblock.py spec                          形式とパーツ一覧（/llms.txt）を表示
  newblock.py check model.yaml              検証結果を表示（問題があれば終了コード 1）
  newblock.py views model.yaml -o outdir    検証し、4方向の画像を outdir に保存
  newblock.py render model.yaml -o out.png --az 30 --el 20
  newblock.py url model.yaml                人に渡す URL を表示

標準ライブラリだけで動く。Chrome 系のブラウザが必要（場所は CHROME_PATH でも指定できる）。
"""
import argparse
import base64
import gzip
import html
import os
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request

SITE = os.environ.get("NEWBLOCK_SITE", "https://newblock-simulator.eiscue.workers.dev")

# 全体の形をつかむための標準の4方向（名前, 左右の角度, 上下の角度）。
# side の左右の角度は None で、外寸の長い辺が写る向きを views で選ぶ。
VIEWS = [("front-right", 30, 20), ("back-left", 210, 20), ("side", None, 5), ("top", 0, 75)]

CHROME_NAMES = [
    "google-chrome", "google-chrome-stable", "chromium", "chromium-browser",
    "microsoft-edge", "brave-browser", "chrome",
]
CHROME_PATHS = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
]


def find_chrome():
    candidates = [os.environ.get("CHROME_PATH")] + [shutil.which(n) for n in CHROME_NAMES] + CHROME_PATHS
    for path in candidates:
        if path and os.path.exists(path):
            return path
    sys.exit("Chrome 系のブラウザが見つからない。CHROME_PATH に実行ファイルの場所を指定する。")


def encode(path):
    """モデルの YAML を、URL に入れる形（gzip + base64url）にする。"""
    with open(path, "rb") as f:
        # mtime を固定して、同じ内容なら同じ URL になるようにする。
        return base64.urlsafe_b64encode(gzip.compress(f.read(), mtime=0)).decode().rstrip("=")


def chrome(args, url):
    with tempfile.TemporaryDirectory() as profile:
        command = [
            find_chrome(), "--headless=new", "--hide-scrollbars",
            # GPU のない環境でも 3D を描けるようにする。
            "--enable-unsafe-swiftshader", "--use-angle=swiftshader",
            "--virtual-time-budget=8000", f"--user-data-dir={profile}",
        ]
        if hasattr(os, "geteuid") and os.geteuid() == 0:
            command.append("--no-sandbox")
        return subprocess.run(command + args + [url], capture_output=True, text=True, timeout=120)


def check(model):
    result = chrome(["--dump-dom"], f"{SITE}/#view=report&model={encode(model)}")
    match = re.search(r'<pre id="report">(.*?)</pre>', result.stdout, re.S)
    if not match or not match.group(1).strip():
        sys.exit("検証結果を取得できなかった。\n" + result.stderr[-500:])
    report = html.unescape(match.group(1)).strip()
    print(report)
    return report


def side_azimuth(report):
    """真横の左右の角度。横（x）が奥行（z）以上なら正面（0）から、そうでなければ右（90）から見て、長い辺を写す。"""
    match = re.search(r"外寸 横([\d.]+) × 高さ[\d.]+ × 奥行([\d.]+)", report)
    if not match:
        return 90
    return 0 if float(match.group(1)) >= float(match.group(2)) else 90


def render(model, out, az, el, size):
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    url = f"{SITE}/#view=image&az={az}&el={el}&model={encode(model)}"
    result = chrome([f"--window-size={size.replace('x', ',')}", f"--screenshot={os.path.abspath(out)}"], url)
    if not os.path.exists(out):
        sys.exit("画像を保存できなかった。\n" + result.stderr[-500:])
    print(f"{out}（左右 {az}°、上下 {el}°）")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("spec")
    for name in ("check", "url", "views", "render"):
        p = sub.add_parser(name)
        p.add_argument("model")
        if name in ("views", "render"):
            p.add_argument("-o", "--out", required=True)
            p.add_argument("--size", default="1000x750")
        if name == "render":
            p.add_argument("--az", type=float, default=30)
            p.add_argument("--el", type=float, default=20)
    args = parser.parse_args()

    if args.command == "spec":
        # 既定の User-Agent（Python-urllib）は Cloudflare に拒否されるので、名乗りを変える。
        request = urllib.request.Request(f"{SITE}/llms.txt", headers={"User-Agent": "newblock-skill/0.1"})
        with urllib.request.urlopen(request, timeout=30) as response:
            print(response.read().decode())
    elif args.command == "url":
        print(f"{SITE}/#model={encode(args.model)}")
    elif args.command == "check":
        sys.exit(0 if "✗" not in check(args.model) else 1)
    elif args.command == "render":
        render(args.model, args.out, args.az, args.el, args.size)
    elif args.command == "views":
        report = check(args.model)
        side = side_azimuth(report)
        for name, az, el in VIEWS:
            render(args.model, os.path.join(args.out, f"{name}.png"), side if az is None else az, el, args.size)
        sys.exit(0 if "✗" not in report else 1)


if __name__ == "__main__":
    main()
