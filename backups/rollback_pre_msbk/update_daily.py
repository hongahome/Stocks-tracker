#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
台股日線波段、基本面逆勢與飆股戰情室 — 盤後自動運算腳本
最高鐵律：零幻想／無數據直說。
- 交易日與當日行情以 FinMind (TaiwanStockPrice，週一至五 17:30 更新) 為準，FinMind 無資料或落後時才退回證交所 (TWSE) / 櫃買中心 (TPEX) 官方 OpenData (官方全市場檔常晚至半夜才換日)；缺漏歷史 K 棒才以 yfinance (auto_adjust=False) 補齊。
- 整合 FinMind API (透過環境變數 FINMIND_TOKEN)，若未設定或額度耗盡，主程式不中斷，缺漏欄位明確標註無資料。
- 支援 history_cache.json 增量快取，每日盤後僅追加最新收盤並回補新增觀察股歷史。
"""

from __future__ import annotations

import datetime as dt
import json
import math
import os
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
import requests
import urllib3
import yfinance as yf

urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)

TZ_TAIPEI = dt.timezone(dt.timedelta(hours=8))
ROOT_DIR = Path(__file__).resolve().parent
WATCHLIST_PATH = ROOT_DIR / "watchlist.json"
CACHE_PATH = ROOT_DIR / "history_cache.json"
OUTPUT_ROOT_PATH = ROOT_DIR / "data.json"
OUTPUT_PUBLIC_PATH = ROOT_DIR / "public" / "data.json"

MAX_HISTORY_DAYS = 270
REQ_TIMEOUT = 15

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

# 市場別參考對照表（官方 API 若成功會自動覆寫更新）
KNOWN_TPEX_TICKERS = {
    "1560", "3081", "3105", "3131", "3163", "3260", "3324", "3363", "3374",
    "3518", "3581", "3664", "3680", "3707", "4967", "4973", "4977", "4979",
    "4991", "5289", "5351", "5483", "6112", "6148", "6182", "6187", "6217",
    "6223", "6245", "6274", "6488", "6510", "6515", "6640", "6683", "6690",
    "6752", "6806", "6865", "7765", "7828", "8088", "8121", "8155", "8271",
    "8277", "8299"
}

SESSION = requests.Session()
SESSION.headers.update({
    "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
    "Accept": "application/json, text/plain, */*",
})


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


def round_opt(val: Optional[float], digits: int = 2) -> Optional[float]:
    if val is None or math.isnan(val) or math.isinf(val):
        return None
    return round(float(val), digits)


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
    return None


def get_json(url: str, params: Optional[dict] = None) -> Optional[Any]:
    try:
        resp = SESSION.get(url, params=params, timeout=REQ_TIMEOUT, verify=False)
        if resp.status_code == 200:
            return resp.json()
    except Exception:
        return None
    return None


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
    if not CACHE_PATH.exists():
        return {"bars": {}, "market_bars": {}, "fundamentals": {}, "names": {}, "markets": {}}
    try:
        data = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        if isinstance(data, dict):
            data.setdefault("bars", {})
            data.setdefault("market_bars", {})
            data.setdefault("fundamentals", {})
            data.setdefault("names", {})
            data.setdefault("markets", {})
            return data
    except Exception:
        pass
    return {"bars": {}, "market_bars": {}, "fundamentals": {}, "names": {}, "markets": {}}


def save_cache(cache: Dict[str, Any]) -> None:
    CACHE_PATH.write_text(json.dumps(cache, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


# ==============================================================================
# 1. 官方全市場資料抓取 (TWSE / TPEX OpenData)
# ==============================================================================

def fetch_twse_daily_all() -> Tuple[Optional[str], Dict[str, Dict[str, Any]]]:
    """證交所每日收盤行情全市場 OpenData"""
    res: Dict[str, Dict[str, Any]] = {}
    trade_date: Optional[str] = None
    data = get_json("https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL")
    if isinstance(data, list) and len(data) > 0:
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
    return trade_date, res


def fetch_tpex_daily_all() -> Tuple[Optional[str], Dict[str, Dict[str, Any]]]:
    """櫃買中心每日收盤行情全市場 OpenData"""
    res: Dict[str, Dict[str, Any]] = {}
    trade_date: Optional[str] = None
    data = get_json("https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes")
    if isinstance(data, list) and len(data) > 0:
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
    return trade_date, res


def fetch_twse_tpex_indices() -> Dict[str, Optional[Dict[str, Any]]]:
    """抓取加權指數與櫃買指數最新收盤"""
    out: Dict[str, Optional[Dict[str, Any]]] = {"TWII": None, "TWOII": None}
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


def fetch_official_market_summary(twse_quotes: Dict[str, Any], tpex_quotes: Dict[str, Any]) -> Dict[str, Any]:
    """從官方盤後數據計算大盤漲跌/漲跌停家數與市場法人/融資彙總"""
    summary: Dict[str, Any] = {
        "twse_up": None, "twse_flat": None, "twse_down": None,
        "tpex_up": None, "tpex_flat": None, "tpex_down": None,
        "foreign_net_billion": None, "trust_net_billion": None, "dealer_net_billion": None,
        "twse_margin_billion": None, "twse_margin_chg_billion": None,
        "tpex_margin_billion": None, "tpex_margin_chg_billion": None,
        "taifex_foreign_net_oi": None, "vix": None,
    }

    # 以普通股4位數代號粗統計漲跌平（若有）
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
        u, f, d = count_breadth(twse_quotes)
        summary["twse_up"], summary["twse_flat"], summary["twse_down"] = u, f, d
    if tpex_quotes:
        u, f, d = count_breadth(tpex_quotes)
        summary["tpex_up"], summary["tpex_flat"], summary["tpex_down"] = u, f, d

    # 證交所三大法人買賣金額 (BFI82U)
    bfi = get_json("https://www.twse.com.tw/rwd/zh/fund/BFI82U?response=json")
    if isinstance(bfi, dict) and bfi.get("stat") == "OK":
        rows = bfi.get("data", [])
        f_net = t_net = d_net = 0.0
        found = False
        for r in rows:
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

    # 證交所信用交易融資彙總 (MI_MARGN)
    marg = get_json("https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?selectType=MS&response=json")
    if isinstance(marg, dict) and marg.get("stat") == "OK":
        tables = marg.get("tables", [])
        for tb in tables:
            for r in tb.get("data", []):
                if len(r) >= 6 and "融資金額" in str(r[0]):
                    prev_m = safe_float(r[4])
                    curr_m = safe_float(r[5])
                    if curr_m is not None:
                        # 單位：千元 -> 億元
                        summary["twse_margin_billion"] = round(curr_m / 1e5, 2)
                        if prev_m is not None:
                            summary["twse_margin_chg_billion"] = round((curr_m - prev_m) / 1e5, 2)

    # 櫃買三大法人彙總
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
    """從 TWSE/TPEX 官方 OpenData 免費批量抓取：股本、月營收 YoY、注意/處置狀態、個股三大法人"""
    meta: Dict[str, Dict[str, Any]] = {t: {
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
    } for t in target_tickers}
    target_set = set(target_tickers)

    # 1. 上市/上櫃 公司基本資料 (股本)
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

    # 2. 上市/上櫃 月營收 YoY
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

    # 3. 上市/上櫃 處置股與注意股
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

    # 4. 上市/上櫃 個股三大法人買賣超 (張數)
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

    # 5. 上櫃個股融資餘額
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


# ==============================================================================
# 2. yfinance 歷史 K 棒補齊 (僅未還原實際成交價 Close, 不使用 Adj Close)
# ==============================================================================

def fetch_yf_history(symbol: str, period: str = "420d") -> List[List[Any]]:
    """抓取未還原歷史 K 棒: [date, open, high, low, close, volume, value]"""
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


# ==============================================================================
# 3. FinMind API 精準補齊 (買賣家數差、籌碼集中度、季報毛利率/營益率)
# ==============================================================================

class FinMindClient:
    BASE_URL = "https://api.finmindtrade.com/api/v4/data"

    def __init__(self, token: Optional[str]) -> None:
        self.token = (token or "").strip()
        self.status = "no_token" if not self.token else "ok"
        self.requests_made = 0
        self.quota_exhausted = False

    def query(self, dataset: str, data_id: str, start_date: str, end_date: Optional[str] = None) -> Optional[List[Dict[str, Any]]]:
        if not self.token or self.quota_exhausted:
            return None
        try:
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
            resp = SESSION.get(
                self.BASE_URL,
                params=params,
                timeout=REQ_TIMEOUT,
            )
            if resp.status_code in (402, 429):
                self.quota_exhausted = True
                self.status = "quota_exhausted"
                return None
            if resp.status_code != 200:
                return None
            payload = resp.json()
            msg = str(payload.get("msg", "")).lower()
            if "limit" in msg or "quota" in msg or "upper" in msg:
                self.quota_exhausted = True
                self.status = "quota_exhausted"
                return None
            data = payload.get("data")
            return data if isinstance(data, list) else None
        except Exception:
            return None


def fetch_finmind_daily_all(
    fm: FinMindClient, tickers: List[str], now_tpe: dt.datetime
) -> Tuple[Optional[str], Dict[str, Dict[str, Any]]]:
    """以 FinMind TaiwanStockPrice 決定最新交易日並抓當日全市場行情。

    先以 2330 探測最新交易日 (FinMind 週一至五 17:30 更新，通常當晚已有
    當天資料；證交所 STOCK_DAY_ALL 則常晚至半夜才換日)，再以不帶 data_id
    的全市場查詢一次抓齊當日所有個股。無 Token / 無資料 / 覆蓋率太低時
    回傳 (None, {})，由呼叫端退回官方 TWSE/TPEX 資料，絕不偽造。
    """
    if not fm.token:
        return None, {}
    probe_start = (now_tpe.date() - dt.timedelta(days=10)).isoformat()
    probe_rows = fm.query("TaiwanStockPrice", "2330", probe_start)
    if not probe_rows:
        return None, {}
    valid_dates = [
        str(r.get("date", ""))
        for r in probe_rows
        if str(r.get("date", "")) and (safe_float(r.get("close")) or 0) > 0
    ]
    if not valid_dates:
        return None, {}
    finmind_date = max(valid_dates)
    # 不帶 data_id = 當日全市場 (上市+上櫃+興櫃) 一次抓齊
    rows = fm.query("TaiwanStockPrice", "", finmind_date, end_date=finmind_date)
    if not rows:
        return None, {}
    wanted = set(tickers)
    res: Dict[str, Dict[str, Any]] = {}
    for row in rows:
        code = str(row.get("stock_id", "")).strip()
        if code not in wanted or str(row.get("date", "")) != finmind_date:
            continue
        close = safe_float(row.get("close"))
        vol = safe_float(row.get("Trading_Volume"))
        # close=0 代表當日無成交價公佈 (停牌/無成交)，不寫入假 K 棒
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
    # 覆蓋不到半數追蹤股視為資料不完整，整批不用、退回官方
    if len(res) < max(1, len(tickers) // 2):
        print(f"FinMind {finmind_date} 僅覆蓋 {len(res)}/{len(tickers)} 檔，退回官方資料")
        return None, {}
    return finmind_date, res


def enrich_with_finmind(
    fm: FinMindClient,
    tickers: List[str],
    cache: Dict[str, Any],
    meta: Dict[str, Dict[str, Any]],
    today_iso: str,
) -> Dict[str, Dict[str, Any]]:
    """透過 FinMind 取得買賣家數差、籌碼集中度與季報毛利率/營益率；失敗或無 Token 時絕不偽造"""
    fm_data: Dict[str, Dict[str, Any]] = {t: {
        "broker_diff_1d": None,
        "broker_diff_5d": None,
        "chip_concentration_5d": None,
        "gross_margin_pct": None,
        "operating_margin_pct": None,
        "fin_quarter": None,
        "finmind_note": "未設定 FINMIND_TOKEN，請改手動核對" if not fm.token else "API 無資料，請改手動核對",
    } for t in tickers}

    if not fm.token:
        return fm_data

    start_chip = (dt.date.fromisoformat(today_iso) - dt.timedelta(days=14)).isoformat()
    start_fin = (dt.date.fromisoformat(today_iso) - dt.timedelta(days=200)).isoformat()
    current_quarter_tag = f"{today_iso[:4]}-Q{(int(today_iso[5:7]) - 1) // 3 + 1}"

    fund_cache = cache.setdefault("fundamentals", {})

    for t in tickers:
        if fm.quota_exhausted:
            fm_data[t]["finmind_note"] = "FinMind API 額度已耗盡，請改手動核對"
            continue

        # A. 季報毛利率 & 營益率 (同季度快取，不重複耗額度)
        cached_f = fund_cache.get(t)
        if cached_f and cached_f.get("checked_quarter") == current_quarter_tag:
            fm_data[t]["gross_margin_pct"] = cached_f.get("gross_margin_pct")
            fm_data[t]["operating_margin_pct"] = cached_f.get("operating_margin_pct")
            fm_data[t]["fin_quarter"] = cached_f.get("fin_quarter")
        else:
            fin_rows = fm.query("TaiwanStockFinancialStatements", t, start_fin)
            if fin_rows:
                # 彙整最近一期季度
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

        # B. 若官方缺失，補齊三大法人 / 融資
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

        # C. 分點買賣家數差 & 籌碼集中度 (需看權限是否提供 TaiwanStockTradingDailyReport)
        if not fm.quota_exhausted:
            tdr_rows = fm.query("TaiwanStockTradingDailyReport", t, start_chip)
            if tdr_rows:
                by_day: Dict[str, List[Dict[str, Any]]] = {}
                for r in tdr_rows:
                    d = str(r.get("date", ""))
                    if d:
                        by_day.setdefault(d, []).append(r)
                days_sorted = sorted(by_day.keys())[-5:]
                if days_sorted:
                    daily_diffs = []
                    top_net_sum = 0.0
                    vol_sum = 0.0
                    for d in days_sorted:
                        brokers = by_day[d]
                        net_by_broker: Dict[str, float] = {}
                        day_buy_vol = 0.0
                        for b in brokers:
                            sec_id = str(b.get("securities_trader_id", ""))
                            buy_v = safe_float(b.get("buy")) or 0.0
                            sell_v = safe_float(b.get("sell")) or 0.0
                            net_by_broker[sec_id] = net_by_broker.get(sec_id, 0.0) + (buy_v - sell_v)
                            day_buy_vol += buy_v
                        buy_cnt = sum(1 for v in net_by_broker.values() if v > 0)
                        sell_cnt = sum(1 for v in net_by_broker.values() if v < 0)
                        daily_diffs.append(buy_cnt - sell_cnt)
                        sorted_nets = sorted(net_by_broker.values(), reverse=True)
                        top15_buy = sum(x for x in sorted_nets[:15] if x > 0)
                        top15_sell = sum(-x for x in sorted_nets[-15:] if x < 0)
                        top_net_sum += (top15_buy - top15_sell)
                        vol_sum += day_buy_vol
                    fm_data[t]["broker_diff_1d"] = daily_diffs[-1]
                    fm_data[t]["broker_diff_5d"] = sum(daily_diffs)
                    if vol_sum > 0:
                        fm_data[t]["chip_concentration_5d"] = round(top_net_sum / vol_sum * 100.0, 2)
                    fm_data[t]["finmind_note"] = "ok"

        if fm_data[t]["finmind_note"] != "ok" and fm_data[t]["gross_margin_pct"] is not None:
            fm_data[t]["finmind_note"] = "季報已取得；分點買賣家數差 API 無權限或無資料，請改手動核對"

        time.sleep(0.05)

    return fm_data


# ==============================================================================
# 4. 日線技術指標、股性自適應門檻、OBV、RS 與修復階段運算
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
    curr_ma = float(np.mean(closes[-period:]))
    curr_close = closes[-1]
    dist_pct = (curr_close - curr_ma) / curr_ma * 100.0 if curr_ma != 0 else 0.0
    pos = "above" if curr_close >= curr_ma else "below"

    # 近 5 日方向 (比較今天與 5 日前 MA)
    dir_5d: Optional[str] = None
    if n >= period + 4:
        prev_ma = float(np.mean(closes[-period - 4:-4]))
        slope_pct = (curr_ma - prev_ma) / prev_ma * 100.0 if prev_ma != 0 else 0.0
        if slope_pct > 0.15:
            dir_5d = "up"
        elif slope_pct < -0.15:
            dir_5d = "down"
        else:
            dir_5d = "flat"

    # 明日扣抵價 C(t - N + 1) 即為目前這段 N 根均線裡最舊那根 closes[-period]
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

    # 若連 MA20 都算不出來，資料不足，暫不判定
    if ma20["value"] is None or ma5["value"] is None:
        return None, None

    # 上方第一道壓力線 (找大於目前收盤價且距離最近的主要均線，優先觀察 MA20/mid/120/240)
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

    # 階段 I ～ VI 階梯判定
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


def compute_stock_indicators(
    code: str,
    name: str,
    market: str,
    bars: List[List[Any]],
    market_bars: List[List[Any]],
    meta_info: Dict[str, Any],
    fm_info: Dict[str, Any],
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

    n = len(closes)
    close = closes[-1]
    prev_close = closes[-2] if n >= 2 else None
    change_pct = ((close - prev_close) / prev_close * 100.0) if prev_close else None
    prev_high = highs[-2] if n >= 2 else None
    prev_low = lows[-2] if n >= 2 else None

    # 均線群 (5, 10, 20, 47, 60, 120, 240)
    mas: Dict[int, Dict[str, Any]] = {p: calc_sma_block(closes, p) for p in [5, 10, 20, 47, 60, 120, 240]}

    # 短三線糾結度
    short_entangle: Optional[float] = None
    if mas[5]["value"] and mas[10]["value"] and mas[20]["value"]:
        vals_3 = [mas[5]["value"], mas[10]["value"], mas[20]["value"]]
        short_entangle = round((max(vals_3) - min(vals_3)) / mas[20]["value"] * 100.0, 2)

    # ATR(14) & 股性自適應乖離門檻
    atr14_pct: Optional[float] = None
    if n >= 15:
        trs = []
        for i in range(1, n):
            tr = max(highs[i] - lows[i], abs(highs[i] - closes[i - 1]), abs(lows[i] - closes[i - 1]))
            trs.append(tr)
        atr14 = float(np.mean(trs[-14:]))
        atr14_pct = round(atr14 / close * 100.0, 2) if close > 0 else None

    ma20_bias_pct = mas[20]["dist_pct"]
    adaptive_bias_threshold: Optional[float] = None
    bias_60d_p85: Optional[float] = None
    if n >= 60:
        pos_biases = []
        for idx in range(n - 40, n):
            if idx >= 19:
                m20_i = float(np.mean(closes[idx - 19:idx + 1]))
                if m20_i > 0:
                    b_i = (closes[idx] - m20_i) / m20_i * 100.0
                    if b_i > 0:
                        pos_biases.append(b_i)
        if len(pos_biases) >= 8:
            bias_60d_p85 = round(float(np.percentile(pos_biases, 85)), 2)
    if bias_60d_p85 is not None or atr14_pct is not None:
        cands = [x for x in [bias_60d_p85, (2.5 * atr14_pct) if atr14_pct is not None else None] if x is not None]
        if cands:
            adaptive_bias_threshold = round(max(cands), 2)

    stage_60, res_60 = determine_stage_and_resistance(close, mas, 60, atr14_pct)
    stage_47, res_47 = determine_stage_and_resistance(close, mas, 47, atr14_pct)

    # OBV & OBV20
    obv_status: Optional[str] = None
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
        obv20_val = float(np.mean(obv_series[-20:]))
        prev_obv = obv_series[-2]
        prev_obv20 = float(np.mean(obv_series[-21:-1]))
        if obv_val > obv20_val and prev_obv <= prev_obv20:
            obv_status = "剛上穿"
        elif obv_val > obv20_val:
            obv_status = "持續在上方"
        else:
            obv_status = "在下方"

    # 報酬率 3D / 10D / 30D
    ret_3d = round((close / closes[-4] - 1.0) * 100.0, 2) if n >= 4 and closes[-4] > 0 else None
    ret_10d = round((close / closes[-11] - 1.0) * 100.0, 2) if n >= 11 and closes[-11] > 0 else None
    ret_30d = round((close / closes[-31] - 1.0) * 100.0, 2) if n >= 31 and closes[-31] > 0 else None

    # 對大盤 RS 比值線與 3D / 10D 超額報酬
    rs_market_dir: Optional[str] = None
    excess_3d: Optional[float] = None
    excess_10d: Optional[float] = None
    rs_10d_up: Optional[bool] = None
    low_20d = min(lows[-20:]) if n >= 20 else min(lows)
    prior_20d_low = min(lows[-25:-5]) if n >= 25 else None
    stock_broke_low = (prior_20d_low is not None and min(lows[-5:]) < prior_20d_low)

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

    # 成交量能 / 無量硬拉輔助警示
    vol_ma5 = float(np.mean(vols[-6:-1])) if n >= 6 else None
    val_ma5 = float(np.mean(vals[-6:-1])) if n >= 6 else None
    low_liquidity_flag = bool(val_ma5 is not None and val_ma5 < 20_000_000)  # 近5日均成交值 < 2,000萬
    is_limit_up = bool(change_pct is not None and change_pct >= 9.4 and abs(close - highs[-1]) < 1e-6)
    volumeless_surge_flag = bool(
        change_pct is not None and change_pct > 4.0 and not is_limit_up
        and vol_ma5 is not None and vol_ma5 > 0 and vols[-1] < vol_ma5 * 0.6
    )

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
        "short_entangle_pct": short_entangle,
        "atr14_pct": atr14_pct,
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


def main() -> None:
    now_tpe = dt.datetime.now(TZ_TAIPEI)
    print(f"[{now_tpe.isoformat()}] 開始執行台股盤後自動運算...")

    watchlist = load_watchlist()
    cache = load_cache()

    all_sector_tickers = []
    for sec in FIXED_SECTORS:
        for t in sec["tickers"]:
            if t not in all_sector_tickers:
                all_sector_tickers.append(t)

    all_tickers = list(all_sector_tickers)
    for w in watchlist:
        if w not in all_tickers:
            all_tickers.append(w)

    # 1. 官方盤後全市場行情 & 大盤指數
    twse_date, twse_quotes = fetch_twse_daily_all()
    tpex_date, tpex_quotes = fetch_tpex_daily_all()
    indices_today = fetch_twse_tpex_indices()
    market_summary = fetch_official_market_summary(twse_quotes, tpex_quotes)

    # 1b. 交易日與當日行情以 FinMind 為準：FinMind 日期 >= 官方日期才採用，
    # FinMind 無資料/落後/額度耗盡時退回官方 TWSE/TPEX (舊行為)。
    fm_client = FinMindClient(os.environ.get("FINMIND_TOKEN"))
    finmind_date, finmind_quotes = fetch_finmind_daily_all(fm_client, all_tickers, now_tpe)
    official_date = max([d for d in (twse_date, tpex_date) if d], default=None)
    use_finmind = bool(finmind_date and finmind_quotes and (official_date is None or finmind_date >= official_date))
    if not use_finmind:
        finmind_quotes = {}
    print(
        f"交易日來源：{'FinMind ' + str(finmind_date) if use_finmind else '官方 TWSE/TPEX ' + str(official_date)}"
        f"（FinMind 日期 {finmind_date}、官方日期 {official_date}、FinMind 覆蓋 {len(finmind_quotes)}/{len(all_tickers)} 檔）"
    )

    # 更新大盤指數歷史快取 (TWII / TWOII)
    mkt_bars_cache = cache.setdefault("market_bars", {})
    for m_key, yf_sym in [("TWII", "^TWII"), ("TWOII", "^TWOII")]:
        bars = mkt_bars_cache.get(m_key, [])
        if len(bars) < 60:
            fetched = fetch_yf_history(yf_sym, period="420d")
            if fetched:
                bars = fetched
        idx_info = indices_today.get(m_key)
        if idx_info and isinstance(idx_info.get("history"), list):
            for h_row in idx_info["history"]:
                h_d = roc_to_iso(str(h_row.get("Date", "")))
                h_c = safe_float(h_row.get("Close"))
                if h_d and h_c is not None:
                    bars = merge_bar(bars, {
                        "date": h_d,
                        "open": safe_float(h_row.get("Open")) or h_c,
                        "high": safe_float(h_row.get("High")) or h_c,
                        "low": safe_float(h_row.get("Low")) or h_c,
                        "close": h_c,
                        "volume": 0,
                        "value": 0,
                    })
        elif idx_info and idx_info.get("date") and idx_info.get("close"):
            bars = merge_bar(bars, {
                "date": idx_info["date"],
                "open": idx_info["close"],
                "high": idx_info["close"],
                "low": idx_info["close"],
                "close": idx_info["close"],
                "volume": 0,
                "value": 0,
            })
        # 若櫃買歷史仍不足 11 日，暫以加權同日序列作比值對齊備援不覆寫原收盤點數
        mkt_bars_cache[m_key] = bars

    # 判斷近期大盤是否破底（近 5 日低點 < 前 20 日區間低點）
    market_broke_low = {"TWII": False, "TWOII": False}
    for m_key in ["TWII", "TWOII"]:
        mb = mkt_bars_cache.get(m_key, [])
        if len(mb) >= 25:
            prior_low = min(float(x[3]) for x in mb[-25:-5])
            recent_low = min(float(x[3]) for x in mb[-5:])
            market_broke_low[m_key] = recent_low < prior_low

    # 2. 更新個股歷史 K 棒快取 & 決定上市/上櫃別
    bars_cache = cache.setdefault("bars", {})
    names_cache = cache.setdefault("names", {})
    markets_cache = cache.setdefault("markets", {})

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

        # 冷啟動或新增觀察股時從 yfinance 補齊未還原歷史 K 棒
        if len(existing) < 250:
            yf_sym = f"{t}.TWO" if mkt == "TPEX" else f"{t}.TW"
            fetched = fetch_yf_history(yf_sym, period="420d")
            if not fetched and mkt == "TWSE":
                # 嘗試切換 .TWO
                fetched2 = fetch_yf_history(f"{t}.TWO", period="420d")
                if fetched2:
                    fetched = fetched2
                    markets_cache[t] = "TPEX"
            if fetched:
                by_d = {row[0]: row for row in fetched}
                for row in existing:
                    by_d[row[0]] = row
                existing = [by_d[k] for k in sorted(by_d.keys())][-MAX_HISTORY_DAYS:]

        # 當日 K 棒以 FinMind 為準，FinMind 缺該檔時才用官方報價
        merge_q = finmind_quotes.get(t) or q
        if merge_q and merge_q.get("date"):
            existing = merge_bar(existing, merge_q)

        bars_cache[t] = existing

    # 3. 抓取官方免費基本面/籌碼/注意處置 + FinMind 補齊
    today_iso = (finmind_date if use_finmind else None) or twse_date or tpex_date or now_tpe.date().isoformat()
    meta_map = fetch_official_stock_metadata(all_tickers)
    fm_map = enrich_with_finmind(fm_client, all_tickers, cache, meta_map, today_iso)

    save_cache(cache)

    # 4. 計算全體個股指標
    stocks_out: Dict[str, Any] = {}
    for t in all_tickers:
        mkt = markets_cache.get(t, "TWSE")
        mkt_bars = mkt_bars_cache.get("TWOII" if mkt == "TPEX" else "TWII", [])
        stocks_out[t] = compute_stock_indicators(
            code=t,
            name=names_cache.get(t, t),
            market=mkt,
            bars=bars_cache.get(t, []),
            market_bars=mkt_bars,
            meta_info=meta_map[t],
            fm_info=fm_map[t],
        )

    # 5. 計算 15 個固定族群統計 (不可更換分母) + 族群內 10D/30D 前 3 名 + 個股對族群 RS
    sectors_out: List[Dict[str, Any]] = []
    stock_best_ranks: Dict[str, Dict[str, Any]] = {t: {"top3_10d": [], "top3_30d": [], "sectors": []} for t in all_tickers}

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

        # 單股成交值集中度警示
        top_conc_ticker = None
        top_conc_pct = None
        if total_val_b > 0 and valid_members:
            top_m = max(valid_members, key=lambda x: x.get("value_billion") or 0.0)
            top_conc_ticker = top_m["code"]
            top_conc_pct = round((top_m.get("value_billion") or 0.0) / total_val_b * 100.0, 1)

        # 等權族群對大盤 5 日平均超額動能 (RS趨勢)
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

        # 族群內 10D / 30D 漲幅前 3 名 (大哥/二哥/三弟)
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

    # 回填個股所屬族群與前3名標籤、抗跌領先標籤
    sector_by_name = {s["name"]: s for s in sectors_out}
    for t, s in stocks_out.items():
        ranks = stock_best_ranks[t]
        s["sectors"] = ranks["sectors"]
        s["top3_10d_sectors"] = ranks["top3_10d"]
        s["top3_30d_sectors"] = ranks["top3_30d"]
        s["is_sector_top3"] = bool(ranks["top3_10d"] or ranks["top3_30d"])

        # 對所屬主族群的 10D 相對強弱方向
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
            s["anti_drop_leader"] = None  # 大盤近期未破底或無資料，不硬亮假標籤

        s["is_bull_30d_50pct"] = bool(s.get("ret_30d") is not None and s["ret_30d"] >= 50.0)
        s["is_bear_drop_20pct"] = bool(
            (s.get("ret_10d") is not None and s["ret_10d"] <= -20.0)
            or (s.get("ret_30d") is not None and s["ret_30d"] <= -20.0)
        )

    # 組裝大盤指數摘要
    def latest_idx_summary(m_key: str) -> Dict[str, Any]:
        mb = mkt_bars_cache.get(m_key, [])
        if not mb:
            return {"close": None, "change_pct": None, "date": None, "broke_20d_low": None}
        c = float(mb[-1][4])
        prev = float(mb[-2][4]) if len(mb) >= 2 else None
        pct = round((c - prev) / prev * 100.0, 2) if prev else None
        return {
            "close": round(c, 2),
            "change_pct": pct,
            "date": mb[-1][0],
            "broke_20d_low": market_broke_low.get(m_key, False),
        }

    valid_stock_count = sum(1 for s in stocks_out.values() if s["has_data"])
    output_payload = {
        "schema_version": 1,
        "status": "ok" if valid_stock_count > 0 else "no_market_data",
        "last_updated_taipei": now_tpe.strftime("%Y-%m-%d %H:%M:%S"),
        "trade_date": today_iso,
        "data_integrity": {
            "total_tracked_tickers": len(all_tickers),
            "valid_price_tickers": valid_stock_count,
            "missing_price_tickers": [t for t, s in stocks_out.items() if not s["has_data"]],
            "twse_source": "ok" if twse_quotes else "unavailable",
            "tpex_source": "ok" if tpex_quotes else "unavailable",
            "price_source": "finmind" if use_finmind else "official_twse_tpex",
            "finmind_trade_date": finmind_date,
            "official_trade_date": official_date,
            "finmind_status": fm_client.status,
            "finmind_requests_made": fm_client.requests_made,
        },
        "market": {
            "twii": latest_idx_summary("TWII"),
            "twoii": latest_idx_summary("TWOII"),
            "summary": market_summary,
        },
        "watchlist": watchlist,
        "sectors": sectors_out,
        "stocks": stocks_out,
    }

    text = json.dumps(output_payload, ensure_ascii=False, indent=2)
    OUTPUT_ROOT_PATH.write_text(text, encoding="utf-8")
    OUTPUT_PUBLIC_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUTPUT_PUBLIC_PATH.write_text(text, encoding="utf-8")
    print(f"完成！有效個股 {valid_stock_count}/{len(all_tickers)}，FinMind 狀態：{fm_client.status}")


if __name__ == "__main__":
    main()
