#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
台股波段逆勢與老大紀律個股戰情室 — 盤後自動運算與歷史回補腳本
最高鐵律：零幻想／無數據直說／絕不用舊數據假裝新數據。
- 交易日與行情以 FinMind 優先；若未設定 Token、額度不足或落後，自動切換證交所 (TWSE) / 櫃買中心 (TPEX) 官方資料。
- 自動歷史回補：若 history_cache.json 被清空或天數不足，自動補齊至少 60 日大盤指數（供 20MA 燈號判定）與近 10 日三大法人 T86/TPEx 投信紀錄（供投信連買 ≥ 3 天前三名篩選）。
- 若所有即時來源皆失敗，保留最後成功快照並明確標示 is_stale=True 與數據日期警告。
"""

from __future__ import annotations

import datetime as dt
import json
import math
import os
import re
import ssl
import tempfile
import time
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

try:
    import requests  # type: ignore
    import urllib3  # type: ignore

    urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
    HAS_REQUESTS = True
except ImportError:
    requests = None  # type: ignore
    HAS_REQUESTS = False

try:
    import numpy as np  # type: ignore
except ImportError:
    np = None  # type: ignore

try:
    import pandas as pd  # type: ignore
    import yfinance as yf  # type: ignore

    HAS_YFINANCE = True
except ImportError:
    pd = None  # type: ignore
    yf = None  # type: ignore
    HAS_YFINANCE = False

TZ_TAIPEI = dt.timezone(dt.timedelta(hours=8))
ROOT_DIR = Path(__file__).resolve().parent
RULES_CONFIG_PATH = ROOT_DIR / "rules_config.json"
WATCHLIST_PATH = ROOT_DIR / "watchlist.json"
CACHE_PATH = ROOT_DIR / "history_cache.json"
OUTPUT_ROOT_PATH = ROOT_DIR / "data.json"
OUTPUT_PUBLIC_PATH = ROOT_DIR / "public" / "data.json"

MAX_HISTORY_DAYS = 270
TRUST_BACKFILL_DAYS = 10
TRUST_KEEP_DAYS = 30
REQ_TIMEOUT = 25
REQ_RETRIES = 2


def _clean_json_value(value: Any) -> Any:
    if pd is not None and (value is pd.NA or value is pd.NaT):
        return None
    if isinstance(value, dict):
        cleaned: Dict[Any, Any] = {}
        for key, item in value.items():
            if isinstance(key, float) and not math.isfinite(key):
                raise ValueError("data.json dict key 不可為 NaN 或 Infinity")
            if np is not None and isinstance(key, np.floating) and not math.isfinite(float(key)):
                raise ValueError("data.json dict key 不可為 NaN 或 Infinity")
            cleaned[key] = _clean_json_value(item)
        return cleaned
    if isinstance(value, (list, tuple)):
        return [_clean_json_value(item) for item in value]
    if np is not None:
        if isinstance(value, np.bool_):
            return bool(value)
        if isinstance(value, np.integer):
            return int(value)
        if isinstance(value, np.floating):
            value = float(value)
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    return value


def _write_public_data_json(payload: Any) -> None:
    cleaned = _clean_json_value(payload)
    text = json.dumps(cleaned, ensure_ascii=False, indent=2, allow_nan=False)
    for path in (OUTPUT_ROOT_PATH, OUTPUT_PUBLIC_PATH):
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), prefix=f".{path.name}.", suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as tmp_file:
                tmp_file.write(text)
            os.replace(tmp_name, path)
        except BaseException:
            try:
                os.unlink(tmp_name)
            except OSError:
                pass
            raise


DEFAULT_RULES_CONFIG: Dict[str, Any] = {
    "version": 2,
    "regimes": {
        "green": {
            "label": "綠燈・偏多推進",
            "exposure_cap_min_pct": 60,
            "exposure_cap_max_pct": 80,
            "exposure_display": "60–80%",
            "single_risk_pct": 1.0,
            "tp1_r_multiple": 2.0,
            "trail_ma_label": "10MA",
            "trail_ma_key": "ma10",
            "breakeven_trigger_r": 1.5,
            "breakeven_stop_multiplier": 1.006,
            "breakeven_trigger_pct": 6.0,
            "max_holdings": 3,
            "pick_limit": 10,
            "allowed_modes": ["C", "D"],
            "disabled_modes": [],
        },
        "yellow": {
            "label": "黃燈・月線震盪",
            "exposure_cap_min_pct": 40,
            "exposure_cap_max_pct": 40,
            "exposure_display": "≤40%",
            "single_risk_pct": 0.8,
            "tp1_r_multiple": 2.0,
            "trail_ma_label": "10MA",
            "trail_ma_key": "ma10",
            "breakeven_trigger_r": 1.5,
            "breakeven_stop_multiplier": 1.006,
            "breakeven_trigger_pct": 6.0,
            "max_holdings": 3,
            "pick_limit": 10,
            "allowed_modes": ["C", "D"],
            "disabled_modes": [],
        },
        "red": {
            "label": "紅燈・停做空手等待",
            "exposure_cap_min_pct": 0,
            "exposure_cap_max_pct": 0,
            "exposure_display": "0%（空手等待）",
            "single_risk_pct": 0.5,
            "tp1_r_multiple": 2.0,
            "trail_ma_label": "10MA",
            "trail_ma_key": "ma10",
            "breakeven_trigger_r": 1.5,
            "breakeven_stop_multiplier": 1.006,
            "breakeven_trigger_pct": 6.0,
            "max_holdings": 0,
            "pick_limit": 0,
            "allowed_modes": [],
            "disabled_modes": ["C", "D", "B"],
        },
        "unknown": {
            "label": "資料不足・視同紅燈停做",
            "exposure_cap_min_pct": 0,
            "exposure_cap_max_pct": 0,
            "exposure_display": "0%（空手等待）",
            "single_risk_pct": 0.5,
            "tp1_r_multiple": 2.0,
            "trail_ma_label": "10MA",
            "trail_ma_key": "ma10",
            "breakeven_trigger_r": 1.5,
            "breakeven_stop_multiplier": 1.006,
            "breakeven_trigger_pct": 6.0,
            "max_holdings": 0,
            "pick_limit": 0,
            "allowed_modes": [],
            "disabled_modes": ["C", "D", "B"],
        },
    },
    "discipline": {
        "consec_buy_min_days": 3,
        "consec_buy_backup_min_days": 2,
        "watch_pool_display_limit": 10,
        "liquidity_top_n": 100,
        "upper_shadow_no_chase_pct": 35.0,
        "today_upper_shadow_no_chase_pct": 45.0,
        "breakeven_trigger_r": 1.5,
        "breakeven_stop_multiplier": 1.006,
        "enforce_day11_exit": False,
        "direct_next_day_entry": True,
    },
}


def load_rules_config() -> Dict[str, Any]:
    if RULES_CONFIG_PATH.exists():
        try:
            loaded = json.loads(RULES_CONFIG_PATH.read_text(encoding="utf-8"))
            if isinstance(loaded, dict) and isinstance(loaded.get("regimes"), dict):
                return loaded
        except Exception:
            pass
    return DEFAULT_RULES_CONFIG

# 15 個固定族群名單（不可事後任意更換分母）
FIXED_SECTORS: List[Dict[str, Any]] = [
    {"id": "third_gen_semi", "name": "第三代半導體", "tickers": ["2340", "3016", "3105", "3518", "3707", "4991", "6182", "6488", "8121"]},
    {"id": "thermal", "name": "散熱", "tickers": ["2421", "3017", "3324", "3653"]},
    {"id": "ai_server", "name": "AI 伺服器", "tickers": ["2301", "2308", "2317", "2357", "2376", "2382", "3231", "6669"]},
    {"id": "offshore_wind", "name": "離岸風電", "tickers": ["2013", "2031", "2208", "3708", "6806", "9958"]},
    {"id": "container_shipping", "name": "貨櫃航運", "tickers": ["2603", "2609", "2615"]},
    {"id": "cpo_silicon_photonics", "name": "矽光子 / CPO", "tickers": ["2330", "3081", "3163", "3363", "3450", "4977", "4979", "4991"]},
    {"id": "silicon_wafer", "name": "矽晶圓", "tickers": ["1560", "3016", "3532", "5483", "6182", "6488", "8028"]},
    {"id": "heavy_electric", "name": "重電四雄", "tickers": ["1503", "1513", "1514", "1519"]},
    {"id": "cybersecurity", "name": "資安", "tickers": ["2453", "2468", "2480", "3029", "3664", "6112", "6148", "6214", "6245", "6689", "6690", "6752", "6865", "7765"]},
    {"id": "advanced_packaging", "name": "先進封裝", "tickers": ["2330", "2449", "3131", "3374", "3680", "3711", "6187", "6239", "6515", "6640"]},
    {"id": "memory", "name": "記憶體", "tickers": ["2337", "2344", "2408", "2451", "3006", "3135", "3260", "4967", "4973", "5289", "5351", "6770", "8088", "8112", "8271", "8277", "8299"]},
    {"id": "pcb", "name": "PCB 供應鏈", "tickers": ["2313", "2368", "2383", "3037", "3189", "4958", "6213", "6274", "8046"]},
    {"id": "ccl", "name": "CCL 銅箔基板", "tickers": ["1303", "2383", "6213", "6274", "6672"]},
    {"id": "probe_card", "name": "探針卡", "tickers": ["3581", "6217", "6223", "6510", "6515", "6683", "7828", "8155"]},
    {"id": "abf", "name": "ABF 載板", "tickers": ["3037", "3189", "8046"]},
]

KNOWN_TPEX_TICKERS = {
    "1560", "3081", "3105", "3131", "3163", "3260", "3324", "3363", "3374",
    "3518", "3581", "3664", "3680", "3707", "4967", "4973", "4977", "4979",
    "4991", "5289", "5351", "5483", "6112", "6148", "6182", "6187", "6217",
    "6223", "6245", "6274", "6488", "6510", "6515", "6640", "6683", "6690",
    "6752", "6806", "6865", "7765", "7828", "8088", "8121", "8155", "8271",
    "8277", "8299",
}

DEFAULT_HEADERS = {
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
}

if HAS_REQUESTS:
    SESSION = requests.Session()
    SESSION.headers.update(DEFAULT_HEADERS)
else:
    SESSION = None

SSL_CTX = ssl._create_unverified_context()


def safe_float(val: Any) -> Optional[float]:
    if val is None:
        return None
    if isinstance(val, (int, float)):
        if math.isnan(val) or math.isinf(val):
            return None
        return float(val)
    s = str(val).strip().replace(",", "").replace("%", "").replace("+", "")
    if s in ("", "-", "--", "---", "N/A", "nan", "None", "null"):
        return None
    try:
        num = float(s)
        if math.isnan(num) or math.isinf(num):
            return None
        return num
    except ValueError:
        return None


def safe_int(val: Any) -> Optional[int]:
    f = safe_float(val)
    return int(round(f)) if f is not None else None


def mean_list(vals: List[float]) -> float:
    return sum(vals) / len(vals) if vals else 0.0


def percentile_list(vals: List[float], p: float) -> float:
    if not vals:
        return 0.0
    s = sorted(vals)
    k = (len(s) - 1) * (p / 100.0)
    f = math.floor(k)
    c = math.ceil(k)
    if f == c:
        return s[int(k)]
    return s[f] * (c - k) + s[c] * (k - f)


def roc_to_iso(roc_str: str) -> Optional[str]:
    s = str(roc_str).strip()
    if "/" in s:
        parts = s.split("/")
        if len(parts) == 3 and parts[0].isdigit():
            y = int(parts[0])
            if y < 1911:
                y += 1911
            return f"{y:04d}-{int(parts[1]):02d}-{int(parts[2]):02d}"
    if len(s) == 7 and s.isdigit():
        y = int(s[:3]) + 1911
        return f"{y:04d}-{s[3:5]}-{s[5:7]}"
    if len(s) == 8 and s.isdigit():
        return f"{s[:4]}-{s[4:6]}-{s[6:8]}"
    if len(s) == 10 and s[4] == "-" and s[7] == "-":
        return s
    return None


def http_get_json_ex(
    url: str,
    params: Optional[Dict[str, Any]] = None,
    timeout: int = REQ_TIMEOUT,
    retries: int = REQ_RETRIES,
) -> Tuple[int, Optional[Any], Optional[str]]:
    last_status = 0
    last_err: Optional[str] = None
    attempts = max(1, int(retries) + 1)

    for attempt in range(attempts):
        try:
            if HAS_REQUESTS and SESSION is not None:
                resp = SESSION.get(url, params=params, timeout=timeout, verify=False)
                last_status = int(resp.status_code)
                if last_status == 200:
                    try:
                        return 200, resp.json(), None
                    except Exception as je:
                        last_err = f"json_decode_error:{type(je).__name__}"
                else:
                    body_snip = (resp.text or "").strip().replace("\n", " ")[:220]
                    last_err = f"http_{last_status}:{body_snip}" if body_snip else f"http_{last_status}"
                    # 400/401/403/404 屬確定性回應，不重試
                    if last_status in (400, 401, 402, 403, 404):
                        return last_status, None, last_err
            else:
                full_url = url
                if params:
                    qs = urllib.parse.urlencode(params)
                    sep = "&" if "?" in url else "?"
                    full_url = f"{url}{sep}{qs}"
                req = urllib.request.Request(full_url, headers=DEFAULT_HEADERS)
                with urllib.request.urlopen(req, context=SSL_CTX, timeout=timeout) as r:
                    last_status = int(r.status)
                    raw = r.read().decode("utf-8", errors="ignore")
                    try:
                        return last_status, json.loads(raw), None
                    except Exception as je:
                        last_err = f"json_decode_error:{type(je).__name__}"
        except urllib.error.HTTPError as he:
            last_status = int(he.code)
            try:
                body_snip = he.read().decode("utf-8", errors="ignore").strip().replace("\n", " ")[:220]
            except Exception:
                body_snip = ""
            last_err = f"http_{last_status}:{body_snip}" if body_snip else f"http_{last_status}"
            if last_status in (400, 401, 402, 403, 404):
                return last_status, None, last_err
        except Exception as exc:
            last_status = 0
            last_err = f"{type(exc).__name__}:{str(exc)[:140]}"

        if attempt < attempts - 1:
            time.sleep(0.8 * (attempt + 1))

    return last_status, None, last_err


def http_get_json(
    url: str,
    params: Optional[Dict[str, Any]] = None,
    timeout: int = REQ_TIMEOUT,
    retries: int = REQ_RETRIES,
) -> Tuple[int, Optional[Any]]:
    status, data, _ = http_get_json_ex(url, params=params, timeout=timeout, retries=retries)
    return status, data


def get_json(
    url: str,
    params: Optional[Dict[str, Any]] = None,
    timeout: int = REQ_TIMEOUT,
    retries: int = REQ_RETRIES,
) -> Optional[Any]:
    status, data, _ = http_get_json_ex(url, params=params, timeout=timeout, retries=retries)
    return data if status == 200 else None


def load_watchlist() -> List[str]:
    if not WATCHLIST_PATH.exists():
        return []
    try:
        data = json.loads(WATCHLIST_PATH.read_text(encoding="utf-8"))
        tickers = data.get("tickers", []) if isinstance(data, dict) else []
        cleaned = []
        for t in tickers:
            code = str(t).strip().upper()
            if code and code not in cleaned:
                cleaned.append(code)
        return cleaned
    except Exception:
        return []


def load_cache() -> Dict[str, Any]:
    default = {
        "bars": {},
        "market_bars": {},
        "fundamentals": {},
        "names": {},
        "markets": {},
        "trust_history": {},
    }
    if not CACHE_PATH.exists():
        return default
    try:
        data = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            for k, v in default.items():
                data.setdefault(k, v)
            return data
    except Exception:
        pass
    return default


def save_cache(cache: Dict[str, Any]) -> None:
    CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


# ==============================================================================
# 1. 官方全市場資料與指數歷史抓取 (TWSE / TPEX)
# ==============================================================================

def _apply_twse_sign(sign_raw: Any, val: Optional[float]) -> Optional[float]:
    if val is None:
        return None
    s = str(sign_raw or "")
    if "X" in s or "x" in s:
        return None
    if "-" in s:
        return -abs(val)
    if "+" in s:
        return abs(val)
    return val


def _fetch_twse_rwd_mi_index() -> Tuple[Optional[str], Dict[str, Dict[str, Any]], Optional[Dict[str, Any]], Optional[str]]:
    url = "https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX"
    status, payload, err = http_get_json_ex(
        url,
        params={"type": "ALLBUT0999", "response": "json"},
        timeout=REQ_TIMEOUT,
        retries=REQ_RETRIES,
    )
    if status != 200 or not isinstance(payload, dict):
        return None, {}, None, err or f"twse_rwd_http_{status}"
    if payload.get("stat") != "OK":
        return None, {}, None, f"twse_rwd_stat:{payload.get('stat')}"

    trade_date = roc_to_iso(str(payload.get("date", "")))
    tables = payload.get("tables")
    if not isinstance(tables, list) or not tables:
        return trade_date, {}, None, "twse_rwd_empty_tables"

    # 1. 解析加權指數（價格指數表）
    twii_row_out: Optional[Dict[str, Any]] = None
    for tb in tables:
        fields = [str(f).strip() for f in (tb.get("fields") or [])]
        if "指數" in fields and "收盤指數" in fields:
            idx_name = fields.index("指數")
            idx_close = fields.index("收盤指數")
            idx_sign = fields.index("漲跌(+/-)") if "漲跌(+/-)" in fields else -1
            idx_pct = fields.index("漲跌百分比(%)") if "漲跌百分比(%)" in fields else -1
            for row in tb.get("data") or []:
                if len(row) > idx_close and "發行量加權股價指數" in str(row[idx_name]):
                    c = safe_float(row[idx_close])
                    pct = safe_float(row[idx_pct]) if (idx_pct >= 0 and len(row) > idx_pct) else None
                    if pct is not None and idx_sign >= 0 and len(row) > idx_sign:
                        pct = _apply_twse_sign(row[idx_sign], pct)
                    if c is not None:
                        twii_row_out = {"date": trade_date, "close": c, "change_pct": pct}
                    break
            if twii_row_out:
                break

    # 2. 解析全部個股收盤行情（不含權證、牛熊證）
    quotes_table = None
    for tb in tables:
        fields = [str(f).strip() for f in (tb.get("fields") or [])]
        if "證券代號" in fields and "收盤價" in fields and "成交股數" in fields:
            quotes_table = (fields, tb.get("data") or [])
            break

    if quotes_table is None:
        return trade_date, {}, twii_row_out, "twse_rwd_missing_quotes_table"

    fields, rows = quotes_table
    i_code = fields.index("證券代號")
    i_name = fields.index("證券名稱") if "證券名稱" in fields else -1
    i_vol = fields.index("成交股數")
    i_val = fields.index("成交金額") if "成交金額" in fields else -1
    i_open = fields.index("開盤價") if "開盤價" in fields else -1
    i_high = fields.index("最高價") if "最高價" in fields else -1
    i_low = fields.index("最低價") if "最低價" in fields else -1
    i_close = fields.index("收盤價")
    i_sign = fields.index("漲跌(+/-)") if "漲跌(+/-)" in fields else -1
    i_diff = fields.index("漲跌價差") if "漲跌價差" in fields else -1

    res: Dict[str, Dict[str, Any]] = {}
    for row in rows:
        if len(row) <= i_close:
            continue
        code = str(row[i_code]).strip()
        if not code:
            continue
        close = safe_float(row[i_close])
        vol = safe_float(row[i_vol])
        if close is None or vol is None:
            continue
        open_p = safe_float(row[i_open]) if (i_open >= 0 and len(row) > i_open) else None
        high = safe_float(row[i_high]) if (i_high >= 0 and len(row) > i_high) else None
        low = safe_float(row[i_low]) if (i_low >= 0 and len(row) > i_low) else None
        val = safe_float(row[i_val]) if (i_val >= 0 and len(row) > i_val) else None
        diff_raw = safe_float(row[i_diff]) if (i_diff >= 0 and len(row) > i_diff) else None
        sign_raw = row[i_sign] if (i_sign >= 0 and len(row) > i_sign) else ""
        chg = _apply_twse_sign(sign_raw, diff_raw)
        name = str(row[i_name]).strip() if (i_name >= 0 and len(row) > i_name) else ""
        res[code] = {
            "date": trade_date,
            "name": name,
            "market": "TWSE",
            "open": open_p if open_p is not None else close,
            "high": high if high is not None else close,
            "low": low if low is not None else close,
            "close": close,
            "volume": vol,
            "value": val if val is not None else close * vol,
            "change": chg,
        }
    return trade_date, res, twii_row_out, (None if res else "twse_rwd_zero_rows")


def _fetch_twse_openapi_stock_day_all() -> Tuple[Optional[str], Dict[str, Dict[str, Any]], Optional[str]]:
    res: Dict[str, Dict[str, Any]] = {}
    trade_date: Optional[str] = None
    status, data, err = http_get_json_ex(
        "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL",
        timeout=REQ_TIMEOUT,
        retries=REQ_RETRIES,
    )
    if status != 200 or not isinstance(data, list) or len(data) == 0:
        return None, {}, err or f"twse_openapi_http_{status}"
    for row in data:
        code = str(row.get("Code", "")).strip()
        if not code:
            continue
        d_iso = roc_to_iso(str(row.get("Date", ""))) or trade_date
        if d_iso:
            trade_date = d_iso
        close = safe_float(row.get("ClosingPrice"))
        open_p = safe_float(row.get("OpeningPrice"))
        high = safe_float(row.get("HighestPrice"))
        low = safe_float(row.get("LowestPrice"))
        vol = safe_float(row.get("TradeVolume"))
        val = safe_float(row.get("TradeValue"))
        chg = safe_float(row.get("Change"))
        name = str(row.get("Name", "")).strip()
        if close is not None and vol is not None:
            res[code] = {
                "date": d_iso,
                "name": name,
                "market": "TWSE",
                "open": open_p if open_p is not None else close,
                "high": high if high is not None else close,
                "low": low if low is not None else close,
                "close": close,
                "volume": vol,
                "value": val if val is not None else close * vol,
                "change": chg,
            }
    return trade_date, res, (None if res else "twse_openapi_zero_rows")


def fetch_twse_daily_all() -> Tuple[Optional[str], Dict[str, Dict[str, Any]], Optional[Dict[str, Any]], Dict[str, Any]]:
    """優先抓證交所官方 RWD MI_INDEX (ALLBUT0999)，失敗才降級 OpenAPI STOCK_DAY_ALL；日期較舊絕不覆蓋較新日期。"""
    rwd_date, rwd_quotes, twii_rwd, rwd_err = _fetch_twse_rwd_mi_index()
    if rwd_quotes and rwd_date:
        return rwd_date, rwd_quotes, twii_rwd, {
            "endpoint": "twse_rwd_mi_index",
            "trade_date": rwd_date,
            "error": None,
        }

    oa_date, oa_quotes, oa_err = _fetch_twse_openapi_stock_day_all()
    if oa_quotes and oa_date:
        # 若 RWD 雖部分缺失但有更新日期且足夠資料，不讓較舊 OpenAPI 蓋掉
        if rwd_quotes and rwd_date and oa_date < rwd_date:
            return rwd_date, rwd_quotes, twii_rwd, {
                "endpoint": "twse_rwd_mi_index",
                "trade_date": rwd_date,
                "error": rwd_err,
            }
        return oa_date, oa_quotes, twii_rwd, {
            "endpoint": "twse_openapi_stock_day_all_fallback",
            "trade_date": oa_date,
            "error": f"rwd_failed:{rwd_err}" if rwd_err else None,
        }

    combined_err = "; ".join([e for e in (rwd_err, oa_err) if e]) or "twse_all_endpoints_failed"
    return None, {}, twii_rwd, {
        "endpoint": "unavailable",
        "trade_date": None,
        "error": combined_err,
    }


def _fetch_tpex_openapi_mainboard_quotes() -> Tuple[Optional[str], Dict[str, Dict[str, Any]], Optional[str]]:
    """櫃買官方輕量 OpenAPI tpex_mainboard_quotes（僅普通股/ETF 約 350KB，不含大量權證）。"""
    res: Dict[str, Dict[str, Any]] = {}
    trade_date: Optional[str] = None
    status, data, err = http_get_json_ex(
        "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes",
        timeout=REQ_TIMEOUT,
        retries=REQ_RETRIES,
    )
    if status != 200 or not isinstance(data, list) or len(data) == 0:
        return None, {}, err or f"tpex_mainboard_quotes_http_{status}"
    for row in data:
        code = str(row.get("SecuritiesCompanyCode", "")).strip()
        if not code:
            continue
        d_iso = roc_to_iso(str(row.get("Date", ""))) or trade_date
        if d_iso:
            trade_date = d_iso
        close = safe_float(row.get("Close"))
        open_p = safe_float(row.get("Open"))
        high = safe_float(row.get("High"))
        low = safe_float(row.get("Low"))
        vol = safe_float(row.get("TradingShares"))
        val = safe_float(row.get("TransactionAmount"))
        chg = safe_float(row.get("Change"))
        name = str(row.get("CompanyName", "")).strip()
        if close is not None and vol is not None:
            res[code] = {
                "date": d_iso,
                "name": name,
                "market": "TPEX",
                "open": open_p if open_p is not None else close,
                "high": high if high is not None else close,
                "low": low if low is not None else close,
                "close": close,
                "volume": vol,
                "value": val if val is not None else close * vol,
                "change": chg,
            }
    return trade_date, res, (None if res else "tpex_mainboard_quotes_zero_rows")


def _fetch_tpex_web_stk_wn1430() -> Tuple[Optional[str], Dict[str, Dict[str, Any]], Optional[str]]:
    """櫃買官網超輕量 JSON stk_wn1430_result.php?l=zh-tw&o=json&se=EW（約 140KB，不含權證）。"""
    status, payload, err = http_get_json_ex(
        "https://www.tpex.org.tw/web/stock/aftertrading/otc_quotes_no1430/stk_wn1430_result.php",
        params={"l": "zh-tw", "o": "json", "se": "EW"},
        timeout=REQ_TIMEOUT,
        retries=REQ_RETRIES,
    )
    if status != 200 or not isinstance(payload, dict):
        return None, {}, err or f"tpex_wn1430_http_{status}"

    tables = payload.get("tables")
    if not isinstance(tables, list) or not tables:
        return None, {}, "tpex_wn1430_empty_tables"

    tb = tables[0]
    trade_date = roc_to_iso(str(tb.get("date") or payload.get("date") or ""))
    fields = [str(f).strip() for f in (tb.get("fields") or [])]
    rows = tb.get("data") or []
    if not fields or not rows:
        return trade_date, {}, "tpex_wn1430_zero_rows"

    def find_col(candidates: List[str], fallback_idx: int) -> int:
        for cand in candidates:
            for idx, f in enumerate(fields):
                if cand == f or cand in f:
                    return idx
        return fallback_idx

    i_code = find_col(["代號"], 0)
    i_name = find_col(["名稱"], 1)
    i_close = find_col(["收盤"], 2)
    i_chg = find_col(["漲跌"], 3)
    i_open = find_col(["開盤"], 4)
    i_high = find_col(["最高"], 5)
    i_low = find_col(["最低"], 6)
    i_vol = find_col(["成交股數"], 7)
    i_val = find_col(["成交金額"], 8)

    res: Dict[str, Dict[str, Any]] = {}
    for row in rows:
        if len(row) <= max(i_code, i_close, i_vol):
            continue
        code = str(row[i_code]).strip()
        if not code:
            continue
        close = safe_float(row[i_close])
        vol = safe_float(row[i_vol])
        if close is None or vol is None:
            continue
        open_p = safe_float(row[i_open]) if len(row) > i_open else None
        high = safe_float(row[i_high]) if len(row) > i_high else None
        low = safe_float(row[i_low]) if len(row) > i_low else None
        val = safe_float(row[i_val]) if len(row) > i_val else None
        chg = safe_float(row[i_chg]) if len(row) > i_chg else None
        name = str(row[i_name]).strip() if len(row) > i_name else ""
        res[code] = {
            "date": trade_date,
            "name": name,
            "market": "TPEX",
            "open": open_p if open_p is not None else close,
            "high": high if high is not None else close,
            "low": low if low is not None else close,
            "close": close,
            "volume": vol,
            "value": val if val is not None else close * vol,
            "change": chg,
        }
    return trade_date, res, (None if res else "tpex_wn1430_zero_valid_rows")


def fetch_tpex_daily_all(prefer_min_date: Optional[str] = None) -> Tuple[Optional[str], Dict[str, Dict[str, Any]], Dict[str, Any]]:
    """優先使用櫃買輕量 OpenAPI tpex_mainboard_quotes，失敗或日期落後則自動切超輕量 stk_wn1430_result.php；停用易逾時的 tpex_mainboard_daily_close_quotes。"""
    p_date, p_quotes, p_err = _fetch_tpex_openapi_mainboard_quotes()
    if p_quotes and p_date and (not prefer_min_date or p_date >= prefer_min_date):
        return p_date, p_quotes, {
            "endpoint": "tpex_mainboard_quotes",
            "trade_date": p_date,
            "error": None,
        }

    w_date, w_quotes, w_err = _fetch_tpex_web_stk_wn1430()
    if w_quotes and w_date:
        # 若主端點有資料且日期比備援新，絕不讓較舊備援覆蓋
        if p_quotes and p_date and p_date > w_date:
            return p_date, p_quotes, {
                "endpoint": "tpex_mainboard_quotes",
                "trade_date": p_date,
                "error": None,
            }
        return w_date, w_quotes, {
            "endpoint": "tpex_web_stk_wn1430",
            "trade_date": w_date,
            "error": f"primary_fallback:{p_err}" if p_err else None,
        }

    if p_quotes and p_date:
        return p_date, p_quotes, {
            "endpoint": "tpex_mainboard_quotes",
            "trade_date": p_date,
            "error": f"lagging_or_fallback_err:{w_err}" if w_err else None,
        }

    combined_err = "; ".join([e for e in (p_err, w_err) if e]) or "tpex_all_light_endpoints_failed"
    return None, {}, {
        "endpoint": "unavailable",
        "trade_date": None,
        "error": combined_err,
    }


def fetch_twse_tpex_indices(rwd_twii: Optional[Dict[str, Any]] = None) -> Dict[str, Optional[Dict[str, Any]]]:
    out: Dict[str, Optional[Dict[str, Any]]] = {"TWII": rwd_twii, "TWOII": None}

    if out["TWII"] is None:
        twse_idx = get_json("https://openapi.twse.com.tw/v1/exchangeReport/MI_INDEX")
        if isinstance(twse_idx, list):
            for row in twse_idx:
                if "發行量加權股價指數" in str(row.get("指數", "")):
                    c = safe_float(row.get("收盤指數"))
                    d = roc_to_iso(str(row.get("日期", "")))
                    pct = safe_float(row.get("漲跌百分比"))
                    if c is not None:
                        out["TWII"] = {"date": d, "close": c, "change_pct": pct}
                        break

    tpex_idx = get_json("https://www.tpex.org.tw/openapi/v1/tpex_index")
    if isinstance(tpex_idx, list) and len(tpex_idx) > 0:
        row = tpex_idx[-1]
        c = safe_float(row.get("Close"))
        chg = safe_float(row.get("Change"))
        d = roc_to_iso(str(row.get("Date", "")))
        if c is not None:
            prev_c = (c - chg) if chg is not None else None
            pct = round((chg / prev_c) * 100.0, 2) if (chg is not None and prev_c) else None
            out["TWOII"] = {"date": d, "close": c, "change_pct": pct, "history": tpex_idx}
    return out


def fetch_twse_official_taiex_history(ref_date: dt.date, months: int = 4) -> List[List[Any]]:
    """從證交所官方 TAIEX/MI_5MINS_HIST 回補近 N 個月加權指數日收盤 OHLC（保證至少 60 交易日）"""
    by_date: Dict[str, List[Any]] = {}
    y, m = ref_date.year, ref_date.month
    for i in range(months):
        mm = m - i
        yy = y
        while mm <= 0:
            mm += 12
            yy -= 1
        ym_str = f"{yy:04d}{mm:02d}01"
        payload = get_json(
            "https://www.twse.com.tw/rwd/zh/TAIEX/MI_5MINS_HIST",
            params={"response": "json", "date": ym_str},
        )
        if isinstance(payload, dict) and payload.get("stat") == "OK":
            for r in payload.get("data", []):
                if len(r) < 5:
                    continue
                d_iso = roc_to_iso(str(r[0]))
                o = safe_float(r[1])
                h = safe_float(r[2])
                l = safe_float(r[3])
                c = safe_float(r[4])
                if d_iso and c is not None and c > 0:
                    by_date[d_iso] = [
                        d_iso,
                        round(o if o is not None else c, 2),
                        round(h if h is not None else c, 2),
                        round(l if l is not None else c, 2),
                        round(c, 2),
                        0,
                        0,
                    ]
        time.sleep(0.25)
    return [by_date[k] for k in sorted(by_date.keys())][-MAX_HISTORY_DAYS:]


def fetch_twse_official_stock_history(
    stock_no: str, ref_date: dt.date, months: int = 4
) -> List[List[Any]]:
    """從證交所官方 STOCK_DAY 回補指定個股/ETF（如 0050）近 N 個月日收盤 OHLC"""
    by_date: Dict[str, List[Any]] = {}
    y, m = ref_date.year, ref_date.month
    for i in range(months):
        mm = m - i
        yy = y
        while mm <= 0:
            mm += 12
            yy -= 1
        ym_str = f"{yy:04d}{mm:02d}01"
        payload = get_json(
            "https://www.twse.com.tw/rwd/zh/afterTrading/STOCK_DAY",
            params={"response": "json", "date": ym_str, "stockNo": stock_no},
        )
        if isinstance(payload, dict) and payload.get("stat") == "OK":
            for r in payload.get("data", []):
                if len(r) < 7:
                    continue
                d_iso = roc_to_iso(str(r[0]))
                vol = safe_float(r[1]) or 0.0
                val = safe_float(r[2]) or 0.0
                o = safe_float(r[3])
                h = safe_float(r[4])
                l = safe_float(r[5])
                c = safe_float(r[6])
                if d_iso and c is not None and c > 0:
                    by_date[d_iso] = [
                        d_iso,
                        round(o if o is not None else c, 2),
                        round(h if h is not None else c, 2),
                        round(l if l is not None else c, 2),
                        round(c, 2),
                        int(round(vol)),
                        round(val, 0),
                    ]
        time.sleep(0.15)
    return [by_date[k] for k in sorted(by_date.keys())][-MAX_HISTORY_DAYS:]


def fetch_tpex_official_stock_history(
    stock_no: str, ref_date: dt.date, months: int = 2
) -> List[List[Any]]:
    """從櫃買中心官方 tradingStock 回補上櫃個股近 N 個月日收盤 OHLCV"""
    by_date: Dict[str, List[Any]] = {}
    y, m = ref_date.year, ref_date.month
    for i in range(months):
        mm = m - i
        yy = y
        while mm <= 0:
            mm += 12
            yy -= 1
        ym_str = f"{yy:04d}/{mm:02d}/01"
        payload = get_json(
            "https://www.tpex.org.tw/www/zh-tw/afterTrading/tradingStock",
            params={"date": ym_str, "code": stock_no, "response": "json"},
        )
        if isinstance(payload, dict) and payload.get("stat") == "ok":
            tables = payload.get("tables", [])
            rows = tables[0].get("data", []) if tables and isinstance(tables[0], dict) else []
            for r in rows:
                if len(r) < 7:
                    continue
                d_iso = roc_to_iso(str(r[0]))
                vol_lots = safe_float(r[1]) or 0.0
                val_k = safe_float(r[2]) or 0.0
                o = safe_float(r[3])
                h = safe_float(r[4])
                l = safe_float(r[5])
                c = safe_float(r[6])
                if d_iso and c is not None and c > 0:
                    by_date[d_iso] = [
                        d_iso,
                        round(o if o is not None else c, 2),
                        round(h if h is not None else c, 2),
                        round(l if l is not None else c, 2),
                        round(c, 2),
                        int(round(vol_lots * 1000.0)),
                        round(val_k * 1000.0, 0),
                    ]
        time.sleep(0.15)
    return [by_date[k] for k in sorted(by_date.keys())][-MAX_HISTORY_DAYS:]


def select_liquidity_top_n(
    twse_quotes: Dict[str, Dict[str, Any]],
    tpex_quotes: Dict[str, Dict[str, Any]],
    top_n: int = 100,
) -> List[str]:
    """從上市櫃全市場日行情依成交金額由高到低篩出前 N 檔 4 碼普通股（排除 ETF/權證/TDR）"""
    ranked: List[Tuple[float, str]] = []
    seen: set[str] = set()
    for quotes in (twse_quotes, tpex_quotes):
        for code, q in quotes.items():
            if code in seen:
                continue
            if not re.fullmatch(r"[1-9]\d{3}", code):
                continue
            if code.startswith("91"):
                continue
            val = safe_float(q.get("value")) or 0.0
            close = safe_float(q.get("close")) or 0.0
            if val > 0 and close > 0:
                seen.add(code)
                ranked.append((val, code))
    ranked.sort(key=lambda x: x[0], reverse=True)
    return [code for _, code in ranked[:top_n]]



def fetch_official_market_summary(twse_quotes: Dict[str, Any], tpex_quotes: Dict[str, Any]) -> Dict[str, Any]:
    summary: Dict[str, Any] = {
        "twse_up": None, "twse_flat": None, "twse_down": None,
        "tpex_up": None, "tpex_flat": None, "tpex_down": None,
        "foreign_net_billion": None, "trust_net_billion": None, "dealer_net_billion": None,
        "twse_margin_billion": None, "twse_margin_chg_billion": None,
        "tpex_margin_billion": None, "tpex_margin_chg_billion": None,
        "taifex_foreign_net_oi": None, "vix": None,
    }

    def count_breadth(quotes: Dict[str, Any]) -> Tuple[int, int, int]:
        u = f = d = 0
        for code, q in quotes.items():
            if len(code) == 4 and code.isdigit() and not code.startswith("00"):
                chg = q.get("change")
                if chg is None:
                    continue
                if chg > 0:
                    u += 1
                elif chg < 0:
                    d += 1
                else:
                    f += 1
        return u, f, d

    if twse_quotes:
        summary["twse_up"], summary["twse_flat"], summary["twse_down"] = count_breadth(twse_quotes)
    if tpex_quotes:
        summary["tpex_up"], summary["tpex_flat"], summary["tpex_down"] = count_breadth(tpex_quotes)

    bfi = get_json("https://www.twse.com.tw/rwd/zh/fund/BFI82U?response=json")
    if isinstance(bfi, dict) and bfi.get("stat") == "OK":
        f_net = t_net = d_net = 0.0
        found = False
        for r in bfi.get("data", []):
            name = str(r[0]) if len(r) > 3 else ""
            diff = safe_float(r[3])
            if diff is None:
                continue
            if "外資及陸資(不含外資自營商)" in name:
                f_net += diff / 1e8
                found = True
            elif "投信" in name:
                t_net += diff / 1e8
                found = True
            elif "自營商" in name:
                d_net += diff / 1e8
                found = True
        if found:
            summary["foreign_net_billion"] = round(f_net, 2)
            summary["trust_net_billion"] = round(t_net, 2)
            summary["dealer_net_billion"] = round(d_net, 2)

    marg = get_json("https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?selectType=MS&response=json")
    if isinstance(marg, dict) and marg.get("stat") == "OK":
        for tb in marg.get("tables", []):
            for r in tb.get("data", []):
                if len(r) >= 6 and "融資金額" in str(r[0]):
                    prev_m = safe_float(r[4])
                    curr_m = safe_float(r[5])
                    if curr_m is not None:
                        summary["twse_margin_billion"] = round(curr_m / 1e5, 2)
                        if prev_m is not None:
                            summary["twse_margin_chg_billion"] = round((curr_m - prev_m) / 1e5, 2)

    tpex_3i = get_json("https://www.tpex.org.tw/openapi/v1/tpex_3insti_summary")
    if isinstance(tpex_3i, list) and len(tpex_3i) > 0:
        for row in tpex_3i:
            inv = str(row.get("Investor", ""))
            net_val = safe_float(row.get("Net"))
            if net_val is None:
                continue
            if "外資及陸資合計" in inv:
                summary["foreign_net_billion"] = round((summary["foreign_net_billion"] or 0.0) + net_val / 1e8, 2)
            elif "投信" in inv:
                summary["trust_net_billion"] = round((summary["trust_net_billion"] or 0.0) + net_val / 1e8, 2)
            elif "自營商合計" in inv:
                summary["dealer_net_billion"] = round((summary["dealer_net_billion"] or 0.0) + net_val / 1e8, 2)

    return summary


def fetch_official_stock_metadata(target_tickers: List[str]) -> Dict[str, Dict[str, Any]]:
    meta: Dict[str, Dict[str, Any]] = {
        t: {
            "capital_billion": None,
            "is_small_cap": None,
            "monthly_rev_yoy": None,
            "monthly_rev_period": None,
            "is_disposition": None,
            "is_attention": None,
            "inst_foreign_net": None,
            "inst_trust_net": None,
            "inst_total_net": None,
            "margin_balance": None,
            "margin_chg": None,
        }
        for t in target_tickers
    }
    target_set = set(target_tickers)

    for url in [
        "https://openapi.twse.com.tw/v1/opendata/t187ap03_L",
        "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O",
    ]:
        rows = get_json(url)
        if isinstance(rows, list):
            for r in rows:
                code = str(r.get("公司代號") or r.get("SecuritiesCompanyCode") or "").strip()
                if code in target_set:
                    cap = safe_float(r.get("實收資本額"))
                    if cap is not None:
                        cap_b = round(cap / 1e8, 2)
                        meta[code]["capital_billion"] = cap_b
                        meta[code]["is_small_cap"] = cap_b <= 50.0

    for url in [
        "https://openapi.twse.com.tw/v1/opendata/t187ap05_L",
        "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap05_O",
    ]:
        rows = get_json(url)
        if isinstance(rows, list):
            for r in rows:
                code = str(r.get("公司代號") or r.get("SecuritiesCompanyCode") or "").strip()
                if code in target_set:
                    yoy = safe_float(r.get("去年同月增減(%)"))
                    period = str(r.get("資料年月") or "").strip()
                    if yoy is not None:
                        meta[code]["monthly_rev_yoy"] = round(yoy, 2)
                        meta[code]["monthly_rev_period"] = period or None

    punish_codes = set()
    notice_codes = set()
    twse_punish = get_json("https://openapi.twse.com.tw/v1/announcement/punish")
    if isinstance(twse_punish, list):
        for r in twse_punish:
            code = str(r.get("Code", "")).strip()
            if code:
                punish_codes.add(code)
    twse_notice = get_json("https://openapi.twse.com.tw/v1/announcement/notice")
    if isinstance(twse_notice, list):
        for r in twse_notice:
            code = str(r.get("Code", "")).strip()
            if code:
                notice_codes.add(code)
    tpex_punish = get_json("https://www.tpex.org.tw/openapi/v1/tpex_disposal_information")
    if isinstance(tpex_punish, list):
        for r in tpex_punish:
            code = str(r.get("SecuritiesCompanyCode", "")).strip()
            if code:
                punish_codes.add(code)
    tpex_notice = get_json("https://www.tpex.org.tw/openapi/v1/tpex_trading_warning_information")
    if isinstance(tpex_notice, list):
        for r in tpex_notice:
            code = str(r.get("SecuritiesCompanyCode", "")).strip()
            if code:
                notice_codes.add(code)

    if twse_punish is not None or tpex_punish is not None:
        for t in target_set:
            meta[t]["is_disposition"] = t in punish_codes
    if twse_notice is not None or tpex_notice is not None:
        for t in target_set:
            meta[t]["is_attention"] = t in notice_codes

    t86 = get_json("https://www.twse.com.tw/rwd/zh/fund/T86?selectType=ALLBUT0999&response=json")
    if isinstance(t86, dict) and t86.get("stat") == "OK":
        for r in t86.get("data", []):
            code = str(r[0]).strip() if len(r) > 10 else ""
            if code in target_set:
                f_sh = safe_float(r[4])
                t_sh = safe_float(r[10])
                tot_sh = safe_float(r[-1])
                if f_sh is not None:
                    meta[code]["inst_foreign_net"] = round(f_sh / 1000.0, 1)
                if t_sh is not None:
                    meta[code]["inst_trust_net"] = round(t_sh / 1000.0, 1)
                if tot_sh is not None:
                    meta[code]["inst_total_net"] = round(tot_sh / 1000.0, 1)

    tpex_inst = get_json("https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading")
    if isinstance(tpex_inst, list):
        for r in tpex_inst:
            code = str(r.get("SecuritiesCompanyCode", "")).strip()
            if code in target_set:
                f_sh = safe_float(
                    r.get("ForeignInvestorsInclude MainlandAreaInvestors-Difference")
                    or r.get("ForeignInvestorsIncludeMainlandAreaInvestors-Difference")
                    or r.get("Foreign Investors include Mainland Area Investors (Foreign Dealers excluded)-Difference")
                )
                t_sh = safe_float(r.get("SecuritiesInvestmentTrustCompanies-Difference"))
                tot_sh = safe_float(r.get("TotalDifference"))
                if f_sh is not None:
                    meta[code]["inst_foreign_net"] = round(f_sh / 1000.0, 1)
                if t_sh is not None:
                    meta[code]["inst_trust_net"] = round(t_sh / 1000.0, 1)
                if tot_sh is not None:
                    meta[code]["inst_total_net"] = round(tot_sh / 1000.0, 1)

    tpex_mg = get_json("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_margin_balance")
    if isinstance(tpex_mg, list):
        for r in tpex_mg:
            code = str(r.get("SecuritiesCompanyCode", "")).strip()
            if code in target_set:
                bal = safe_int(r.get("MarginPurchaseBalance"))
                prev_bal = safe_int(r.get("MarginPurchaseBalancePreviousDay"))
                if bal is not None:
                    meta[code]["margin_balance"] = bal
                    if prev_bal is not None:
                        meta[code]["margin_chg"] = bal - prev_bal

    return meta


def fetch_official_insti_for_date(
    date_iso: str, target_set: set[str]
) -> Dict[str, List[float]]:
    """從證交所 T86 與櫃買中心 dailyTrade 抓取指定交易日的個股法人買賣超（張數）：
    回傳 {code: [外資不含自營張數, 投信張數, 三大法人合計張數]}
    """
    day_insti: Dict[str, List[float]] = {}
    ymd_compact = date_iso.replace("-", "")
    ymd_slash = date_iso.replace("-", "/")

    # 1. 上市 TWSE T86: r[4]=外陸資(不含外資自營商), r[10]=投信, r[-1]=三大法人合計
    t86 = get_json(
        "https://www.twse.com.tw/rwd/zh/fund/T86",
        params={"response": "json", "date": ymd_compact, "selectType": "ALLBUT0999"},
    )
    if isinstance(t86, dict) and t86.get("stat") == "OK":
        for r in t86.get("data", []):
            if len(r) <= 10:
                continue
            code = str(r[0]).strip()
            if code in target_set:
                f_sh = safe_float(r[4]) or 0.0
                t_sh = safe_float(r[10]) or 0.0
                tot_sh = safe_float(r[-1]) or 0.0
                day_insti[code] = [
                    round(f_sh / 1000.0, 1),
                    round(t_sh / 1000.0, 1),
                    round(tot_sh / 1000.0, 1),
                ]

    # 2. 上櫃 TPEX dailyTrade: r[4]=外資及陸資(不含外資自營商), r[13]=投信, r[23]=三大法人合計
    tpex_d = get_json(
        "https://www.tpex.org.tw/www/zh-tw/insti/dailyTrade",
        params={"type": "Daily", "sect": "EW", "date": ymd_slash, "response": "json"},
    )
    if isinstance(tpex_d, dict) and isinstance(tpex_d.get("tables"), list) and tpex_d["tables"]:
        rows = tpex_d["tables"][0].get("data", [])
        for r in rows:
            if len(r) < 24:
                continue
            code = str(r[0]).strip()
            if code in target_set:
                f_sh = safe_float(r[4]) or 0.0
                t_sh = safe_float(r[13]) or 0.0
                tot_sh = safe_float(r[23]) or 0.0
                day_insti[code] = [
                    round(f_sh / 1000.0, 1),
                    round(t_sh / 1000.0, 1),
                    round(tot_sh / 1000.0, 1),
                ]

    return day_insti


# ==============================================================================
# 2. yfinance 歷史 K 棒補齊 (未還原收盤價)
# ==============================================================================

def fetch_yf_history(symbol: str, period: str = "420d") -> List[List[Any]]:
    if not HAS_YFINANCE or yf is None or pd is None:
        return []
    try:
        df = yf.download(symbol, period=period, interval="1d", auto_adjust=False, progress=False, threads=False)
        if df is None or df.empty:
            return []
        if isinstance(df.columns, pd.MultiIndex):
            df.columns = [c[0] for c in df.columns]
        rows: List[List[Any]] = []
        for idx, r in df.iterrows():
            c = safe_float(r.get("Close"))
            o = safe_float(r.get("Open"))
            h = safe_float(r.get("High"))
            l = safe_float(r.get("Low"))
            v = safe_float(r.get("Volume"))
            if c is None or v is None:
                continue
            d_str = idx.strftime("%Y-%m-%d")
            rows.append([
                d_str,
                round(o if o is not None else c, 2),
                round(h if h is not None else c, 2),
                round(l if l is not None else c, 2),
                round(c, 2),
                int(round(v)),
                round(c * v, 0),
            ])
        return rows[-MAX_HISTORY_DAYS:]
    except Exception:
        return []


def merge_bar(existing: List[List[Any]], bar: Dict[str, Any]) -> List[List[Any]]:
    d = bar.get("date")
    if not d:
        return existing
    new_row = [
        d,
        round(bar["open"], 2),
        round(bar["high"], 2),
        round(bar["low"], 2),
        round(bar["close"], 2),
        int(round(bar["volume"])),
        round(bar["value"], 0),
    ]
    by_date = {row[0]: row for row in existing}
    by_date[d] = new_row
    merged = [by_date[k] for k in sorted(by_date.keys())]
    return merged[-MAX_HISTORY_DAYS:]


def merge_bars_batch(existing: List[List[Any]], incoming: List[List[Any]]) -> List[List[Any]]:
    by_date = {row[0]: row for row in incoming if row and row[0]}
    for row in existing:
        if row and row[0]:
            # 若既有列只有收盤價（開高低相同且量=0），允許較完整的新 OHLC 覆蓋
            prev = by_date.get(row[0])
            if prev is None or (row[5] and not prev[5]):
                by_date[row[0]] = row
    return [by_date[k] for k in sorted(by_date.keys())][-MAX_HISTORY_DAYS:]


# ==============================================================================
# 3. FinMind API (優先取行情、大盤歷史、投信多日歷史與籌碼/季報)
# ==============================================================================

class FinMindClient:
    BASE_URL = "https://api.finmindtrade.com/api/v4/data"

    def __init__(self, token: Optional[str]) -> None:
        self.token = (token or "").strip()
        self.status = "no_token" if not self.token else "ok"
        self.requests_made = 0
        self.quota_exhausted = False
        self.all_market_blocked = False
        self.daily_error: Optional[str] = "no_token" if not self.token else None
        self.probe_date: Optional[str] = None

    def query(
        self,
        dataset: str,
        data_id: str,
        start_date: str,
        end_date: Optional[str] = None,
    ) -> Optional[List[Dict[str, Any]]]:
        if not self.token or self.quota_exhausted:
            return None
        # 免費方案不支援無 data_id 的全市場單日查詢，偵測後不再浪費額度重試
        if not data_id and self.all_market_blocked:
            return None
        self.requests_made += 1
        params: Dict[str, Any] = {
            "dataset": dataset,
            "start_date": start_date,
            "token": self.token,
        }
        if data_id:
            params["data_id"] = data_id
        if end_date:
            params["end_date"] = end_date
        status, payload, err_text = http_get_json_ex(self.BASE_URL, params=params, retries=1)
        if status in (402, 429):
            self.quota_exhausted = True
            self.status = "quota_exhausted"
            if not data_id and not self.daily_error:
                self.daily_error = "quota_exhausted"
            return None
        if status == 400:
            err_lower = (err_text or "").lower()
            if not data_id:
                if "level is free" in err_lower or "sponsor" in err_lower or "update your user level" in err_lower:
                    self.all_market_blocked = True
                    self.daily_error = "free_tier_requires_data_id"
                else:
                    self.daily_error = (err_text or "http_400")[:140]
            return None
        if status != 200 or not isinstance(payload, dict):
            if not data_id and not self.daily_error:
                self.daily_error = (err_text or f"http_{status}")[:140]
            return None
        msg = str(payload.get("msg", "")).lower()
        if "limit" in msg or "quota" in msg or "upper" in msg:
            self.quota_exhausted = True
            self.status = "quota_exhausted"
            return None
        if not data_id and ("level is free" in msg or "sponsor" in msg or "update your user level" in msg):
            self.all_market_blocked = True
            self.daily_error = "free_tier_requires_data_id"
            return None
        data = payload.get("data")
        return data if isinstance(data, list) else None


def fetch_finmind_daily_all(
    fm: FinMindClient, tickers: List[str], now_tpe: dt.datetime
) -> Tuple[Optional[str], Dict[str, Dict[str, Any]]]:
    if not fm.token:
        fm.daily_error = "no_token"
        return None, {}
    probe_start = (now_tpe.date() - dt.timedelta(days=10)).isoformat()
    probe_rows = fm.query("TaiwanStockPrice", "2330", probe_start)
    if not probe_rows:
        if not fm.daily_error:
            fm.daily_error = "probe_2330_empty"
        return None, {}
    valid_dates = [
        str(r.get("date", ""))
        for r in probe_rows
        if str(r.get("date", "")) and (safe_float(r.get("close")) or 0) > 0
    ]
    if not valid_dates:
        if not fm.daily_error:
            fm.daily_error = "probe_2330_no_valid_date"
        return None, {}
    finmind_date = max(valid_dates)
    fm.probe_date = finmind_date

    rows = fm.query("TaiwanStockPrice", "", finmind_date, end_date=finmind_date)
    if not rows:
        if fm.daily_error == "free_tier_requires_data_id":
            print(f"FinMind 單股探測 2330 最新日={finmind_date}；全市場單日查詢為免費方案限制（需指定 data_id），改用官方 TWSE/TPEX 行情")
        elif not fm.daily_error:
            fm.daily_error = "all_market_empty_response"
        return None, {}
    wanted = set(tickers)
    res: Dict[str, Dict[str, Any]] = {}
    for row in rows:
        code = str(row.get("stock_id", "")).strip()
        if code not in wanted or str(row.get("date", "")) != finmind_date:
            continue
        close = safe_float(row.get("close"))
        vol = safe_float(row.get("Trading_Volume"))
        if close is None or close <= 0 or vol is None:
            continue
        open_p = safe_float(row.get("open"))
        high = safe_float(row.get("max"))
        low = safe_float(row.get("min"))
        val = safe_float(row.get("Trading_money"))
        res[code] = {
            "date": finmind_date,
            "name": "",
            "market": "",
            "open": open_p if open_p and open_p > 0 else close,
            "high": high if high and high > 0 else close,
            "low": low if low and low > 0 else close,
            "close": close,
            "volume": vol,
            "value": val if val is not None else close * vol,
            "change": safe_float(row.get("spread")),
        }
    if len(res) < max(1, len(tickers) // 2):
        fm.daily_error = f"low_coverage:{len(res)}/{len(tickers)}"
        print(f"FinMind {finmind_date} 僅覆蓋 {len(res)}/{len(tickers)} 檔，退回官方資料")
        return None, {}
    fm.daily_error = None
    return finmind_date, res


def fetch_finmind_taiex_history(fm: FinMindClient, ref_date: dt.date) -> List[List[Any]]:
    if not fm.token or fm.quota_exhausted:
        return []
    start_d = (ref_date - dt.timedelta(days=160)).isoformat()
    rows = fm.query("TaiwanStockPrice", "TAIEX", start_d)
    if not rows:
        return []
    out: List[List[Any]] = []
    for r in rows:
        d = str(r.get("date", "")).strip()
        c = safe_float(r.get("close"))
        if not d or c is None or c <= 0:
            continue
        o = safe_float(r.get("open")) or c
        h = safe_float(r.get("max")) or c
        l = safe_float(r.get("min")) or c
        v = safe_float(r.get("Trading_Volume")) or 0.0
        val = safe_float(r.get("Trading_money")) or 0.0
        out.append([d, round(o, 2), round(h, 2), round(l, 2), round(c, 2), int(round(v)), round(val, 0)])
    return sorted(out, key=lambda x: x[0])[-MAX_HISTORY_DAYS:]


def fetch_finmind_stock_history(
    fm: FinMindClient, stock_no: str, ref_date: dt.date
) -> List[List[Any]]:
    if not fm.token or fm.quota_exhausted:
        return []
    start_d = (ref_date - dt.timedelta(days=160)).isoformat()
    rows = fm.query("TaiwanStockPrice", stock_no, start_d)
    if not rows:
        return []
    out: List[List[Any]] = []
    for r in rows:
        d = str(r.get("date", "")).strip()
        c = safe_float(r.get("close"))
        if not d or c is None or c <= 0:
            continue
        o = safe_float(r.get("open")) or c
        h = safe_float(r.get("max")) or c
        l = safe_float(r.get("min")) or c
        v = safe_float(r.get("Trading_Volume")) or 0.0
        val = safe_float(r.get("Trading_money")) or 0.0
        out.append([d, round(o, 2), round(h, 2), round(l, 2), round(c, 2), int(round(v)), round(val, 0)])
    return sorted(out, key=lambda x: x[0])[-MAX_HISTORY_DAYS:]


def fetch_finmind_insti_for_date(
    fm: FinMindClient, date_iso: str, target_set: set[str]
) -> Dict[str, List[float]]:
    """從 FinMind 取得單日全市場法人買賣超（張數）：[外資不含自營, 投信, 三大法人合計]"""
    if not fm.token or fm.quota_exhausted:
        return {}
    rows = fm.query("TaiwanStockInstitutionalInvestorsBuySell", "", date_iso, end_date=date_iso)
    if not rows:
        return {}
    acc: Dict[str, List[float]] = {}
    for r in rows:
        code = str(r.get("stock_id", "")).strip()
        if code not in target_set:
            continue
        nm = str(r.get("name", ""))
        net_lots = ((safe_float(r.get("buy")) or 0.0) - (safe_float(r.get("sell")) or 0.0)) / 1000.0
        cur = acc.setdefault(code, [0.0, 0.0, 0.0])
        if nm == "Foreign_Investor":
            cur[0] += net_lots
        elif "Investment_Trust" in nm:
            cur[1] += net_lots
        cur[2] += net_lots
    return {k: [round(v[0], 1), round(v[1], 1), round(v[2], 1)] for k, v in acc.items()}


def backfill_insti_history(
    fm: FinMindClient,
    cache: Dict[str, Any],
    all_tickers: List[str],
    trading_dates: List[str],
    meta_map: Dict[str, Dict[str, Any]],
    today_iso: str,
) -> Tuple[Dict[str, Dict[str, List[float]]], Dict[str, Dict[str, float]]]:
    """確保 insti_history 至少擁有近 10 個交易日三大法人明細（[外資不含自營, 投信, 三法人合計]），
    並同步維持 trust_history 相容欄位。FinMind 優先，失敗自動切證交所 T86 + 櫃買 dailyTrade。
    """
    insti_hist: Dict[str, Dict[str, List[float]]] = cache.setdefault("insti_history", {})
    trust_hist: Dict[str, Dict[str, float]] = cache.setdefault("trust_history", {})
    target_set = set(all_tickers)

    candidate_dates = [d for d in trading_dates if d <= today_iso][-TRUST_BACKFILL_DAYS:]
    if today_iso not in candidate_dates:
        candidate_dates.append(today_iso)
        candidate_dates = sorted(set(candidate_dates))[-TRUST_BACKFILL_DAYS:]

    # 先把當日官方 meta_map 的三大法人數寫入今日備援
    today_meta_insti: Dict[str, List[float]] = {}
    for t in all_tickers:
        m = meta_map.get(t, {})
        if m.get("inst_foreign_net") is not None or m.get("inst_trust_net") is not None or m.get("inst_total_net") is not None:
            today_meta_insti[t] = [
                float(m.get("inst_foreign_net") or 0.0),
                float(m.get("inst_trust_net") or 0.0),
                float(m.get("inst_total_net") or 0.0),
            ]
    if today_meta_insti and len(insti_hist.get(today_iso, {})) < len(today_meta_insti):
        existing_today = dict(insti_hist.get(today_iso, {}))
        existing_today.update(today_meta_insti)
        insti_hist[today_iso] = existing_today

    backfilled_count = 0
    for d_iso in candidate_dates:
        existing_day = insti_hist.get(d_iso, {})
        covered = sum(1 for t in target_set if t in existing_day)
        # 已有足夠 target_set 覆蓋率且非最新一天時跳過；擴大股票池時會自動觸發補抓
        if covered >= max(20, int(len(target_set) * 0.78)) and d_iso != today_iso:
            continue
        if d_iso == today_iso and covered >= max(40, int(len(target_set) * 0.85)):
            continue

        day_insti: Dict[str, List[float]] = {}
        # 優先 1：FinMind（全市場單日 1 次呼叫）
        if fm.token and not fm.quota_exhausted:
            day_insti = fetch_finmind_insti_for_date(fm, d_iso, target_set)

        # 優先 2：證交所 T86 + 櫃買 dailyTrade 官方回補
        if len(day_insti) < 10:
            official_insti = fetch_official_insti_for_date(d_iso, target_set)
            if official_insti:
                merged = dict(day_insti)
                merged.update(official_insti)
                day_insti = merged
            time.sleep(0.35)

        if day_insti:
            merged_day = dict(existing_day)
            merged_day.update(day_insti)
            insti_hist[d_iso] = merged_day
            trust_hist[d_iso] = {c: v[1] for c, v in merged_day.items()}
            backfilled_count += 1

    # 確保 trust_history 與 insti_history 同步，且僅保留最近 TRUST_KEEP_DAYS 個有效交易日
    valid_days = sorted([d for d, m in insti_hist.items() if isinstance(m, dict) and len(m) > 0])
    keep_set = set(valid_days[-TRUST_KEEP_DAYS:])
    cache["insti_history"] = {d: insti_hist[d] for d in sorted(keep_set)}
    cache["trust_history"] = {
        d: {c: float(vals[1]) for c, vals in cache["insti_history"][d].items() if isinstance(vals, list) and len(vals) >= 2}
        for d in sorted(keep_set)
    }
    print(f"三大法人多日歷史回補完成：本次補齊 {backfilled_count} 日，累積 {len(cache['insti_history'])} 個交易日")
    return cache["insti_history"], cache["trust_history"]


def enrich_with_finmind(
    fm: FinMindClient,
    tickers: List[str],
    cache: Dict[str, Any],
    meta: Dict[str, Dict[str, Any]],
    today_iso: str,
) -> Dict[str, Dict[str, Any]]:
    fm_data: Dict[str, Dict[str, Any]] = {
        t: {
            "broker_diff_1d": None,
            "broker_diff_5d": None,
            "chip_concentration_5d": None,
            "gross_margin_pct": None,
            "operating_margin_pct": None,
            "fin_quarter": None,
            "finmind_note": "未設定 FINMIND_TOKEN，已由官方資料備援" if not fm.token else "API 無資料，請改手動核對",
        }
        for t in tickers
    }

    if not fm.token:
        return fm_data

    start_chip = (dt.date.fromisoformat(today_iso) - dt.timedelta(days=14)).isoformat()
    start_fin = (dt.date.fromisoformat(today_iso) - dt.timedelta(days=200)).isoformat()
    current_quarter_tag = f"{today_iso[:4]}-Q{(int(today_iso[5:7]) - 1) // 3 + 1}"
    fund_cache = cache.setdefault("fundamentals", {})

    for t in tickers:
        if fm.quota_exhausted:
            fm_data[t]["finmind_note"] = "FinMind API 額度已耗盡，已自動切官方備援"
            continue

        cached_f = fund_cache.get(t)
        if cached_f and cached_f.get("checked_quarter") == current_quarter_tag:
            fm_data[t]["gross_margin_pct"] = cached_f.get("gross_margin_pct")
            fm_data[t]["operating_margin_pct"] = cached_f.get("operating_margin_pct")
            fm_data[t]["fin_quarter"] = cached_f.get("fin_quarter")
        else:
            fin_rows = fm.query("TaiwanStockFinancialStatements", t, start_fin)
            if fin_rows:
                by_date: Dict[str, Dict[str, float]] = {}
                for row in fin_rows:
                    d = str(row.get("date", ""))
                    tp = str(row.get("type", ""))
                    val = safe_float(row.get("value"))
                    if d and val is not None:
                        by_date.setdefault(d, {})[tp] = val
                if by_date:
                    latest_d = max(by_date.keys())
                    items = by_date[latest_d]
                    rev = items.get("Revenue")
                    gp = items.get("GrossProfit")
                    op = items.get("OperatingIncome")
                    gm = round(gp / rev * 100.0, 2) if rev and gp is not None and rev != 0 else None
                    om = round(op / rev * 100.0, 2) if rev and op is not None and rev != 0 else None
                    fm_data[t]["gross_margin_pct"] = gm
                    fm_data[t]["operating_margin_pct"] = om
                    fm_data[t]["fin_quarter"] = latest_d[:7]
                    fund_cache[t] = {
                        "checked_quarter": current_quarter_tag,
                        "gross_margin_pct": gm,
                        "operating_margin_pct": om,
                        "fin_quarter": latest_d[:7],
                    }

        if meta[t]["inst_total_net"] is None and not fm.quota_exhausted:
            inst_rows = fm.query("TaiwanStockInstitutionalInvestorsBuySell", t, start_chip)
            if inst_rows:
                latest_d = max(str(r.get("date", "")) for r in inst_rows)
                day_rows = [r for r in inst_rows if r.get("date") == latest_d]
                f_n = t_n = tot_n = 0.0
                for r in day_rows:
                    net = (safe_float(r.get("buy")) or 0.0) - (safe_float(r.get("sell")) or 0.0)
                    nm = str(r.get("name", ""))
                    if "Foreign" in nm:
                        f_n += net / 1000.0
                    elif "Investment_Trust" in nm:
                        t_n += net / 1000.0
                    tot_n += net / 1000.0
                meta[t]["inst_foreign_net"] = round(f_n, 1)
                meta[t]["inst_trust_net"] = round(t_n, 1)
                meta[t]["inst_total_net"] = round(tot_n, 1)

        if meta[t]["margin_balance"] is None and not fm.quota_exhausted:
            mg_rows = fm.query("TaiwanStockMarginPurchaseShortSale", t, start_chip)
            if mg_rows:
                mg_rows = sorted(mg_rows, key=lambda x: str(x.get("date", "")))
                last_mg = mg_rows[-1]
                bal = safe_float(last_mg.get("MarginPurchaseTodayBalance"))
                prev_bal = safe_float(last_mg.get("MarginPurchaseYesterdayBalance"))
                if bal is not None:
                    meta[t]["margin_balance"] = int(round(bal))
                    if prev_bal is not None:
                        meta[t]["margin_chg"] = int(round(bal - prev_bal))

        if fm_data[t]["gross_margin_pct"] is not None:
            fm_data[t]["finmind_note"] = "季報已取得"

        time.sleep(0.03)

    return fm_data


# ==============================================================================
# 4. 日線技術指標、EMA5、結構停損、上影線率、投信連買與大盤燈號運算
# ==============================================================================

def calc_sma_block(closes: List[float], period: int) -> Dict[str, Any]:
    n = len(closes)
    if n < period:
        return {
            "period": period,
            "value": None,
            "pos": None,
            "dist_pct": None,
            "dir_5d": None,
            "deduct_tomorrow": None,
            "deduct_5d_min": None,
            "deduct_5d_max": None,
            "insufficient_days": n,
        }
    curr_ma = mean_list(closes[-period:])
    curr_close = closes[-1]
    dist_pct = (curr_close - curr_ma) / curr_ma * 100.0 if curr_ma != 0 else 0.0
    pos = "above" if curr_close >= curr_ma else "below"

    dir_5d: Optional[str] = None
    if n >= period + 4:
        prev_ma = mean_list(closes[-period - 4:-4])
        slope_pct = (curr_ma - prev_ma) / prev_ma * 100.0 if prev_ma != 0 else 0.0
        if slope_pct > 0.15:
            dir_5d = "up"
        elif slope_pct < -0.15:
            dir_5d = "down"
        else:
            dir_5d = "flat"

    deduct_tomorrow = closes[-period]
    future_deduct_window = closes[-period:][:5]
    deduct_5d_min = min(future_deduct_window) if future_deduct_window else None
    deduct_5d_max = max(future_deduct_window) if future_deduct_window else None

    return {
        "period": period,
        "value": round(curr_ma, 2),
        "pos": pos,
        "dist_pct": round(dist_pct, 2),
        "dir_5d": dir_5d,
        "deduct_tomorrow": round(deduct_tomorrow, 2),
        "deduct_5d_min": round(deduct_5d_min, 2) if deduct_5d_min is not None else None,
        "deduct_5d_max": round(deduct_5d_max, 2) if deduct_5d_max is not None else None,
        "insufficient_days": None,
    }


def calc_ema(closes: List[float], period: int) -> Optional[float]:
    if len(closes) < period:
        return None
    window = closes[-max(period * 6, period):]
    k = 2.0 / (period + 1.0)
    ema = mean_list(window[:period])
    for price in window[period:]:
        ema = price * k + ema * (1.0 - k)
    return round(ema, 2)


def determine_stage_and_resistance(
    close: float,
    mas: Dict[int, Dict[str, Any]],
    mid_period: int,
    atr14_pct: Optional[float],
) -> Tuple[Optional[str], Optional[Dict[str, Any]]]:
    ma5 = mas[5]
    ma10 = mas[10]
    ma20 = mas[20]
    mamid = mas[mid_period]
    ma120 = mas[120]
    ma240 = mas[240]

    if ma20["value"] is None or ma5["value"] is None:
        return None, None

    overhead_candidates = []
    for p in [10, 20, mid_period, 120, 240]:
        m = mas[p]
        if m["value"] is not None and m["value"] > close:
            space_pct = (m["value"] - close) / close * 100.0
            overhead_candidates.append({
                "period": p,
                "label": f"MA{p}",
                "value": m["value"],
                "dir_5d": m["dir_5d"],
                "space_pct": round(space_pct, 2),
                "space_in_atr": round(space_pct / atr14_pct, 2) if atr14_pct and atr14_pct > 0 else None,
            })
    first_res = min(overhead_candidates, key=lambda x: x["value"]) if overhead_candidates else None

    c_above_5 = close >= ma5["value"]
    c_above_10 = ma10["value"] is not None and close >= ma10["value"]
    c_above_20 = close >= ma20["value"]
    c_above_mid = mamid["value"] is not None and close >= mamid["value"]
    c_above_120 = ma120["value"] is None or close >= ma120["value"]
    c_above_240 = ma240["value"] is None or close >= ma240["value"]

    ma20_up = ma20["dir_5d"] == "up"
    ma20_down = ma20["dir_5d"] == "down"
    mid_up = mamid["value"] is not None and mamid["dir_5d"] == "up"
    mid_down = mamid["value"] is not None and mamid["dir_5d"] == "down"

    if (
        c_above_5 and c_above_10 and c_above_20 and c_above_mid and c_above_120 and c_above_240
        and ma5["value"] >= (ma10["value"] or 0) >= ma20["value"] >= (mamid["value"] or 0)
        and ma20_up
    ):
        stage = "階段 VI（全面多頭修復）"
    elif c_above_20 and c_above_mid and ma20["value"] >= (mamid["value"] or 0) and ma20_up and (mid_up or mamid["dir_5d"] == "flat"):
        stage = "階段 V（中期多頭確立）"
    elif c_above_20 and ma20_up and (not c_above_mid or mid_down):
        stage = "階段 IV（波段修復挑戰中期線）"
    elif c_above_20:
        stage = "階段 III（築底收斂站上月線）"
    elif c_above_5 or c_above_10:
        stage = "階段 II（初步止跌反彈）"
    elif not c_above_20 and (ma20_down or (mamid["value"] is not None and ma20["value"] < mamid["value"])):
        stage = "階段 I（跌勢空頭結構）"
    else:
        stage = "階段 II（初步止跌反彈）"

    return stage, first_res


def compute_insti_streaks(
    code: str,
    bars_by_date: Dict[str, float],
    latest_close: float,
    insti_history: Dict[str, Dict[str, List[float]]],
    sorted_insti_dates: List[str],
) -> Dict[str, Any]:
    """依真實多日三大法人歷史計算 Mode C（雙共振）、Mode D（三法人合計）、Mode B（純外資不含自營）與投信連買天數與金額（百萬）"""
    hist_days = len(sorted_insti_dates)
    if hist_days == 0 or latest_close <= 0:
        return {
            "insti_history_days": 0,
            "trust_consec_buy_days": None,
            "trust_net_buy_million": None,
            "trust_consec_buy_million": None,
            "foreign_consec_buy_days": None,
            "foreign_net_buy_million": None,
            "foreign_consec_buy_million": None,
            "dual_consec_buy_days": None,
            "dual_net_buy_million": None,
            "dual_consec_buy_million": None,
            "inst_total_consec_buy_days": None,
            "inst_total_net_buy_million": None,
            "inst_total_consec_buy_million": None,
        }

    latest_date = sorted_insti_dates[-1]
    latest_vec = insti_history.get(latest_date, {}).get(code)
    latest_f = float(latest_vec[0]) if isinstance(latest_vec, list) and len(latest_vec) >= 3 else None
    latest_t = float(latest_vec[1]) if isinstance(latest_vec, list) and len(latest_vec) >= 3 else None
    latest_tot = float(latest_vec[2]) if isinstance(latest_vec, list) and len(latest_vec) >= 3 else None

    def lots_to_m(lots: Optional[float], px: float) -> Optional[float]:
        if lots is None or px <= 0:
            return None
        return round(lots * 1000.0 * px / 1e6, 2)

    trust_days = foreign_days = dual_days = total_days = 0
    trust_cum_m = foreign_cum_m = dual_cum_m = total_cum_m = 0.0
    trust_open = foreign_open = dual_open = total_open = True

    for d in reversed(sorted_insti_dates):
        vec = insti_history.get(d, {}).get(code)
        f_l = float(vec[0]) if isinstance(vec, list) and len(vec) >= 3 else 0.0
        t_l = float(vec[1]) if isinstance(vec, list) and len(vec) >= 3 else 0.0
        tot_l = float(vec[2]) if isinstance(vec, list) and len(vec) >= 3 else 0.0
        px = bars_by_date.get(d, latest_close)

        if trust_open:
            if t_l > 0:
                trust_days += 1
                trust_cum_m += t_l * 1000.0 * px / 1e6
            else:
                trust_open = False

        if foreign_open:
            if f_l > 0:
                foreign_days += 1
                foreign_cum_m += f_l * 1000.0 * px / 1e6
            else:
                foreign_open = False

        if dual_open:
            if f_l > 0 and t_l > 0:
                dual_days += 1
                dual_cum_m += (f_l + t_l) * 1000.0 * px / 1e6
            else:
                dual_open = False

        if total_open:
            if tot_l > 0:
                total_days += 1
                total_cum_m += tot_l * 1000.0 * px / 1e6
            else:
                total_open = False

        if not (trust_open or foreign_open or dual_open or total_open):
            break

    dual_latest_m = (
        round((latest_f + latest_t) * 1000.0 * latest_close / 1e6, 2)
        if latest_f is not None and latest_t is not None
        else None
    )

    return {
        "insti_history_days": hist_days,
        "trust_consec_buy_days": trust_days,
        "trust_net_buy_million": lots_to_m(latest_t, latest_close),
        "trust_consec_buy_million": round(trust_cum_m, 2) if trust_days > 0 else 0.0,
        "foreign_consec_buy_days": foreign_days,
        "foreign_net_buy_million": lots_to_m(latest_f, latest_close),
        "foreign_consec_buy_million": round(foreign_cum_m, 2) if foreign_days > 0 else 0.0,
        "dual_consec_buy_days": dual_days,
        "dual_net_buy_million": dual_latest_m,
        "dual_consec_buy_million": round(dual_cum_m, 2) if dual_days > 0 else 0.0,
        "inst_total_consec_buy_days": total_days,
        "inst_total_net_buy_million": lots_to_m(latest_tot, latest_close),
        "inst_total_consec_buy_million": round(total_cum_m, 2) if total_days > 0 else 0.0,
    }


def compute_stock_indicators(
    code: str,
    name: str,
    market: str,
    bars: List[List[Any]],
    market_bars: List[List[Any]],
    meta_info: Dict[str, Any],
    fm_info: Dict[str, Any],
    insti_history: Dict[str, Dict[str, List[float]]],
    sorted_insti_dates: List[str],
) -> Dict[str, Any]:
    if not bars:
        return {
            "code": code,
            "name": name or code,
            "market": market,
            "has_data": False,
            "history_days": 0,
            "date": None,
            "close": None,
            "meta": meta_info,
            "finmind": fm_info,
        }

    dates = [b[0] for b in bars]
    opens = [float(b[1]) for b in bars]
    highs = [float(b[2]) for b in bars]
    lows = [float(b[3]) for b in bars]
    closes = [float(b[4]) for b in bars]
    vols = [float(b[5]) for b in bars]
    vals = [float(b[6]) for b in bars]
    bars_by_date = {b[0]: float(b[4]) for b in bars}

    n = len(closes)
    close = closes[-1]
    prev_close = closes[-2] if n >= 2 else None
    change_pct = ((close - prev_close) / prev_close * 100.0) if prev_close else None
    prev_high = highs[-2] if n >= 2 else None
    prev_low = lows[-2] if n >= 2 else None

    mas: Dict[int, Dict[str, Any]] = {p: calc_sma_block(closes, p) for p in [5, 10, 20, 47, 60, 120, 240]}
    ema3 = calc_ema(closes, 3)
    ema5 = calc_ema(closes, 5)
    ma10 = mas[10]["value"]
    low_5d = round(min(lows[-5:]), 2) if n >= 5 else round(min(lows), 2)

    short_entangle: Optional[float] = None
    if mas[5]["value"] and mas[10]["value"] and mas[20]["value"]:
        vals_3 = [mas[5]["value"], mas[10]["value"], mas[20]["value"]]
        short_entangle = round((max(vals_3) - min(vals_3)) / mas[20]["value"] * 100.0, 2)

    atr14: Optional[float] = None
    atr14_pct: Optional[float] = None
    if n >= 15:
        trs = [
            max(highs[i] - lows[i], abs(highs[i] - closes[i - 1]), abs(lows[i] - closes[i - 1]))
            for i in range(1, n)
        ]
        atr14 = round(mean_list(trs[-14:]), 2)
        atr14_pct = round(atr14 / close * 100.0, 2) if close > 0 else None

    structural_stop_price: Optional[float] = None
    if low_5d is not None and atr14 is not None and atr14 > 0:
        structural_stop_price = round(max(0.01, low_5d - 0.5 * atr14), 2)

    # 近 5 日平均上影線率 (%) 與當日上影線率 (%)，作為標紅禁追判定
    shadow_ratios: List[float] = []
    for i in range(max(0, n - 5), n):
        rng = highs[i] - lows[i]
        if rng > 0:
            upper_shadow = max(0.0, highs[i] - max(opens[i], closes[i]))
            shadow_ratios.append(upper_shadow / rng * 100.0)
    upper_shadow_rate_pct = round(mean_list(shadow_ratios), 1) if shadow_ratios else None
    today_rng = highs[-1] - lows[-1]
    today_upper_shadow_pct: Optional[float] = (
        round(max(0.0, highs[-1] - max(opens[-1], closes[-1])) / today_rng * 100.0, 1)
        if today_rng > 0
        else 0.0
    )
    upper_shadow_no_chase = bool(
        (upper_shadow_rate_pct is not None and upper_shadow_rate_pct >= 35.0)
        or (today_upper_shadow_pct is not None and today_upper_shadow_pct >= 45.0)
    )

    ma20_bias_pct = mas[20]["dist_pct"]
    adaptive_bias_threshold: Optional[float] = None
    bias_60d_p85: Optional[float] = None
    if n >= 60:
        pos_biases = []
        for idx in range(n - 40, n):
            if idx >= 19:
                m20_i = mean_list(closes[idx - 19:idx + 1])
                if m20_i > 0:
                    b_i = (closes[idx] - m20_i) / m20_i * 100.0
                    if b_i > 0:
                        pos_biases.append(b_i)
        if len(pos_biases) >= 8:
            bias_60d_p85 = round(percentile_list(pos_biases, 85), 2)
    if bias_60d_p85 is not None or atr14_pct is not None:
        cands = [x for x in [bias_60d_p85, (2.5 * atr14_pct) if atr14_pct is not None else None] if x is not None]
        if cands:
            adaptive_bias_threshold = round(max(cands), 2)

    stage_60, res_60 = determine_stage_and_resistance(close, mas, 60, atr14_pct)
    stage_47, res_47 = determine_stage_and_resistance(close, mas, 47, atr14_pct)

    # OBV & OBV20 + OBV 過濾標籤（翻多加分 / 多頭加分 / 低檔回升 / 持續空頭降優先）
    obv_status: Optional[str] = None
    obv_dir_5d: Optional[str] = None
    obv_filter_tag: Optional[str] = None
    obv_val: Optional[float] = None
    obv20_val: Optional[float] = None
    if n >= 25:
        obv_series = [0.0]
        for i in range(1, n):
            if closes[i] > closes[i - 1]:
                obv_series.append(obv_series[-1] + vols[i])
            elif closes[i] < closes[i - 1]:
                obv_series.append(obv_series[-1] - vols[i])
            else:
                obv_series.append(obv_series[-1])
        obv_val = obv_series[-1]
        obv20_val = mean_list(obv_series[-20:])
        prev_obv = obv_series[-2]
        prev_obv20 = mean_list(obv_series[-21:-1])
        if len(obv_series) >= 6:
            if obv_series[-1] > obv_series[-6]:
                obv_dir_5d = "up"
            elif obv_series[-1] < obv_series[-6]:
                obv_dir_5d = "down"
            else:
                obv_dir_5d = "flat"
        if obv_val > obv20_val and prev_obv <= prev_obv20:
            obv_status = "剛上穿"
            obv_filter_tag = "bull_turn"
        elif obv_val > obv20_val:
            obv_status = "持續在上方"
            obv_filter_tag = "bull_above"
        else:
            obv_status = "在下方"
            obv_filter_tag = "neutral_recover" if obv_dir_5d == "up" else "bear_persist"

    ret_3d = round((close / closes[-4] - 1.0) * 100.0, 2) if n >= 4 and closes[-4] > 0 else None
    ret_10d = round((close / closes[-11] - 1.0) * 100.0, 2) if n >= 11 and closes[-11] > 0 else None
    ret_30d = round((close / closes[-31] - 1.0) * 100.0, 2) if n >= 31 and closes[-31] > 0 else None

    rs_market_dir: Optional[str] = None
    excess_3d: Optional[float] = None
    excess_10d: Optional[float] = None
    rs_10d_up: Optional[bool] = None
    low_20d = min(lows[-20:]) if n >= 20 else min(lows)
    prior_20d_low = min(lows[-25:-5]) if n >= 25 else None
    stock_broke_low = bool(prior_20d_low is not None and min(lows[-5:]) < prior_20d_low)

    if market_bars:
        mkt_by_date = {b[0]: float(b[4]) for b in market_bars}
        aligned = [(d, c, mkt_by_date[d]) for d, c in zip(dates, closes) if d in mkt_by_date and mkt_by_date[d] > 0]
        if len(aligned) >= 11:
            rs_series = [c / mc for _, c, mc in aligned]
            rs_now = rs_series[-1]
            rs_5ago = rs_series[-6] if len(rs_series) >= 6 else rs_series[0]
            rs_10ago = rs_series[-11]
            rs_slope = (rs_now - rs_5ago) / rs_5ago * 100.0
            rs_market_dir = "up" if rs_slope > 0.3 else ("down" if rs_slope < -0.3 else "flat")
            rs_10d_up = rs_now > rs_10ago

            mkt_closes = [mc for _, _, mc in aligned]
            stk_closes = [c for _, c, _ in aligned]
            if len(aligned) >= 4:
                s3 = (stk_closes[-1] / stk_closes[-4] - 1.0) * 100.0
                m3 = (mkt_closes[-1] / mkt_closes[-4] - 1.0) * 100.0
                excess_3d = round(s3 - m3, 2)
            s10 = (stk_closes[-1] / stk_closes[-11] - 1.0) * 100.0
            m10 = (mkt_closes[-1] / mkt_closes[-11] - 1.0) * 100.0
            excess_10d = round(s10 - m10, 2)

    vol_ma5 = mean_list(vols[-6:-1]) if n >= 6 else None
    val_ma5 = mean_list(vals[-6:-1]) if n >= 6 else None
    low_liquidity_flag = bool(val_ma5 is not None and val_ma5 < 20_000_000)
    is_limit_up = bool(change_pct is not None and change_pct >= 9.4 and abs(close - highs[-1]) < 1e-6)
    volumeless_surge_flag = bool(
        change_pct is not None and change_pct > 4.0 and not is_limit_up
        and vol_ma5 is not None and vol_ma5 > 0 and vols[-1] < vol_ma5 * 0.6
    )

    insti_streaks = compute_insti_streaks(
        code=code,
        bars_by_date=bars_by_date,
        latest_close=close,
        insti_history=insti_history,
        sorted_insti_dates=sorted_insti_dates,
    )

    # 標籤分型（只加標籤、不改選股）：發動型 vs 打底型
    ma5_val = mas.get(5, {}).get("value")
    ma20_val = mas.get(20, {}).get("value")
    ma20_dir_5d = mas.get(20, {}).get("dir_5d")
    is_breakout_pattern = bool(
        ma20_val is not None
        and close > ma20_val
        and ma20_dir_5d != "down"
        and (
            (ma5_val is not None and ma10 is not None and close >= ma5_val and ma5_val >= ma10)
            or (ret_10d is not None and ret_10d >= 5.0)
            or obv_filter_tag == "bull_turn"
        )
    )
    pattern_type = "breakout" if is_breakout_pattern else "basing"
    pattern_label = "發動型" if is_breakout_pattern else "打底型"

    return {
        "code": code,
        "name": name or code,
        "market": market,
        "has_data": True,
        "history_days": n,
        "date": dates[-1],
        "open": round(opens[-1], 2),
        "high": round(highs[-1], 2),
        "low": round(lows[-1], 2),
        "close": round(close, 2),
        "prev_close": round(prev_close, 2) if prev_close is not None else None,
        "prev_high": round(prev_high, 2) if prev_high is not None else None,
        "prev_low": round(prev_low, 2) if prev_low is not None else None,
        "change_pct": round(change_pct, 2) if change_pct is not None else None,
        "volume_lots": int(round(vols[-1] / 1000.0)),
        "value_billion": round(vals[-1] / 1e8, 2),
        "vol_ma5_lots": int(round(vol_ma5 / 1000.0)) if vol_ma5 is not None else None,
        "mas": {str(k): v for k, v in mas.items()},
        "ema3": ema3,
        "ema5": ema5,
        "ma10": ma10,
        "low_5d": low_5d,
        "short_entangle_pct": short_entangle,
        "atr14": atr14,
        "atr14_pct": atr14_pct,
        "structural_stop_price": structural_stop_price,
        "upper_shadow_rate_pct": upper_shadow_rate_pct,
        "today_upper_shadow_pct": today_upper_shadow_pct,
        "upper_shadow_no_chase": upper_shadow_no_chase,
        "trust_consec_buy_days": insti_streaks["trust_consec_buy_days"],
        "trust_net_buy_million": insti_streaks["trust_net_buy_million"],
        "trust_consec_buy_million": insti_streaks["trust_consec_buy_million"],
        "trust_history_days": insti_streaks["insti_history_days"],
        "foreign_consec_buy_days": insti_streaks["foreign_consec_buy_days"],
        "foreign_net_buy_million": insti_streaks["foreign_net_buy_million"],
        "foreign_consec_buy_million": insti_streaks["foreign_consec_buy_million"],
        "dual_consec_buy_days": insti_streaks["dual_consec_buy_days"],
        "dual_net_buy_million": insti_streaks["dual_net_buy_million"],
        "dual_consec_buy_million": insti_streaks["dual_consec_buy_million"],
        "inst_total_consec_buy_days": insti_streaks["inst_total_consec_buy_days"],
        "inst_total_net_buy_million": insti_streaks["inst_total_net_buy_million"],
        "inst_total_consec_buy_million": insti_streaks["inst_total_consec_buy_million"],
        "ma20_bias_pct": ma20_bias_pct,
        "bias_60d_p85": bias_60d_p85,
        "adaptive_bias_threshold": adaptive_bias_threshold,
        "stage_60": stage_60,
        "stage_47": stage_47,
        "first_res_60": res_60,
        "first_res_47": res_47,
        "obv": round(obv_val, 0) if obv_val is not None else None,
        "obv20": round(obv20_val, 0) if obv20_val is not None else None,
        "obv_status": obv_status,
        "obv_dir_5d": obv_dir_5d,
        "obv_filter_tag": obv_filter_tag,
        "pattern_type": pattern_type,
        "pattern_label": pattern_label,
        "rs_market_dir": rs_market_dir,
        "rs_10d_up": rs_10d_up,
        "excess_3d": excess_3d,
        "excess_10d": excess_10d,
        "ret_3d": ret_3d,
        "ret_10d": ret_10d,
        "ret_30d": ret_30d,
        "low_20d": round(low_20d, 2),
        "stock_broke_low": stock_broke_low,
        "is_black_candle_high_vol": bool(
            close < opens[-1] and vol_ma5 is not None and vol_ma5 > 0 and vols[-1] > vol_ma5 * 1.5
        ),
        "low_liquidity_flag": low_liquidity_flag,
        "volumeless_surge_flag": volumeless_surge_flag,
        "is_limit_up": is_limit_up,
        "meta": meta_info,
        "finmind": fm_info,
    }


def build_twii_summary(
    mb: List[List[Any]], broke_low: bool, rules_cfg: Dict[str, Any]
) -> Dict[str, Any]:
    regimes = rules_cfg.get("regimes", DEFAULT_RULES_CONFIG["regimes"])
    unk_rule = regimes["unknown"]
    red_rule = regimes["red"]
    yel_rule = regimes["yellow"]
    grn_rule = regimes["green"]

    if not mb:
        return {
            "close": None,
            "change_pct": None,
            "date": None,
            "broke_20d_low": None,
            "ma20": None,
            "ma20_dir_5d": None,
            "dist_ma20_pct": None,
            "traffic_light": "unknown",
            "crash_mode": False,
            "exposure_cap_pct": unk_rule["exposure_cap_max_pct"],
            "single_risk_pct": unk_rule["single_risk_pct"],
            "traffic_light_reason": "尚未取得加權指數歷史資料，無法計算 20MA（保守視同紅燈：紅燈不適合操作／空手等待）",
        }
    closes = [float(x[4]) for x in mb]
    c = closes[-1]
    prev = closes[-2] if len(closes) >= 2 else None
    pct = round((c - prev) / prev * 100.0, 2) if prev else None
    ma20_blk = calc_sma_block(closes, 20)
    ma20 = ma20_blk["value"]
    ma20_dir = ma20_blk["dir_5d"]
    dist_pct = ma20_blk["dist_pct"]

    if ma20 is None or dist_pct is None:
        return {
            "close": round(c, 2),
            "change_pct": pct,
            "date": mb[-1][0],
            "broke_20d_low": broke_low,
            "ma20": None,
            "ma20_dir_5d": None,
            "dist_ma20_pct": None,
            "traffic_light": "unknown",
            "crash_mode": False,
            "exposure_cap_pct": unk_rule["exposure_cap_max_pct"],
            "single_risk_pct": unk_rule["single_risk_pct"],
            "traffic_light_reason": f"加權指數歷史僅 {len(closes)} 日，不足 20 日無法計算 20MA（保守視同紅燈：空手等待）",
        }

    crash_mode = bool((pct is not None and pct <= -3.5) or dist_pct <= -5.0)
    if crash_mode:
        light = "red"
        rule = red_rule
        reason = (
            f"紅燈停做（崩盤防禦）：加權 {c:,.2f}（日變動 {pct:+.2f}%），低於 20MA ({ma20:,.2f}) {dist_pct:+.2f}%，"
            "紅燈不適合操作／空手等待（停做新單、不提供 B 純外資買進標的）"
        )
    elif c < ma20 and (dist_pct <= -2.0 or broke_low or ma20_dir == "down"):
        light = "red"
        rule = red_rule
        reason = (
            f"紅燈月線下停做：加權 {c:,.2f} 跌破 20MA ({ma20:,.2f}) {dist_pct:+.2f}%，"
            "紅燈不適合操作／空手等待（停做新單、不提供 B 純外資買進標的）"
        )
    elif c >= ma20 and ma20_dir != "down":
        light = "green"
        rule = grn_rule
        reason = (
            f"綠燈偏多推進：加權 {c:,.2f} 站穩 20MA ({ma20:,.2f}) {dist_pct:+.2f}%，"
            f"曝險 {rule['exposure_cap_min_pct']}–{rule['exposure_cap_max_pct']}%、單筆風險 {rule['single_risk_pct']}%、"
            f"{rule['tp1_r_multiple']}R 賣半守 {rule['trail_ma_label']}（收盤破才出）"
        )
    else:
        light = "yellow"
        rule = yel_rule
        reason = (
            f"黃燈月線震盪：加權 {c:,.2f} 於 20MA ({ma20:,.2f}) 附近震盪（乖離 {dist_pct:+.2f}%），"
            f"曝險 ≤{rule['exposure_cap_max_pct']}%、單筆風險 {rule['single_risk_pct']}%、"
            f"{rule['tp1_r_multiple']}R 賣半守 {rule['trail_ma_label']}（收盤破才出）"
        )

    return {
        "close": round(c, 2),
        "change_pct": pct,
        "date": mb[-1][0],
        "broke_20d_low": broke_low,
        "ma20": ma20,
        "ma20_dir_5d": ma20_dir,
        "dist_ma20_pct": dist_pct,
        "traffic_light": light,
        "crash_mode": crash_mode,
        "exposure_cap_pct": rule["exposure_cap_max_pct"],
        "single_risk_pct": rule["single_risk_pct"],
        "traffic_light_reason": reason,
    }


def expected_taipei_trade_date(now_tpe: dt.datetime) -> dt.date:
    """依台北時間推算預期最新交易日：平日 15:00 後預期為今日；平日 15:00 前退回前一個平日；週末退回週五。"""
    d = now_tpe.date()
    wd = d.weekday()  # 0=Mon .. 6=Sun
    if wd == 5:  # Sat
        return d - dt.timedelta(days=1)
    if wd == 6:  # Sun
        return d - dt.timedelta(days=2)
    if (now_tpe.hour, now_tpe.minute) >= (15, 0):
        return d
    # 平日 15:00 前，退回前一個平日
    return d - dt.timedelta(days=3 if wd == 0 else 1)


def preserve_stale_snapshot_if_exists(now_tpe: dt.datetime, reason: str) -> bool:
    """所有來源均失效時，保留最後成功快照並明確標註過期警告，絕不假裝新數據"""
    if not OUTPUT_ROOT_PATH.exists():
        return False
    try:
        prev = json.loads(OUTPUT_ROOT_PATH.read_text(encoding="utf-8"))
        if not isinstance(prev, dict) or prev.get("status") != "ok":
            return False
        integ = prev.setdefault("data_integrity", {})
        prev_td = prev.get("trade_date")
        days_stale = None
        if isinstance(prev_td, str) and len(prev_td) == 10:
            try:
                days_stale = max(0, (now_tpe.date() - dt.date.fromisoformat(prev_td)).days)
            except Exception:
                days_stale = None
        integ["is_stale"] = True
        integ["days_stale"] = days_stale
        integ["expected_trade_date"] = expected_taipei_trade_date(now_tpe).isoformat()
        integ["fallback_mode"] = "last_success_snapshot"
        integ["stale_reason"] = reason
        integ["last_attempt_taipei"] = now_tpe.strftime("%Y-%m-%d %H:%M:%S")
        _write_public_data_json(prev)
        print(f"已保留最後成功快照（交易日 {prev.get('trade_date')}）並標記過期警告：{reason}")
        return True
    except Exception:
        return False


def main() -> None:
    now_tpe = dt.datetime.now(TZ_TAIPEI)
    print(f"[{now_tpe.isoformat()}] 開始執行台股盤後自動運算與歷史回補...")

    watchlist = load_watchlist()
    cache = load_cache()

    rules_cfg = load_rules_config()
    liquidity_top_n = int(rules_cfg.get("discipline", {}).get("liquidity_top_n", 100))

    all_sector_tickers: List[str] = []
    for sec in FIXED_SECTORS:
        for t in sec["tickers"]:
            if t not in all_sector_tickers:
                all_sector_tickers.append(t)

    # 1. 官方盤後全市場行情 & 大盤指數（TWSE 改用官方 RWD MI_INDEX；TPEX 改用輕量端點）
    twse_date, twse_quotes, twii_from_rwd, twse_meta = fetch_twse_daily_all()
    tpex_date, tpex_quotes, tpex_meta = fetch_tpex_daily_all(prefer_min_date=twse_date)
    indices_today = fetch_twse_tpex_indices(rwd_twii=twii_from_rwd)
    market_summary = fetch_official_market_summary(twse_quotes, tpex_quotes)

    liquidity_top100 = select_liquidity_top_n(twse_quotes, tpex_quotes, top_n=liquidity_top_n)
    if liquidity_top100:
        cache["liquidity_top100"] = liquidity_top100
    else:
        liquidity_top100 = [str(c) for c in cache.get("liquidity_top100", []) if re.fullmatch(r"[1-9]\d{3}", str(c))]
    liquidity_set = set(liquidity_top100)

    # 合併去重：固定族群池（103檔，廣度分母不變）+ 市場流動性前 100 檔 + 個人自選
    all_tickers = list(all_sector_tickers)
    seen_tickers = set(all_tickers)
    for t in liquidity_top100:
        if t not in seen_tickers:
            all_tickers.append(t)
            seen_tickers.add(t)
    for w in watchlist:
        if w not in seen_tickers:
            all_tickers.append(w)
            seen_tickers.add(w)

    # 1b. FinMind 優先；無 Token / 免費方案全市場受限 / 失敗 / 落後則自動切換官方 TWSE/TPEX
    fm_client = FinMindClient(os.environ.get("FINMIND_TOKEN"))
    finmind_date, finmind_quotes = fetch_finmind_daily_all(fm_client, all_tickers, now_tpe)
    official_date = max([d for d in (twse_date, tpex_date) if d], default=None)
    use_finmind = bool(finmind_date and finmind_quotes and (official_date is None or finmind_date >= official_date))
    if not use_finmind:
        finmind_quotes = {}

    if not use_finmind and not twse_quotes and not tpex_quotes:
        if preserve_stale_snapshot_if_exists(now_tpe, "FinMind 與證交所／櫃買官方 API 均暫時無法取得當日收盤行情"):
            return

    today_iso = (finmind_date if use_finmind else None) or official_date or now_tpe.date().isoformat()
    ref_date = dt.date.fromisoformat(today_iso)
    print(
        f"交易日來源：{'FinMind ' + str(finmind_date) if use_finmind else '官方 TWSE/TPEX ' + str(official_date)}"
        f"（TWSE={twse_meta.get('endpoint')}:{twse_date} | TPEX={tpex_meta.get('endpoint')}:{tpex_date} | "
        f"決定交易日 {today_iso}、追蹤池 {len(all_tickers)} 檔 = 固定族群 {len(all_sector_tickers)} + 流動性前{len(liquidity_top100)}去重）"
    )

    # 2. 更新並自動回補大盤指數歷史快取（TWII 至少 60 交易日以確保 20MA 永遠可算）
    mkt_bars_cache = cache.setdefault("market_bars", {})
    twii_bars = mkt_bars_cache.get("TWII", [])
    if len(twii_bars) < 60 or (twii_bars and twii_bars[-1][0] < today_iso):
        # 優先 1：FinMind TAIEX
        fm_twii = fetch_finmind_taiex_history(fm_client, ref_date)
        if fm_twii:
            twii_bars = merge_bars_batch(twii_bars, fm_twii)
        # 優先 2：證交所官方 TAIEX/MI_5MINS_HIST (近 4 個月，約 80 交易日)
        if len(twii_bars) < 60 or (twii_bars and twii_bars[-1][0] < today_iso):
            official_twii = fetch_twse_official_taiex_history(ref_date, months=4)
            if official_twii:
                twii_bars = merge_bars_batch(twii_bars, official_twii)
        # 優先 3：yfinance 補齊更長歷史
        if len(twii_bars) < 60:
            yf_twii = fetch_yf_history("^TWII", period="420d")
            if yf_twii:
                twii_bars = merge_bars_batch(twii_bars, yf_twii)

    idx_twii = indices_today.get("TWII")
    if idx_twii and idx_twii.get("date") and idx_twii.get("close"):
        # 若當日已有官方 OHLC（例如從 MI_5MINS_HIST 來）就不以單點 close 蓋掉高低點
        has_ohlc_today = any(
            row[0] == idx_twii["date"] and row[2] != row[3] for row in twii_bars
        )
        if not has_ohlc_today:
            twii_bars = merge_bar(twii_bars, {
                "date": idx_twii["date"],
                "open": idx_twii["close"],
                "high": idx_twii["close"],
                "low": idx_twii["close"],
                "close": idx_twii["close"],
                "volume": 0,
                "value": 0,
            })
    mkt_bars_cache["TWII"] = twii_bars

    twoii_bars = mkt_bars_cache.get("TWOII", [])
    if len(twoii_bars) < 60:
        yf_twoii = fetch_yf_history("^TWOII", period="420d")
        if yf_twoii:
            twoii_bars = merge_bars_batch(twoii_bars, yf_twoii)
    idx_twoii = indices_today.get("TWOII")
    if idx_twoii and isinstance(idx_twoii.get("history"), list):
        for h_row in idx_twoii["history"]:
            h_d = roc_to_iso(str(h_row.get("Date", "")))
            h_c = safe_float(h_row.get("Close"))
            if h_d and h_c is not None:
                twoii_bars = merge_bar(twoii_bars, {
                    "date": h_d,
                    "open": safe_float(h_row.get("Open")) or h_c,
                    "high": safe_float(h_row.get("High")) or h_c,
                    "low": safe_float(h_row.get("Low")) or h_c,
                    "close": h_c,
                    "volume": 0,
                    "value": 0,
                })
    mkt_bars_cache["TWOII"] = twoii_bars

    # 2b. 同步回補對照組 0050（元大台灣50）近 60~90 日收盤歷史，供 20 筆實驗紀錄同期績效比對
    etf0050_bars = mkt_bars_cache.get("ETF0050", [])
    if len(etf0050_bars) < 60 or (etf0050_bars and etf0050_bars[-1][0] < today_iso):
        fm_0050 = fetch_finmind_stock_history(fm_client, "0050", ref_date)
        if fm_0050:
            etf0050_bars = merge_bars_batch(etf0050_bars, fm_0050)
        if len(etf0050_bars) < 60 or (etf0050_bars and etf0050_bars[-1][0] < today_iso):
            official_0050 = fetch_twse_official_stock_history("0050", ref_date, months=4)
            if official_0050:
                etf0050_bars = merge_bars_batch(etf0050_bars, official_0050)
        if len(etf0050_bars) < 60:
            yf_0050 = fetch_yf_history("0050.TW", period="200d")
            if yf_0050:
                etf0050_bars = merge_bars_batch(etf0050_bars, yf_0050)
    q_0050 = twse_quotes.get("0050")
    if q_0050 and q_0050.get("date") and q_0050.get("close"):
        etf0050_bars = merge_bar(etf0050_bars, q_0050)
    mkt_bars_cache["ETF0050"] = etf0050_bars

    market_broke_low = {"TWII": False, "TWOII": False}
    for m_key in ["TWII", "TWOII"]:
        mb = mkt_bars_cache.get(m_key, [])
        if len(mb) >= 25:
            prior_low = min(float(x[3]) for x in mb[-25:-5])
            recent_low = min(float(x[3]) for x in mb[-5:])
            market_broke_low[m_key] = recent_low < prior_low

    # 3. 更新個股歷史 K 棒快取 & 決定上市/上櫃別
    bars_cache = cache.setdefault("bars", {})
    names_cache = cache.setdefault("names", {})
    markets_cache = cache.setdefault("markets", {})

    official_hist_backfilled = 0
    for t in all_tickers:
        q = None
        if t in twse_quotes:
            q = twse_quotes[t]
            markets_cache[t] = "TWSE"
            if q["name"]:
                names_cache[t] = q["name"]
        elif t in tpex_quotes:
            q = tpex_quotes[t]
            markets_cache[t] = "TPEX"
            if q["name"]:
                names_cache[t] = q["name"]

        mkt = markets_cache.get(t) or ("TPEX" if t in KNOWN_TPEX_TICKERS else "TWSE")
        existing = bars_cache.get(t, [])

        if len(existing) < 250 and HAS_YFINANCE:
            yf_sym = f"{t}.TWO" if mkt == "TPEX" else f"{t}.TW"
            fetched = fetch_yf_history(yf_sym, period="420d")
            if not fetched and mkt == "TWSE":
                fetched2 = fetch_yf_history(f"{t}.TWO", period="420d")
                if fetched2:
                    fetched = fetched2
                    markets_cache[t] = "TPEX"
            if fetched:
                existing = merge_bars_batch(existing, fetched)
        elif len(existing) < 25:
            # 無 yfinance 環境時以官方 STOCK_DAY / TPEx tradingStock 回補近 2 個月（約 40 交易日）供 20MA/ATR14/OBV20MA
            if mkt == "TPEX":
                fetched_off = fetch_tpex_official_stock_history(t, ref_date, months=2)
            else:
                fetched_off = fetch_twse_official_stock_history(t, ref_date, months=2)
            if fetched_off:
                existing = merge_bars_batch(existing, fetched_off)
                official_hist_backfilled += 1

        merge_q = finmind_quotes.get(t) or q
        if merge_q and merge_q.get("date"):
            existing = merge_bar(existing, merge_q)

        bars_cache[t] = existing

    if official_hist_backfilled > 0:
        print(f"官方歷史 K 棒回補完成：新增補齊 {official_hist_backfilled} 檔近 2 個月日線（供 20MA/OBV20MA）")

    # 4. 抓取官方免費基本面/籌碼/注意處置 + 三大法人多日歷史自動回補 + FinMind 補齊（限固定族群與自選省額度）
    meta_map = fetch_official_stock_metadata(all_tickers)
    trading_dates = [b[0] for b in mkt_bars_cache.get("TWII", [])][-120:]
    insti_history, _trust_history = backfill_insti_history(
        fm=fm_client,
        cache=cache,
        all_tickers=all_tickers,
        trading_dates=trading_dates,
        meta_map=meta_map,
        today_iso=today_iso,
    )
    sorted_insti_dates = sorted([d for d in insti_history.keys() if d <= today_iso])

    finmind_core_tickers = list(all_sector_tickers) + [w for w in watchlist if w not in all_sector_tickers]
    fm_map = enrich_with_finmind(fm_client, finmind_core_tickers, cache, meta_map, today_iso)
    for t in all_tickers:
        if t not in fm_map:
            fm_map[t] = {
                "broker_diff_1d": None,
                "broker_diff_5d": None,
                "chip_concentration_5d": None,
                "gross_margin_pct": None,
                "operating_margin_pct": None,
                "fin_quarter": None,
                "finmind_note": "流動性擴充池（免耗 FinMind 額度）",
            }
    save_cache(cache)

    # 5. 計算全體個股指標
    stocks_out: Dict[str, Any] = {}
    for t in all_tickers:
        mkt = markets_cache.get(t, "TWSE")
        mkt_bars = mkt_bars_cache.get("TWOII" if mkt == "TPEX" else "TWII", [])
        st = compute_stock_indicators(
            code=t,
            name=names_cache.get(t, t),
            market=mkt,
            bars=bars_cache.get(t, []),
            market_bars=mkt_bars,
            meta_info=meta_map[t],
            fm_info=fm_map[t],
            insti_history=insti_history,
            sorted_insti_dates=sorted_insti_dates,
        )
        st["in_liquidity_top100"] = t in liquidity_set
        stocks_out[t] = st

    # 6. 計算 15 個固定族群統計 + 族群內 10D/30D 前 3 名
    sectors_out: List[Dict[str, Any]] = []
    stock_best_ranks: Dict[str, Dict[str, Any]] = {
        t: {"top3_10d": [], "top3_30d": [], "sectors": []} for t in all_tickers
    }

    for sec in FIXED_SECTORS:
        members = sec["tickers"]
        valid_members = [stocks_out[t] for t in members if stocks_out[t]["has_data"]]
        unavailable = [t for t in members if not stocks_out[t]["has_data"]]

        above_ma20 = 0
        ma20_valid = 0
        total_val_b = 0.0
        weighted_chg_num = 0.0
        up_cnt = flat_cnt = down_cnt = 0

        for s in valid_members:
            val_b = s.get("value_billion") or 0.0
            total_val_b += val_b
            chg = s.get("change_pct")
            if chg is not None:
                weighted_chg_num += chg * val_b
                if chg > 0:
                    up_cnt += 1
                elif chg < 0:
                    down_cnt += 1
                else:
                    flat_cnt += 1
            m20 = s["mas"]["20"]
            if m20["pos"] is not None:
                ma20_valid += 1
                if m20["pos"] == "above":
                    above_ma20 += 1

        breadth_pct = round(above_ma20 / ma20_valid * 100.0, 1) if ma20_valid > 0 else None
        val_weighted_chg = round(weighted_chg_num / total_val_b, 2) if total_val_b > 0 else None

        top_conc_ticker = None
        top_conc_pct = None
        if total_val_b > 0 and valid_members:
            top_m = max(valid_members, key=lambda x: x.get("value_billion") or 0.0)
            top_conc_ticker = top_m["code"]
            top_conc_pct = round((top_m.get("value_billion") or 0.0) / total_val_b * 100.0, 1)

        rs_up_cnt = sum(1 for s in valid_members if s.get("rs_market_dir") == "up")
        rs_down_cnt = sum(1 for s in valid_members if s.get("rs_market_dir") == "down")
        if not valid_members:
            eq_rs_dir = None
        elif rs_up_cnt > len(valid_members) / 2:
            eq_rs_dir = "up"
        elif rs_down_cnt > len(valid_members) / 2:
            eq_rs_dir = "down"
        else:
            eq_rs_dir = "flat"

        ranked_10d = sorted([s for s in valid_members if s.get("ret_10d") is not None], key=lambda x: x["ret_10d"], reverse=True)
        ranked_30d = sorted([s for s in valid_members if s.get("ret_30d") is not None], key=lambda x: x["ret_30d"], reverse=True)
        top3_10d_codes = [s["code"] for s in ranked_10d[:3]]
        top3_30d_codes = [s["code"] for s in ranked_30d[:3]]

        for idx, s in enumerate(ranked_10d[:3], start=1):
            stock_best_ranks[s["code"]]["top3_10d"].append({"sector": sec["name"], "rank": idx})
        for idx, s in enumerate(ranked_30d[:3], start=1):
            stock_best_ranks[s["code"]]["top3_30d"].append({"sector": sec["name"], "rank": idx})
        for t in members:
            stock_best_ranks[t]["sectors"].append(sec["name"])

        sectors_out.append({
            "id": sec["id"],
            "name": sec["name"],
            "tickers": members,
            "total_count": len(members),
            "valid_count": len(valid_members),
            "ma20_valid_count": ma20_valid,
            "unavailable_tickers": unavailable,
            "above_ma20_count": above_ma20,
            "breadth_pct": breadth_pct,
            "value_billion": round(total_val_b, 2),
            "value_weighted_change_pct": val_weighted_chg,
            "up_count": up_cnt,
            "flat_count": flat_cnt,
            "down_count": down_cnt,
            "all_down": bool(len(valid_members) > 0 and up_cnt == 0 and down_cnt > 0),
            "equal_weight_rs_dir": eq_rs_dir,
            "top_concentration_ticker": top_conc_ticker,
            "top_concentration_pct": top_conc_pct,
            "top3_10d": top3_10d_codes,
            "top3_30d": top3_30d_codes,
        })

    sector_by_name = {s["name"]: s for s in sectors_out}
    for t, s in stocks_out.items():
        ranks = stock_best_ranks[t]
        s["sectors"] = ranks["sectors"]
        s["top3_10d_sectors"] = ranks["top3_10d"]
        s["top3_30d_sectors"] = ranks["top3_30d"]
        s["is_sector_top3"] = bool(ranks["top3_10d"] or ranks["top3_30d"])

        if ranks["sectors"]:
            primary_sec = sector_by_name[ranks["sectors"][0]]
            s["primary_sector_breadth_pct"] = primary_sec["breadth_pct"]
            s["primary_sector_rs_dir"] = primary_sec["equal_weight_rs_dir"]
        else:
            s["primary_sector_breadth_pct"] = None
            s["primary_sector_rs_dir"] = None

        mkt_key = "TWOII" if s["market"] == "TPEX" else "TWII"
        mkt_broke = market_broke_low.get(mkt_key, False)
        s["market_broke_low"] = mkt_broke
        if s["has_data"] and mkt_broke:
            m20_above = s["mas"]["20"]["pos"] == "above"
            s["anti_drop_leader"] = bool(not s["stock_broke_low"] and (m20_above or s.get("rs_10d_up")))
        else:
            s["anti_drop_leader"] = None

        s["is_bull_30d_50pct"] = bool(s.get("ret_30d") is not None and s["ret_30d"] >= 50.0)
        s["is_bear_drop_20pct"] = bool(
            (s.get("ret_10d") is not None and s["ret_10d"] <= -20.0)
            or (s.get("ret_30d") is not None and s["ret_30d"] <= -20.0)
        )

    # 7. 依統一 rules_config 篩選三組法人籌碼池（C 雙共振 / D 三法人遞補 / B 純外資不含自營）
    #    正式池：連買 ≥ 3 日；備選池：連買 = 2 日（標註 backup）
    #    【OBV 硬過濾】：籌碼跳出後必須先過 OBV 過濾（OBV 持續空頭 bear_persist 或無 OBV 資料直接剔除不顯示，不硬湊）
    min_days = int(rules_cfg.get("discipline", {}).get("consec_buy_min_days", 3))
    backup_min_days = int(rules_cfg.get("discipline", {}).get("consec_buy_backup_min_days", 2))
    pool_export_cap = 20

    def passes_obv_hard_filter(s: Dict[str, Any]) -> bool:
        tag = s.get("obv_filter_tag")
        return tag in ("bull_turn", "bull_above", "neutral_recover")

    def obv_priority_rank(s: Dict[str, Any]) -> int:
        tag = s.get("obv_filter_tag")
        if tag == "bull_turn":
            return 0
        if tag == "bull_above":
            return 1
        if tag == "neutral_recover":
            return 2
        return 4

    def pattern_priority_rank(s: Dict[str, Any]) -> int:
        return 0 if s.get("pattern_type") == "breakout" else 1

    def build_pick_record(s: Dict[str, Any], rank: int, mode: str, tier: str = "primary") -> Dict[str, Any]:
        return {
            "rank": rank,
            "mode": mode,
            "tier": tier,
            "is_backup": tier == "backup",
            "pattern_type": s.get("pattern_type", "basing"),
            "pattern_label": s.get("pattern_label", "打底型"),
            "code": s["code"],
            "name": s["name"],
            "market": s["market"],
            "sectors": s.get("sectors", []),
            "in_liquidity_top100": bool(s.get("in_liquidity_top100")),
            "close": s["close"],
            "change_pct": s.get("change_pct"),
            "ema3": s.get("ema3"),
            "ema5": s.get("ema5"),
            "ma10": s.get("ma10"),
            "low_5d": s.get("low_5d"),
            "atr14": s.get("atr14"),
            "atr14_pct": s.get("atr14_pct"),
            "structural_stop_price": s.get("structural_stop_price"),
            "upper_shadow_rate_pct": s.get("upper_shadow_rate_pct"),
            "today_upper_shadow_pct": s.get("today_upper_shadow_pct"),
            "upper_shadow_no_chase": bool(s.get("upper_shadow_no_chase")),
            "obv_status": s.get("obv_status"),
            "obv_dir_5d": s.get("obv_dir_5d"),
            "obv_filter_tag": s.get("obv_filter_tag"),
            "trust_consec_buy_days": s.get("trust_consec_buy_days") or 0,
            "trust_net_buy_million": s.get("trust_net_buy_million") or 0.0,
            "trust_consec_buy_million": s.get("trust_consec_buy_million"),
            "foreign_consec_buy_days": s.get("foreign_consec_buy_days") or 0,
            "foreign_net_buy_million": s.get("foreign_net_buy_million") or 0.0,
            "foreign_consec_buy_million": s.get("foreign_consec_buy_million"),
            "dual_consec_buy_days": s.get("dual_consec_buy_days") or 0,
            "dual_net_buy_million": s.get("dual_net_buy_million") or 0.0,
            "dual_consec_buy_million": s.get("dual_consec_buy_million"),
            "inst_total_consec_buy_days": s.get("inst_total_consec_buy_days") or 0,
            "inst_total_net_buy_million": s.get("inst_total_net_buy_million") or 0.0,
            "inst_total_consec_buy_million": s.get("inst_total_consec_buy_million"),
            "inst_foreign_net_lots": s.get("meta", {}).get("inst_foreign_net"),
            "inst_trust_net_lots": s.get("meta", {}).get("inst_trust_net"),
            "inst_total_net_lots": s.get("meta", {}).get("inst_total_net"),
            "is_disposition": s.get("meta", {}).get("is_disposition"),
            "is_attention": s.get("meta", {}).get("is_attention"),
        }

    def screen_mode_pool(days_key: str, amt_key: str, mode: str) -> Tuple[List[Dict[str, Any]], List[Dict[str, Any]], List[Dict[str, Any]], int]:
        primary_chip = [
            s for s in stocks_out.values()
            if s["has_data"]
            and s.get("close") is not None
            and (s.get(days_key) or 0) >= min_days
            and (s.get(amt_key) or 0) > 0
        ]
        backup_chip = [
            s for s in stocks_out.values()
            if s["has_data"]
            and s.get("close") is not None
            and backup_min_days <= (s.get(days_key) or 0) < min_days
            and (s.get(amt_key) or 0) > 0
        ]
        primary_raw = [s for s in primary_chip if passes_obv_hard_filter(s)]
        backup_raw = [s for s in backup_chip if passes_obv_hard_filter(s)]
        obv_excluded = (len(primary_chip) - len(primary_raw)) + (len(backup_chip) - len(backup_raw))

        # 發動型優先排前面，其次 OBV 優先序與法人買超金額（只排序與加標籤、不改變入選名單）
        primary_raw.sort(key=lambda x: (pattern_priority_rank(x), obv_priority_rank(x), -(x.get(amt_key) or 0.0)))
        backup_raw.sort(key=lambda x: (pattern_priority_rank(x), obv_priority_rank(x), -(x.get(amt_key) or 0.0)))
        combined: List[Dict[str, Any]] = []
        for s in primary_raw:
            if len(combined) >= pool_export_cap:
                break
            combined.append(build_pick_record(s, len(combined) + 1, mode, "primary"))
        for s in backup_raw:
            if len(combined) >= pool_export_cap:
                break
            combined.append(build_pick_record(s, len(combined) + 1, mode, "backup"))
        return primary_raw, backup_raw, combined, obv_excluded

    # Mode C: 雙共振（投信 + 外資不含自營同步連買 ≥ 3 日；2 日標備選；OBV 持續空頭直接剔除）
    mode_c_primary, mode_c_backup, mode_c_picks, mode_c_obv_excl = screen_mode_pool(
        "dual_consec_buy_days", "dual_net_buy_million", "C"
    )
    # Mode D: 三法人合計連買 ≥ 3 日（2 日標備選；OBV 持續空頭直接剔除；供 C 不足時遞補）
    mode_d_primary, mode_d_backup, mode_d_picks, mode_d_obv_excl = screen_mode_pool(
        "inst_total_consec_buy_days", "inst_total_net_buy_million", "D"
    )
    # Mode B: 純外資（不含自營）連買 ≥ 3 日（2 日標備選；OBV 持續空頭直接剔除；紅燈月線下專屬最多顯示 3 檔）
    mode_b_primary, mode_b_backup, mode_b_picks, mode_b_obv_excl = screen_mode_pool(
        "foreign_consec_buy_days", "foreign_net_buy_million", "B"
    )

    # 舊投信連買數量統計保留相容
    trust_qualified = [
        s for s in stocks_out.values()
        if s["has_data"]
        and s.get("close") is not None
        and (s.get("trust_consec_buy_days") or 0) >= min_days
        and (s.get("trust_net_buy_million") or 0) > 0
    ]

    def latest_twoii_summary() -> Dict[str, Any]:
        mb = mkt_bars_cache.get("TWOII", [])
        tw_mb = mkt_bars_cache.get("TWII", [])
        if not mb:
            return {
                "close": None,
                "change_pct": None,
                "date": None,
                "broke_20d_low": None,
                "vs_twii_1d_pct": None,
                "vs_twii_5d_pct": None,
                "vs_twii_10d_pct": None,
            }
        c = float(mb[-1][4])
        prev = float(mb[-2][4]) if len(mb) >= 2 else None
        pct = round((c - prev) / prev * 100.0, 2) if prev else None

        twoii_map = {row[0]: float(row[4]) for row in mb if row and len(row) >= 5 and float(row[4]) > 0}
        twii_map = {row[0]: float(row[4]) for row in tw_mb if row and len(row) >= 5 and float(row[4]) > 0}
        common_dates = sorted(set(twoii_map.keys()) & set(twii_map.keys()))

        def calc_rel_strength(lookback: int) -> Optional[float]:
            if len(common_dates) <= lookback:
                return None
            d_end = common_dates[-1]
            d_start = common_dates[-(lookback + 1)]
            if twoii_map[d_start] <= 0 or twii_map[d_start] <= 0:
                return None
            ret_twoii = (twoii_map[d_end] - twoii_map[d_start]) / twoii_map[d_start] * 100.0
            ret_twii = (twii_map[d_end] - twii_map[d_start]) / twii_map[d_start] * 100.0
            return round(ret_twoii - ret_twii, 2)

        return {
            "close": round(c, 2),
            "change_pct": pct,
            "date": mb[-1][0],
            "broke_20d_low": market_broke_low.get("TWOII", False),
            "vs_twii_1d_pct": calc_rel_strength(1),
            "vs_twii_5d_pct": calc_rel_strength(5),
            "vs_twii_10d_pct": calc_rel_strength(10),
        }

    def build_etf0050_summary() -> Dict[str, Any]:
        eb = mkt_bars_cache.get("ETF0050", [])
        if not eb:
            return {"close": None, "change_pct": None, "date": None, "history": []}
        c = float(eb[-1][4])
        prev = float(eb[-2][4]) if len(eb) >= 2 else None
        pct = round((c - prev) / prev * 100.0, 2) if prev else None
        return {
            "close": round(c, 2),
            "change_pct": pct,
            "date": eb[-1][0],
            "history": [[row[0], round(float(row[4]), 2)] for row in eb[-90:]],
        }

    twii_summary = build_twii_summary(
        mkt_bars_cache.get("TWII", []), market_broke_low.get("TWII", False), rules_cfg
    )
    twoii_summary = latest_twoii_summary()
    etf0050_summary = build_etf0050_summary()

    # 精簡保留各追蹤個股近 35 交易日收盤價，供前端自動計算「影子模擬（不停損抱 11 天）」零額外 API 呼叫
    recent_closes: Dict[str, List[List[Any]]] = {
        t: [[row[0], round(float(row[4]), 2)] for row in bars_cache.get(t, [])[-35:]]
        for t in all_tickers
        if bars_cache.get(t)
    }

    curr_light = twii_summary["traffic_light"]
    curr_rule = rules_cfg.get("regimes", DEFAULT_RULES_CONFIG["regimes"]).get(
        curr_light, DEFAULT_RULES_CONFIG["regimes"]["unknown"]
    )
    pick_limit = int(curr_rule.get("pick_limit", 0 if curr_light in ("red", "unknown") else 10))
    allowed_modes = curr_rule.get("allowed_modes", [])

    active_watch_picks: List[Dict[str, Any]] = []
    if curr_light in ("red", "unknown") or pick_limit <= 0 or not allowed_modes:
        # 紅燈停做：不提供 B 純外資買進標的，空手等待
        active_watch_picks = []
    else:
        used_codes = set()
        # 正式池（≥3日）優先於備選池（2日），同層內發動型優先於打底型（皆已過 OBV 硬過濾）
        primary_pool = (
            [p for p in mode_c_picks if not p.get("is_backup")]
            + [p for p in mode_d_picks if not p.get("is_backup")]
        )
        backup_pool = (
            [p for p in mode_c_picks if p.get("is_backup")]
            + [p for p in mode_d_picks if p.get("is_backup")]
        )
        primary_pool.sort(key=lambda p: (0 if p.get("pattern_type") == "breakout" else 1, 0 if p.get("mode") == "C" else 1, p.get("rank", 99)))
        backup_pool.sort(key=lambda p: (0 if p.get("pattern_type") == "breakout" else 1, 0 if p.get("mode") == "C" else 1, p.get("rank", 99)))
        for p in primary_pool + backup_pool:
            if len(active_watch_picks) >= pick_limit:
                break
            if p["code"] not in used_codes:
                active_watch_picks.append({**p, "rank": len(active_watch_picks) + 1})
                used_codes.add(p["code"])

    top3_trust_picks = active_watch_picks
    valid_stock_count = sum(1 for s in stocks_out.values() if s["has_data"])
    fallback_mode = "finmind_and_official" if use_finmind else "official_t86_mi_index_fallback"

    expected_td = expected_taipei_trade_date(now_tpe)
    expected_iso = expected_td.isoformat()
    days_stale = max(0, (now_tpe.date() - ref_date).days)
    stale_reasons: List[str] = []
    if ref_date < expected_td:
        if days_stale > 4:
            stale_reasons.append(
                f"數據交易日 {today_iso} 已落後 {days_stale} 天（預期最新交易日 {expected_iso}），請檢查盤後排程或官方來源"
            )
        else:
            stale_reasons.append(
                f"數據交易日 {today_iso} 落後預期交易日 {expected_iso}（距今 {days_stale} 天；若今日休市請忽略）"
            )
    if not twse_quotes:
        stale_reasons.append(f"上市行情(TWSE)抓取失敗（{twse_meta.get('error') or 'unavailable'}）")
    if not tpex_quotes:
        stale_reasons.append(f"上櫃行情(TPEX)抓取失敗（{tpex_meta.get('error') or 'unavailable'}）")
    if twse_date and tpex_date and twse_date != tpex_date:
        stale_reasons.append(f"上市({twse_date})與上櫃({tpex_date})收盤日期不一致")

    is_stale_flag = len(stale_reasons) > 0
    stale_reason_text = "；".join(stale_reasons) if stale_reasons else None

    output_payload = {
        "schema_version": 6,
        "status": "ok" if valid_stock_count > 0 else "no_market_data",
        "last_updated_taipei": now_tpe.strftime("%Y-%m-%d %H:%M:%S"),
        "trade_date": today_iso,
        "trading_dates": trading_dates,
        "data_integrity": {
            "total_tracked_tickers": len(all_tickers),
            "fixed_sector_tickers": len(all_sector_tickers),
            "liquidity_top100_tickers": len(liquidity_top100),
            "valid_price_tickers": valid_stock_count,
            "missing_price_tickers": [t for t, s in stocks_out.items() if not s["has_data"]],
            "twse_source": "ok" if twse_quotes else "unavailable",
            "twse_trade_date": twse_date,
            "twse_endpoint": twse_meta.get("endpoint"),
            "twse_error": twse_meta.get("error"),
            "tpex_source": "ok" if tpex_quotes else "unavailable",
            "tpex_trade_date": tpex_date,
            "tpex_endpoint": tpex_meta.get("endpoint"),
            "tpex_error": tpex_meta.get("error"),
            "price_source": "finmind" if use_finmind else "official_twse_tpex",
            "finmind_trade_date": finmind_date,
            "finmind_probe_date": fm_client.probe_date,
            "finmind_daily_error": fm_client.daily_error,
            "official_trade_date": official_date,
            "expected_trade_date": expected_iso,
            "finmind_status": fm_client.status,
            "finmind_requests_made": fm_client.requests_made,
            "fallback_mode": fallback_mode,
            "trust_history_days": len(sorted_insti_dates),
            "insti_history_days": len(sorted_insti_dates),
            "etf0050_history_days": len(etf0050_summary["history"]),
            "days_stale": days_stale,
            "is_stale": is_stale_flag,
            "stale_reason": stale_reason_text,
            "last_attempt_taipei": now_tpe.strftime("%Y-%m-%d %H:%M:%S"),
        },
        "market": {
            "twii": twii_summary,
            "twoii": twoii_summary,
            "summary": market_summary,
        },
        "benchmarks": {
            "etf_0050": etf0050_summary,
        },
        "recent_closes": recent_closes,
        "mode_c_picks": mode_c_picks,
        "mode_d_picks": mode_d_picks,
        "mode_b_picks": mode_b_picks,
        "active_watch_picks": active_watch_picks,
        "mode_counts": {
            "C": len(mode_c_primary) + len(mode_c_backup),
            "D": len(mode_d_primary) + len(mode_d_backup),
            "B": len(mode_b_primary) + len(mode_b_backup),
            "C_primary": len(mode_c_primary),
            "C_backup": len(mode_c_backup),
            "D_primary": len(mode_d_primary),
            "D_backup": len(mode_d_backup),
            "B_primary": len(mode_b_primary),
            "B_backup": len(mode_b_backup),
            "C_obv_excluded": mode_c_obv_excl,
            "D_obv_excluded": mode_d_obv_excl,
            "B_obv_excluded": mode_b_obv_excl,
        },
        "top3_trust_picks": top3_trust_picks,
        "trust_qualified_count": len(trust_qualified),
        "watchlist": watchlist,
        "sectors": sectors_out,
        "stocks": stocks_out,
    }

    _write_public_data_json(output_payload)
    print(
        f"完成！交易日 {today_iso} | 追蹤池={len(all_tickers)}檔(固定{len(all_sector_tickers)}+流動性前{len(liquidity_top100)}去重) "
        f"| TWII={twii_summary['close']} vs 20MA={twii_summary['ma20']} | 燈號={twii_summary['traffic_light']} "
        f"| C雙共振={len(mode_c_primary)}正+{len(mode_c_backup)}備(OBV剔除{mode_c_obv_excl}) / "
        f"D三法人={len(mode_d_primary)}正+{len(mode_d_backup)}備(OBV剔除{mode_d_obv_excl}) / "
        f"B純外資={len(mode_b_primary)}正+{len(mode_b_backup)}備(OBV剔除{mode_b_obv_excl}) "
        f"| 觀察池({len(active_watch_picks)}檔)={[p['mode'] + ('備' if p.get('is_backup') else '') + ':' + p['code'] + p['name'] for p in active_watch_picks]}"
    )


if __name__ == "__main__":
    main()
