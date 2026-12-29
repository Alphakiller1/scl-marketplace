"""Download the real league logos for SCL LeagueMark.

Source: ESPN's public logo CDN (nominative identification of the league a
play belongs to - not sponsorship or endorsement).

This supersedes `generate_league_marks.py`, which drew original sport icons
(a generic football ellipse, a basketball) in place of the actual marks. Those
icons remain only for the four sports below that have no single league logo.

Re-run after adding a sport in src/lib/constants.ts, then bump
LEAGUE_MARK_ASSET_VERSION in src/lib/mark-manifest.ts so caches refresh.

Requires network.
"""

from __future__ import annotations

import sys
import urllib.error
import urllib.request
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "public" / "marks" / "leagues"

ESPN = "https://a.espncdn.com"

# SCL sport key (lowercased filename) -> ESPN CDN path holding the real mark.
#
# NCAAF and NCAAB share the NCAA mark: ESPN publishes no separate per-division
# logo, and the NCAA roundel is what both sports are identified by.
SOURCES: dict[str, str] = {
    "nfl": f"{ESPN}/i/teamlogos/leagues/500/nfl.png",
    "nba": f"{ESPN}/i/teamlogos/leagues/500/nba.png",
    "mlb": f"{ESPN}/i/teamlogos/leagues/500/mlb.png",
    "nhl": f"{ESPN}/i/teamlogos/leagues/500/nhl.png",
    "wnba": f"{ESPN}/i/teamlogos/leagues/500/wnba.png",
    "soccer": f"{ESPN}/i/teamlogos/leagues/500/mls.png",
    "mma": f"{ESPN}/i/teamlogos/leagues/500/ufc.png",
    "ufl": f"{ESPN}/i/teamlogos/leagues/500/ufl.png",
    "pga": f"{ESPN}/i/teamlogos/leagues/500/pgatour.png",
    "ncaaf": f"{ESPN}/i/espn/misc_logos/500/ncaa.png",
    "ncaab": f"{ESPN}/i/espn/misc_logos/500/ncaa.png",
}

# Sports with no real league logo to fetch, and why. These keep the drawn
# sport icon from generate_league_marks.py, which is the honest answer:
#
#   BOXING  - not a league. WBC/WBA/IBF/WBO each have their own mark and no
#             one of them identifies the sport.
#   TENNIS  - not a league. ATP and WTA are separate tours.
#   CFL     - a real logo exists but ESPN's CDN does not carry it.
#   NASCAR  - likewise; ESPN serves only a generic steering-wheel sport icon.
NO_REAL_MARK = ("BOXING", "TENNIS", "CFL", "NASCAR")

UA = "SCL-Asset-Sync/1.0"


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    failed: list[str] = []
    for key, url in SOURCES.items():
        try:
            data = fetch(url)
        except (urllib.error.URLError, TimeoutError) as exc:
            print(f"FAIL {key}: {exc}")
            failed.append(key)
            continue
        # A 404 on this CDN returns a 1-byte body rather than an HTTP error.
        if len(data) < 1024 or not data.startswith(b"\x89PNG"):
            print(f"FAIL {key}: not a PNG ({len(data)} bytes) - {url}")
            failed.append(key)
            continue
        (OUT / f"{key}.png").write_bytes(data)
        print(f"  ok {key}.png  {len(data):,} bytes")

    print(f"\n{len(SOURCES) - len(failed)}/{len(SOURCES)} league marks written to {OUT}")
    print("No real league logo (drawn sport icon kept): " + ", ".join(NO_REAL_MARK))
    if failed:
        print("Failed: " + ", ".join(failed))
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
