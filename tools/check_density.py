#!/usr/bin/env python3
"""Run the mesh density load-dialog tests in the real app frame.

Run: uv run --no-project python tools/check_density.py
     uv run --no-project python tools/check_density.py --only 4,8,10
"""

import argparse
import sys

from browser import ensure_playwright, page_url, run_page, skip_or_fail


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--only", metavar="N,N,...", help="run only these test numbers")
    args = parser.parse_args()

    url = page_url("tests/density-test.html")
    if args.only:
        url = f"{url}?only={args.only}"

    ensure_playwright()
    result = run_page(url, 1500,
                      args=("--allow-file-access-from-files",))
    if result.skipped:
        return skip_or_fail(result.skipped)
    if result.log:
        print(result.log)
    if result.title == "PASS" and not result.errors:
        print("density check ok — all tests passed")
        return 0
    result.print_errors()
    print(f"FAIL: density test result: {result.title}"
          + (" (timed out)" if result.timed_out else ""))
    return 1


if __name__ == "__main__":
    sys.exit(main())