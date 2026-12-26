import os
import sys
import urllib.request

# --------------------
# chess piece downloader
# --------------------

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(BASE_DIR, "web", "assets", "pieces")
PIECES = [f"{c}{p}" for c in ("w", "b") for p in ("k", "q", "r", "b", "n", "p")]


def fetch_pieces(theme="bases", size="300", out_dir=OUT_DIR):
    os.makedirs(out_dir, exist_ok=True)
    for code in PIECES:
        url = f"https://images.chesscomfiles.com/chess-themes/pieces/{theme}/{size}/{code}.png"
        dst = os.path.join(out_dir, f"{code}.png")
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        try:
            with urllib.request.urlopen(req, timeout=15) as resp, open(dst, "wb") as out:
                out.write(resp.read())
            print(f"saved {dst}")
        except Exception as err:
            print(f"failed {code} ({err})")


if __name__ == "__main__":
    chosen_theme = sys.argv[1] if len(sys.argv) > 1 else "bases"
    chosen_size = sys.argv[2] if len(sys.argv) > 2 else "300"
    fetch_pieces(chosen_theme, chosen_size)
