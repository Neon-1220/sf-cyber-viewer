#!/usr/bin/env python3
"""Fetch latest prices and ~90-day daily OHLCV history via yfinance.

Reads:  scripts/watchlist.json
Writes: public/data/stocks.json
"""

from __future__ import annotations

import datetime
import json
import math
import sys
from pathlib import Path
from typing import Any

import yfinance as yf

JST = datetime.timezone(datetime.timedelta(hours=9))
ROOT_DIR = Path(__file__).resolve().parent.parent
WATCHLIST_PATH = ROOT_DIR / "scripts" / "watchlist.json"
OUTPUT_PATH = ROOT_DIR / "public" / "data" / "stocks.json"


def safe_float(value: Any, decimals: int = 2) -> float | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        num = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(num):
        return None
    return round(num, decimals)


def safe_int(value: Any) -> int:
    if value is None or isinstance(value, bool):
        return 0
    try:
        num = float(value)
    except (TypeError, ValueError):
        return 0
    if not math.isfinite(num):
        return 0
    return int(round(num))


def load_previous_map(path: Path) -> dict[str, dict[str, Any]]:
    if not path.exists():
        return {}
    try:
        raw = json.loads(path.read_text(encoding="utf-8"))
        items = raw.get("stocks", []) if isinstance(raw, dict) else []
        prev_map: dict[str, dict[str, Any]] = {}
        for item in items:
            if not isinstance(item, dict):
                continue
            symbol = str(item.get("symbol", "")).strip()
            ticker = str(item.get("ticker", "")).strip()
            if symbol:
                prev_map[symbol] = item
            if ticker:
                prev_map[ticker] = item
        return prev_map
    except Exception as exc:  # noqa: BLE001
        print(f"[WARN] Failed to load previous snapshot: {exc}", file=sys.stderr)
        return {}


def extract_metrics_from_info(ticker_obj: yf.Ticker, market: str) -> tuple[str, float | None, float | None]:
    currency = "JPY" if market == "JP" else "USD"
    per: float | None = None
    dividend_yield: float | None = None

    try:
        info = ticker_obj.info or {}
    except Exception as exc:  # noqa: BLE001
        print(f"[WARN] info fetch failed ({ticker_obj.ticker}): {exc}", file=sys.stderr)
        return currency, per, dividend_yield

    info_currency = str(info.get("currency") or "").strip().upper()
    if info_currency in ("USD", "JPY"):
        currency = info_currency

    raw_pe = info.get("forwardPE")
    if raw_pe is None:
        raw_pe = info.get("trailingPE")
    pe_val = safe_float(raw_pe, 2)
    if pe_val is not None and 0 < pe_val < 1000:
        per = pe_val

    # trailingAnnualDividendYield は小数表記 (例: 0.0218 -> 2.18%) のため 100 倍
    raw_trailing_div = safe_float(info.get("trailingAnnualDividendYield"), 6)
    if raw_trailing_div is not None and 0 <= raw_trailing_div <= 0.5:
        dividend_yield = round(raw_trailing_div * 100.0, 2)
    else:
        raw_div = safe_float(info.get("dividendYield"), 4)
        if raw_div is not None and 0 <= raw_div <= 50:
            # yfinance のバージョン差異に対応（0.05未満の小数は率表記と判断しやすいが
            # dividendYield は近年すでに % 表記のためそのまま丸める）
            dividend_yield = round(raw_div, 2)

    return currency, per, dividend_yield


