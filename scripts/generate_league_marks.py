"""Draw SCL sport icons for the sports that have no real league logo.

Every league with an actual mark uses it - see `sync_league_marks.py`,
which pulls the real logos. This covers only the remainder:

  BOXING, TENNIS - not leagues. WBC/WBA/IBF/WBO and ATP/WTA each have
                   their own mark and none identifies the sport.
  CFL, NASCAR    - a real logo exists but ESPN's CDN does not carry it.

Do not add a sport here that `sync_league_marks.py` can fetch: a drawn
football ellipse in place of the real shield is what this replaced.
"""

from __future__ import annotations

from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "public" / "marks" / "leagues"

MARKS: dict[str, tuple[str, str]] = {
    "cfl": (
        "#8b1538",
        """
  <ellipse cx="20" cy="16.5" rx="11.5" ry="7" fill="none" stroke="#fff" stroke-width="1.8"/>
  <path d="M20 10v13M16.5 16.5h7" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>
  <text x="20" y="36" text-anchor="middle" font-family="system-ui,Segoe UI,sans-serif" font-size="7" font-weight="700" fill="#fff">CFL</text>
""",
    ),
    "boxing": (
        "#5b2c6f",
        """
  <rect x="9" y="11" width="9" height="12" rx="4" fill="none" stroke="#fff" stroke-width="1.7"/>
  <rect x="22" y="11" width="9" height="12" rx="4" fill="none" stroke="#fff" stroke-width="1.7"/>
  <path d="M18 17h4" stroke="#fff" stroke-width="1.5" stroke-linecap="round"/>
  <text x="20" y="36" text-anchor="middle" font-family="system-ui,Segoe UI,sans-serif" font-size="6.5" font-weight="700" fill="#fff">BOX</text>
""",
    ),
    "nascar": (
        "#e10600",
        """
  <circle cx="12" cy="18" r="5" fill="none" stroke="#fff" stroke-width="1.6"/>
  <circle cx="28" cy="18" r="5" fill="none" stroke="#fff" stroke-width="1.6"/>
  <path d="M16.5 15h7l2 6H14.5z" fill="none" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/>
  <text x="20" y="36" text-anchor="middle" font-family="system-ui,Segoe UI,sans-serif" font-size="6.5" font-weight="700" fill="#fff">NAS</text>
""",
    ),
    "tennis": (
        "#2e7d32",
        """
  <circle cx="20" cy="17" r="10" fill="none" stroke="#fff" stroke-width="1.8"/>
  <path d="M12 11c5 2 9 6 11 12M17 8.5c3.5 4 6 9 7.5 14.5" fill="none" stroke="#fff" stroke-width="1.35" stroke-linecap="round"/>
  <text x="20" y="36" text-anchor="middle" font-family="system-ui,Segoe UI,sans-serif" font-size="6.5" font-weight="700" fill="#fff">TEN</text>
""",
    ),
}


def wrap(fill: str, body: str, label: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" '
        f'viewBox="0 0 40 40" role="img" aria-label="{label}">\n'
        f'  <rect width="40" height="40" rx="8" fill="{fill}"/>\n'
        f"  {body.strip()}\n"
        f"</svg>\n"
    )


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for key, (fill, body) in MARKS.items():
        path = OUT / f"{key}.svg"
        path.write_text(wrap(fill, body, key.upper()), encoding="utf-8", newline="\n")
        print(f"{path.name} {path.stat().st_size}")
    print(f"wrote {len(MARKS)} marks -> {OUT}")


if __name__ == "__main__":
    main()