def fetch_single_stock(entry: dict[str, Any], prev_map: dict[str, dict[str, Any]]) -> dict[str, Any] | None:
    symbol = str(entry.get("symbol") or "").strip()
    ticker = str(entry.get("ticker") or symbol).strip()
    market = "JP" if str(entry.get("market") or "").strip().upper() == "JP" else "US"
    name = str(entry.get("name") or ticker).strip()
    sector = str(entry.get("sector") or "その他").strip()
    weight = safe_float(entry.get("weight"), 1)
    weight_val = max(1, min(10, int(round(weight)))) if weight is not None else 5
    memo = str(entry.get("memo") or "").strip()

    if not symbol:
        print(f"[WARN] Skipping entry without symbol: {entry}", file=sys.stderr)
        return None

    try:
        ticker_obj = yf.Ticker(symbol)
        hist = ticker_obj.history(period="3mo", interval="1d", auto_adjust=False)

        if hist is None or hist.empty:
            raise ValueError("Empty history returned")

        history_records: list[dict[str, Any]] = []
        for idx, row in hist.iterrows():
            close_val = safe_float(row.get("Close"), 2)
            if close_val is None:
                continue
            open_val = safe_float(row.get("Open"), 2)
            high_val = safe_float(row.get("High"), 2)
            low_val = safe_float(row.get("Low"), 2)
            vol_val = safe_int(row.get("Volume"))

            date_str = idx.strftime("%Y-%m-%d")
            history_records.append(
                {
                    "time": date_str,
                    "open": open_val if open_val is not None else close_val,
                    "high": high_val if high_val is not None else close_val,
                    "low": low_val if low_val is not None else close_val,
                    "close": close_val,
                    "volume": vol_val,
                }
            )

        if not history_records:
            raise ValueError("No valid close prices in history")

        # 直近2営業日の終値から price と changePct を確実に算出
        latest_close = history_records[-1]["close"]
        if len(history_records) >= 2:
            prev_close = history_records[-2]["close"]
            change_pct = round(((latest_close - prev_close) / prev_close) * 100.0, 2) if prev_close else 0.0
        else:
            change_pct = 0.0

        currency, per, dividend_yield = extract_metrics_from_info(ticker_obj, market)

        print(f"[OK] {symbol} ({name}): {latest_close} {currency} ({change_pct:+.2f}%) [{len(history_records)}d]")
        return {
            "ticker": ticker,
            "symbol": symbol,
            "name": name,
            "market": market,
            "sector": sector,
            "price": latest_close,
            "currency": currency,
            "changePct": change_pct,
            "weight": weight_val,
            "per": per,
            "dividendYield": dividend_yield,
            "memo": memo,
            "history": history_records,
        }
    except Exception as exc:  # noqa: BLE001
        print(f"[ERROR] Failed to fetch {symbol}: {exc}", file=sys.stderr)
        prev = prev_map.get(symbol) or prev_map.get(ticker)
        if prev is not None:
            print(f"[FALLBACK] Carrying over previous snapshot for {symbol}", file=sys.stderr)
            carried = dict(prev)
            carried.update(
                {
                    "ticker": ticker,
                    "symbol": symbol,
                    "name": name,
                    "market": market,
                    "sector": sector,
                    "weight": weight_val,
                    "memo": memo,
                }
            )
            return carried
        return None


def main() -> int:
    if not WATCHLIST_PATH.exists():
        print(f"[FATAL] Watchlist not found: {WATCHLIST_PATH}", file=sys.stderr)
        return 1

    watchlist = json.loads(WATCHLIST_PATH.read_text(encoding="utf-8"))
    if not isinstance(watchlist, list) or not watchlist:
        print("[FATAL] Watchlist must be a non-empty JSON array.", file=sys.stderr)
        return 1

    prev_map = load_previous_map(OUTPUT_PATH)
    results: list[dict[str, Any]] = []

    for entry in watchlist:
        if not isinstance(entry, dict):
            continue
        item = fetch_single_stock(entry, prev_map)
        if item is not None:
            results.append(item)

    if not results:
        print("[FATAL] No stock records could be fetched. Keeping existing file untouched.", file=sys.stderr)
        return 1

    updated_at = datetime.datetime.now(JST).isoformat(timespec="seconds")
    payload = {
        "updatedAt": updated_at,
        "stocks": results,
    }

    OUTPUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[DONE] Wrote {len(results)}/{len(watchlist)} stocks to {OUTPUT_PATH} ({updated_at})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
