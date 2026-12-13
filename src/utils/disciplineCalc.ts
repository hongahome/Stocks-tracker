import { RULES_CONFIG, RegimeRule, getRegimeRule } from '../constants/rulesConfig';
import {
  BlueprintCard,
  BossQuote,
  MarketDataPayload,
  MarketTemperatureEntry,
  ScreeningMode,
  StockRecord,
  StoppedReclaimWatch,
  Top3TrustPick,
  TrafficLightState,
} from '../types/warroom';

export type TemperatureZone = 'extreme_cold' | 'cold' | 'neutral' | 'overheated' | 'none';

export type EntrySplitMode = 'tranche_20_30_50' | 'probe_20';

export interface TemperatureEvaluation {
  hasRecord: boolean;
  entry: MarketTemperatureEntry | null;
  zone: TemperatureZone;
  label: string;
  shortLabel: string;
  actionHint: string;
  downgradesLight: boolean;
}

export interface TrafficLightEvaluation {
  light: TrafficLightState;
  baseLight: TrafficLightState;
  downgradedByTemp: boolean;
  tempEval: TemperatureEvaluation;
  regimeRule: RegimeRule;
  label: string;
  exposureCapPct: number;
  exposureDisplay: string;
  singleRiskPct: number;
  crashMode: boolean;
  reason: string;
  twiiClose: number | null;
  twiiChangePct: number | null;
  ma20: number | null;
  distMa20Pct: number | null;
  tradeDate: string | null;
}

export interface DataStalenessInfo {
  isStale: boolean;
  warningText: string | null;
  tradeDate: string | null;
  fallbackLabel: string;
}

export interface PositionSizingResult {
  canCalculate: boolean;
  reason?: string;
  effectiveRiskPct: number;
  effectiveRiskNtd: number;
  riskPerShare: number;
  totalShares: number;
  tranche1Shares: number;
  tranche2Shares: number;
  positionValueNtd: number;
  positionPctOfCapital: number;
  isCappedByExposure: boolean;
  isHalvedByLossStreak: boolean;
  isHalvedByExperiment: boolean;
}

export interface InlineEntryPlanResult {
  canCalculate: boolean;
  reason?: string;
  entryPrice: number;
  hardStopPrice: number;
  stopDistPct: number;
  riskPerShare: number;
  breakevenPrice: number;
  breakevenPct: number;
  tp1Price: number;
  tp1GainPct: number;
  tp1RMultiple: number;
  trailMaLabel: string;
  effectiveRiskPct: number;
  effectiveRiskNtd: number;
  totalShares: number;
  tranche1Shares: number;
  tranche2Shares: number;
  tranche3Shares: number;
  tranche1Cost: number;
  tranche2Cost: number;
  tranche3Cost: number;
  positionValueNtd: number;
  positionPctOfCapital: number;
  isCappedByExposure: boolean;
  isHalvedByLossStreak: boolean;
  isHalvedByExperiment: boolean;
  splitMode: EntrySplitMode;
}

export interface CardAlertStatus {
  refPrice: number | null;
  refPriceLabel: string;
  pnlPct: number | null;
  daysHeld: number;
  trailMaLabel: string;
  trailMaValue: number | null;
  hitHardStop: boolean;
  hitTp1: boolean;
  hitBreakeven: boolean;
  hitTrailMaBreak: boolean;
  day5Check: boolean;
  day11Settle: boolean;
  severity: 'danger' | 'success' | 'warning' | 'neutral';
  headlineAlert: string | null;
}

export interface ReclaimEvaluation {
  item: StoppedReclaimWatch;
  currentPrice: number | null;
  sameDayBlocked: boolean;
  canReclaim: boolean;
  distToReclaimPct: number | null;
}

export interface WatchPoolSelection {
  picks: Top3TrustPick[];
  allowedModes: ScreeningMode[];
  disabledModes: ScreeningMode[];
  pickLimit: number;
  isRedDefenseOnly: boolean;
  modeCounts: { C: number; D: number; B: number };
  usedFallbackD: boolean;
}

export function getTodayTaipeiIso(): string {
  const now = new Date();
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60_000;
  const tpe = new Date(utcMs + 8 * 3600_000);
  return tpe.toISOString().slice(0, 10);
}

export function addTradingDaysEstimate(startIso: string, tradingDays: number): string {
  const d = new Date(`${startIso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return startIso;
  let added = 0;
  while (added < tradingDays) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) {
      added += 1;
    }
  }
  return d.toISOString().slice(0, 10);
}

export function evaluateMarketTemperature(
  latestTemp: MarketTemperatureEntry | null | undefined,
): TemperatureEvaluation {
  if (!latestTemp || !Number.isFinite(latestTemp.twTemp)) {
    return {
      hasRecord: false,
      entry: null,
      zone: 'none',
      label: '尚無溫度紀錄',
      shortLabel: '尚無紀錄',
      actionHint: '尚未輸入 MSBK 市場溫度數據，依零幻想原則不顯示假數值。',
      downgradesLight: false,
    };
  }

  const t = latestTemp.twTemp;
  const { extremeColdLt, coldLt, neutralLte } = RULES_CONFIG.temperature;
  if (t < extremeColdLt) {
    return {
      hasRecord: true,
      entry: latestTemp,
      zone: 'extreme_cold',
      label: '極冷保守・燈號降一級',
      shortLabel: '極冷保守',
      actionHint: `台股溫度 < ${extremeColdLt} 極冷保守，大盤環境燈號自動降一級，嚴守現金與防禦上限。`,
      downgradesLight: true,
    };
  }
  if (t < coldLt) {
    return {
      hasRecord: true,
      entry: latestTemp,
      zone: 'cold',
      label: '偏冷・保守節奏',
      shortLabel: '偏冷',
      actionHint: `台股溫度 ${extremeColdLt}–${coldLt} 偏冷，進場節奏宜保守、只挑最強勢領先族群。`,
      downgradesLight: false,
    };
  }
  if (t <= neutralLte) {
    return {
      hasRecord: true,
      entry: latestTemp,
      zone: 'neutral',
      label: '中性・常態紀律',
      shortLabel: '中性',
      actionHint: `台股溫度 ${coldLt}–${neutralLte} 中性，依常態燈號上限與停損紀律操作。`,
      downgradesLight: false,
    };
  }
  return {
    hasRecord: true,
    entry: latestTemp,
    zone: 'overheated',
    label: '偏熱・提醒獲利了結',
    shortLabel: '偏熱提醒',
    actionHint: `台股溫度 > ${neutralLte} 偏熱，提醒分批獲利了結、嚴禁追高擴大曝險。`,
    downgradesLight: false,
  };
}

function normalizeSectorName(name: string): string {
  return name.trim().toLowerCase().replace(/[\s/・·_-]+/g, '');
}

function sectorNamesMatch(stockSector: string, tempSector: string): boolean {
  const a = normalizeSectorName(stockSector);
  const b = normalizeSectorName(tempSector);
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 2 && b.length >= 2) {
    return a.includes(b) || b.includes(a);
  }
  return false;
}

export function matchStockTemperatureSector(
  stockSectors: string[] | undefined,
  latestTemp: MarketTemperatureEntry | null | undefined,
): { status: 'leading' | 'lagging' | 'neutral'; matchedSector: string | null } {
  if (!latestTemp || !stockSectors || stockSectors.length === 0) {
    return { status: 'neutral', matchedSector: null };
  }

  for (const s of stockSectors) {
    for (const lag of latestTemp.laggingSectors) {
      if (sectorNamesMatch(s, lag)) {
        return { status: 'lagging', matchedSector: lag };
      }
    }
  }

  for (const s of stockSectors) {
    for (const lead of latestTemp.leadingSectors) {
      if (sectorNamesMatch(s, lead)) {
        return { status: 'leading', matchedSector: lead };
      }
    }
  }

  return { status: 'neutral', matchedSector: null };
}

export function getTrailMaValue(
  stock: StockRecord | undefined,
  regimeRule: RegimeRule,
): number | null {
  if (!stock) return null;
  if (regimeRule.trailMaKey === 'ma10') {
    return stock.ma10 ?? stock.mas?.['10']?.value ?? null;
  }
  if (regimeRule.trailMaKey === 'ema5') {
    return stock.ema5 ?? null;
  }
  return stock.ema3 ?? null;
}

export function computeRegimeTp1Price(
  entryPrice: number,
  hardStopPrice: number,
  regimeRule: RegimeRule,
): number {
  const risk = Math.max(0, entryPrice - hardStopPrice);
  if (risk > 0) {
    return Number((entryPrice + risk * regimeRule.tp1RMultiple).toFixed(2));
  }
  return Number((entryPrice * (1 + regimeRule.breakevenTriggerPct / 100)).toFixed(2));
}

export function computeBreakevenPrice(entryPrice: number, regimeRule?: RegimeRule): number {
  const pct = regimeRule?.breakevenTriggerPct ?? RULES_CONFIG.regimes.yellow.breakevenTriggerPct;
  return Number((entryPrice * (1 + pct / 100)).toFixed(2));
}

export function evaluateTrafficLight(
  data: MarketDataPayload | null,
  manualCrashMode: boolean,
  latestTemp?: MarketTemperatureEntry | null,
): TrafficLightEvaluation {
  const tempEval = evaluateMarketTemperature(latestTemp);
  const twii = data?.market?.twii;
  const close = twii?.close ?? null;
  const ma20 = twii?.ma20 ?? null;
  const distMa20Pct = twii?.dist_ma20_pct ?? null;
  const changePct = twii?.change_pct ?? null;
  const date = twii?.date ?? data?.trade_date ?? null;

  if (!twii || close === null || ma20 === null) {
    const unkRule = getRegimeRule('unknown');
    return {
      light: 'unknown',
      baseLight: 'unknown',
      downgradedByTemp: false,
      tempEval,
      regimeRule: unkRule,
      label: unkRule.label,
      exposureCapPct: unkRule.exposureCapMaxPct,
      exposureDisplay: unkRule.exposureDisplay,
      singleRiskPct: unkRule.singleRiskPct,
      crashMode: manualCrashMode,
      reason:
        twii?.traffic_light_reason ||
        `尚未取得完整加權指數或 20MA 數據，保守比照紅燈（曝險 ${unkRule.exposureDisplay}、風險 ${unkRule.singleRiskPct}%、僅開 B 純外資）`,
      twiiClose: close,
      twiiChangePct: changePct,
      ma20,
      distMa20Pct,
      tradeDate: date,
    };
  }

  const autoCrash = Boolean(twii.crash_mode);
  const crashMode = autoCrash || manualCrashMode;

  let baseLight: TrafficLightState = twii.traffic_light ?? 'unknown';
  if (baseLight === 'unknown') {
    if (close >= ma20 && twii.ma20_dir_5d !== 'down') {
      baseLight = 'green';
    } else if (close < ma20 && ((distMa20Pct ?? 0) <= -2 || twii.broke_20d_low || twii.ma20_dir_5d === 'down')) {
      baseLight = 'red';
    } else {
      baseLight = 'yellow';
    }
  }

  if (crashMode) {
    baseLight = 'red';
  }

  let light: TrafficLightState = baseLight;
  let downgradedByTemp = false;
  if (tempEval.downgradesLight) {
    if (baseLight === 'green') {
      light = 'yellow';
      downgradedByTemp = true;
    } else if (baseLight === 'yellow') {
      light = 'red';
      downgradedByTemp = true;
    } else if (baseLight === 'red') {
      light = 'red';
    }
  }

  const regimeRule = getRegimeRule(light);
  const label =
    light === 'red' && crashMode
      ? '紅燈・崩盤防禦'
      : downgradedByTemp
        ? `${regimeRule.shortLabel}・極冷降級防守`
        : regimeRule.label;

  const shortLightName: Record<TrafficLightState, string> = {
    green: '綠燈',
    yellow: '黃燈',
    red: '紅燈',
    unknown: '未知',
  };

  let reason =
    manualCrashMode && !autoCrash
      ? `已手動啟用崩盤防禦（視同紅燈）：曝險 ${regimeRule.exposureDisplay}、風險 ${regimeRule.singleRiskPct}%、禁用 C/D 僅開 B 純外資 1–2 檔`
      : `加權 ${close.toLocaleString()} vs 20MA ${ma20.toLocaleString()}（乖離 ${
          distMa20Pct !== null ? `${distMa20Pct > 0 ? '+' : ''}${distMa20Pct.toFixed(2)}%` : '--'
        }）｜曝險 ${regimeRule.exposureDisplay} · 單筆風險 ${regimeRule.singleRiskPct}% · ${regimeRule.tp1RMultiple}R 賣半守 ${regimeRule.trailMaLabel}`;

  if (tempEval.downgradesLight && tempEval.entry) {
    if (downgradedByTemp) {
      reason += `｜MSBK 溫度 ${tempEval.entry.twTemp} (<${RULES_CONFIG.temperature.extremeColdLt} 極冷保守)，燈號由${shortLightName[baseLight]}自動降一級至${shortLightName[light]}`;
    } else {
      reason += `｜MSBK 溫度 ${tempEval.entry.twTemp} (<${RULES_CONFIG.temperature.extremeColdLt} 極冷保守，已處最高防守層級)`;
    }
  }

  return {
    light,
    baseLight,
    downgradedByTemp,
    tempEval,
    regimeRule,
    label,
    exposureCapPct: regimeRule.exposureCapMaxPct,
    exposureDisplay: regimeRule.exposureDisplay,
    singleRiskPct: regimeRule.singleRiskPct,
    crashMode,
    reason,
    twiiClose: close,
    twiiChangePct: changePct,
    ma20,
    distMa20Pct,
    tradeDate: date,
  };
}

/**
 * 依目前有效燈號（含 MSBK <20 降級後）動態選出合規觀察池：
 * - 紅燈 / 未知：禁用 C & D，僅開放 B（純外資不含自營連買 ≥ 3 日）1–2 檔
 * - 黃燈 / 綠燈：主選 C（雙共振：投信＋外資不含自營連買 ≥ 3 日），不足由 D（三法人遞補）補至 3 檔
 */
export function selectWatchPoolByLight(
  data: MarketDataPayload | null,
  light: TrafficLightState,
): WatchPoolSelection {
  const rule = getRegimeRule(light);
  const minDays = RULES_CONFIG.discipline.consecBuyMinDays;
  const isRedDefenseOnly = rule.allowedModes.length === 1 && rule.allowedModes[0] === 'B';

  const stockValues = data?.stocks ? Object.values(data.stocks) : [];

  const toPick = (s: StockRecord, rank: number, mode: ScreeningMode): Top3TrustPick => ({
    rank,
    mode,
    code: s.code,
    name: s.name,
    market: s.market,
    sectors: s.sectors || [],
    close: s.close!,
    change_pct: s.change_pct ?? null,
    ema3: s.ema3 ?? null,
    ema5: s.ema5 ?? null,
    ma10: s.ma10 ?? s.mas?.['10']?.value ?? null,
    low_5d: s.low_5d ?? null,
    atr14: s.atr14 ?? null,
    atr14_pct: s.atr14_pct ?? null,
    structural_stop_price: s.structural_stop_price ?? null,
    upper_shadow_rate_pct: s.upper_shadow_rate_pct ?? null,
    trust_consec_buy_days: s.trust_consec_buy_days ?? 0,
    trust_net_buy_million: s.trust_net_buy_million ?? 0,
    trust_consec_buy_million: s.trust_consec_buy_million ?? null,
    foreign_consec_buy_days: s.foreign_consec_buy_days ?? 0,
    foreign_net_buy_million: s.foreign_net_buy_million ?? 0,
    foreign_consec_buy_million: s.foreign_consec_buy_million ?? null,
    dual_consec_buy_days: s.dual_consec_buy_days ?? 0,
    dual_net_buy_million: s.dual_net_buy_million ?? 0,
    dual_consec_buy_million: s.dual_consec_buy_million ?? null,
    inst_total_consec_buy_days: s.inst_total_consec_buy_days ?? 0,
    inst_total_net_buy_million: s.inst_total_net_buy_million ?? 0,
    inst_total_consec_buy_million: s.inst_total_consec_buy_million ?? null,
    inst_foreign_net_lots: s.meta?.inst_foreign_net ?? null,
    inst_trust_net_lots: s.meta?.inst_trust_net ?? null,
    inst_total_net_lots: s.meta?.inst_total_net ?? null,
    is_disposition: s.meta?.is_disposition ?? null,
    is_attention: s.meta?.is_attention ?? null,
  });

  const modeC: Top3TrustPick[] =
    data?.mode_c_picks && data.mode_c_picks.length > 0
      ? data.mode_c_picks.map((p) => ({ ...p, mode: 'C' }))
      : stockValues
          .filter(
            (s) =>
              s.has_data &&
              s.close !== null &&
              (s.dual_consec_buy_days ?? 0) >= minDays &&
              (s.dual_net_buy_million ?? 0) > 0,
          )
          .sort((a, b) => (b.dual_net_buy_million ?? 0) - (a.dual_net_buy_million ?? 0))
          .slice(0, 6)
          .map((s, idx) => toPick(s, idx + 1, 'C'));

  const modeD: Top3TrustPick[] =
    data?.mode_d_picks && data.mode_d_picks.length > 0
      ? data.mode_d_picks.map((p) => ({ ...p, mode: 'D' }))
      : stockValues
          .filter(
            (s) =>
              s.has_data &&
              s.close !== null &&
              (s.inst_total_consec_buy_days ?? 0) >= minDays &&
              (s.inst_total_net_buy_million ?? 0) > 0,
          )
          .sort((a, b) => (b.inst_total_net_buy_million ?? 0) - (a.inst_total_net_buy_million ?? 0))
          .slice(0, 6)
          .map((s, idx) => toPick(s, idx + 1, 'D'));

  const modeB: Top3TrustPick[] =
    data?.mode_b_picks && data.mode_b_picks.length > 0
      ? data.mode_b_picks.map((p) => ({ ...p, mode: 'B' }))
      : stockValues
          .filter(
            (s) =>
              s.has_data &&
              s.close !== null &&
              (s.foreign_consec_buy_days ?? 0) >= minDays &&
              (s.foreign_net_buy_million ?? 0) > 0,
          )
          .sort((a, b) => (b.foreign_net_buy_million ?? 0) - (a.foreign_net_buy_million ?? 0))
          .slice(0, 6)
          .map((s, idx) => toPick(s, idx + 1, 'B'));

  const modeCounts = data?.mode_counts ?? {
    C: modeC.length,
    D: modeD.length,
    B: modeB.length,
  };

  if (isRedDefenseOnly) {
    const pickedB = modeB.slice(0, rule.pickLimit).map((p, idx) => ({
      ...p,
      rank: idx + 1,
      mode: 'B' as ScreeningMode,
    }));
    return {
      picks: pickedB,
      allowedModes: rule.allowedModes,
      disabledModes: rule.disabledModes,
      pickLimit: rule.pickLimit,
      isRedDefenseOnly: true,
      modeCounts,
      usedFallbackD: false,
    };
  }

  const chosen: Top3TrustPick[] = [];
  const used = new Set<string>();
  for (const p of modeC) {
    if (chosen.length >= rule.pickLimit) break;
    chosen.push({ ...p, rank: chosen.length + 1, mode: 'C' });
    used.add(p.code);
  }
  let usedFallbackD = false;
  for (const p of modeD) {
    if (chosen.length >= rule.pickLimit) break;
    if (!used.has(p.code)) {
      chosen.push({ ...p, rank: chosen.length + 1, mode: 'D' });
      used.add(p.code);
      usedFallbackD = true;
    }
  }

  return {
    picks: chosen,
    allowedModes: rule.allowedModes,
    disabledModes: rule.disabledModes,
    pickLimit: rule.pickLimit,
    isRedDefenseOnly: false,
    modeCounts,
    usedFallbackD,
  };
}

export function evaluateDataStaleness(data: MarketDataPayload | null): DataStalenessInfo {
  if (!data || data.status !== 'ok') {
    return {
      isStale: true,
      warningText: '尚未取得有效盤後市場數據（data.json 無資料），請先執行每日盤後更新或使用緊急匯入。',
      tradeDate: data?.trade_date ?? null,
      fallbackLabel: '無資料',
    };
  }

  const tradeDate = data.trade_date;
  const fallbackMode = data.data_integrity?.fallback_mode;
  const fallbackLabel =
    fallbackMode === 'finmind_and_official'
      ? 'FinMind + 官方 T86/MI_INDEX'
      : fallbackMode === 'official_t86_mi_index_fallback'
        ? '官方 T86/MI_INDEX 自動備援'
        : fallbackMode === 'last_success_snapshot'
          ? '最後成功快照（過期備援）'
          : data.data_integrity?.finmind_status === 'ok'
            ? 'FinMind + 官方資料'
            : '官方公開資料';

  if (data.data_integrity?.is_stale) {
    return {
      isStale: true,
      warningText:
        data.data_integrity.stale_reason ||
        `API 抓取異常，目前顯示最後成功數據（交易日 ${tradeDate ?? '未知'}），請勿誤當今日新數據。`,
      tradeDate,
      fallbackLabel,
    };
  }

  if (tradeDate) {
    const todayIso = getTodayTaipeiIso();
    const tDate = new Date(`${tradeDate}T00:00:00Z`);
    const nowDate = new Date(`${todayIso}T00:00:00Z`);
    const diffDays = Math.floor((nowDate.getTime() - tDate.getTime()) / 86_400_000);
    if (diffDays >= 4) {
      return {
        isStale: true,
        warningText: `數據日期為 ${tradeDate}（已距今 ${diffDays} 天），可能尚未執行最新盤後排程，判讀前請留意時效。`,
        tradeDate,
        fallbackLabel,
      };
    }
  }

  return {
    isStale: false,
    warningText: null,
    tradeDate,
    fallbackLabel,
  };
}

export function countTradingDaysHeld(
  entryDate: string | null,
  tradingDates: string[] | undefined,
  latestTradeDate: string | null,
): number {
  if (!entryDate) return 0;
  const todayIso = getTodayTaipeiIso();
  const refEnd = latestTradeDate && latestTradeDate > todayIso ? latestTradeDate : todayIso;
  if (entryDate > refEnd) return 1;

  const sortedRealDates = (tradingDates || []).filter((d) => d >= entryDate && d <= refEnd);
  let count = sortedRealDates.length;

  const lastKnownDate =
    sortedRealDates.length > 0
      ? sortedRealDates[sortedRealDates.length - 1]
      : latestTradeDate && latestTradeDate >= entryDate
        ? latestTradeDate
        : null;

  if (count === 0) {
    const cur = new Date(`${entryDate}T00:00:00Z`);
    const end = new Date(`${refEnd}T00:00:00Z`);
    if (Number.isNaN(cur.getTime()) || Number.isNaN(end.getTime())) return 1;
    while (cur <= end) {
      const wd = cur.getUTCDay();
      if (wd !== 0 && wd !== 6) count += 1;
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    return Math.max(1, count);
  }

  if (lastKnownDate && refEnd > lastKnownDate) {
    const cur = new Date(`${lastKnownDate}T00:00:00Z`);
    const end = new Date(`${refEnd}T00:00:00Z`);
    cur.setUTCDate(cur.getUTCDate() + 1);
    while (cur <= end) {
      const wd = cur.getUTCDay();
      if (wd !== 0 && wd !== 6) count += 1;
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
  }

  return Math.max(1, count);
}

export function calculateDisciplineSizing(params: {
  totalCapital: number;
  entryPrice: number;
  hardStopPrice: number;
  exposureCapPct: number;
  singleRiskPct: number;
  consecutiveLosses: number;
  halfPositionExperiment: boolean;
  currentExposureNtd: number;
}): PositionSizingResult {
  const {
    totalCapital,
    entryPrice,
    hardStopPrice,
    exposureCapPct,
    singleRiskPct,
    consecutiveLosses,
    halfPositionExperiment,
    currentExposureNtd,
  } = params;

  const isHalvedByLossStreak = consecutiveLosses >= RULES_CONFIG.discipline.lossStreakHalfAt;
  const isHalvedByExperiment = halfPositionExperiment;
  const riskPerShare = Number((entryPrice - hardStopPrice).toFixed(2));

  if (totalCapital <= 0) {
    return {
      canCalculate: false,
      reason: '請先設定總資金以自動試算分批股數',
      effectiveRiskPct: singleRiskPct,
      effectiveRiskNtd: 0,
      riskPerShare: Math.max(0, riskPerShare),
      totalShares: 0,
      tranche1Shares: 0,
      tranche2Shares: 0,
      positionValueNtd: 0,
      positionPctOfCapital: 0,
      isCappedByExposure: false,
      isHalvedByLossStreak,
      isHalvedByExperiment,
    };
  }

  if (entryPrice <= 0 || riskPerShare <= 0) {
    return {
      canCalculate: false,
      reason: '進場價須高於結構停損價，無法計算股數',
      effectiveRiskPct: singleRiskPct,
      effectiveRiskNtd: 0,
      riskPerShare: 0,
      totalShares: 0,
      tranche1Shares: 0,
      tranche2Shares: 0,
      positionValueNtd: 0,
      positionPctOfCapital: 0,
      isCappedByExposure: false,
      isHalvedByLossStreak,
      isHalvedByExperiment,
    };
  }

  const expMult = isHalvedByExperiment ? RULES_CONFIG.discipline.experimentHalfRiskMultiplier : 1;
  const multiplier = expMult * (isHalvedByLossStreak ? 0.5 : 1);
  const effectiveRiskPct = Number((singleRiskPct * multiplier).toFixed(3));
  const effectiveRiskNtd = Math.floor(totalCapital * (effectiveRiskPct / 100));
  const riskBasedShares = Math.floor(effectiveRiskNtd / riskPerShare);

  const maxExposureNtd = totalCapital * (exposureCapPct / 100);
  const remainingExposureNtd = Math.max(0, maxExposureNtd - currentExposureNtd);
  const exposureCappedShares = Math.floor(remainingExposureNtd / entryPrice);

  const isCappedByExposure = exposureCappedShares < riskBasedShares;
  const totalShares = Math.max(0, Math.min(riskBasedShares, exposureCappedShares));
  const tranche1Shares = Math.floor(totalShares / 2);
  const tranche2Shares = totalShares - tranche1Shares;
  const positionValueNtd = Math.round(totalShares * entryPrice);
  const positionPctOfCapital = Number(((positionValueNtd / totalCapital) * 100).toFixed(1));

  return {
    canCalculate: true,
    effectiveRiskPct,
    effectiveRiskNtd,
    riskPerShare,
    totalShares,
    tranche1Shares,
    tranche2Shares,
    positionValueNtd,
    positionPctOfCapital,
    isCappedByExposure,
    isHalvedByLossStreak,
    isHalvedByExperiment,
  };
}

/**
 * 觀察池內嵌試算：依統一 rules_config 計算結構停損（低點 - 1.5~2%）、+6% 保本鎖、
 * 2R/1.5R/1.2R 賣 50%、剩餘守 10MA/5EMA/3EMA，以及 20/30/50 分批或 20% 試單股數。
 */
export function computeInlineEntryPlan(params: {
  totalCapital: number;
  entryPrice: number;
  structuralLow: number | null;
  stopBufferPct: number;
  stopOverridePrice?: number | null;
  splitMode: EntrySplitMode;
  regimeRule: RegimeRule;
  halfPositionExperiment: boolean;
  consecutiveLosses: number;
  currentExposureNtd: number;
}): InlineEntryPlanResult {
  const {
    totalCapital,
    entryPrice,
    structuralLow,
    stopBufferPct,
    stopOverridePrice,
    splitMode,
    regimeRule,
    halfPositionExperiment,
    consecutiveLosses,
    currentExposureNtd,
  } = params;

  const baseLow =
    structuralLow !== null && structuralLow > 0 && structuralLow <= entryPrice
      ? structuralLow
      : Number((entryPrice * 0.95).toFixed(2));

  const computedStop = Number((baseLow * (1 - stopBufferPct / 100)).toFixed(2));
  const hardStopPrice =
    stopOverridePrice !== undefined && stopOverridePrice !== null && stopOverridePrice > 0
      ? Number(stopOverridePrice.toFixed(2))
      : computedStop;

  const riskPerShare = Number((entryPrice - hardStopPrice).toFixed(2));
  const stopDistPct =
    entryPrice > 0 ? Number((((hardStopPrice - entryPrice) / entryPrice) * 100).toFixed(2)) : 0;
  const breakevenPrice = computeBreakevenPrice(entryPrice, regimeRule);
  const tp1Price = computeRegimeTp1Price(entryPrice, hardStopPrice, regimeRule);
  const tp1GainPct =
    entryPrice > 0 ? Number((((tp1Price - entryPrice) / entryPrice) * 100).toFixed(2)) : 0;

  const isHalvedByLossStreak = consecutiveLosses >= RULES_CONFIG.discipline.lossStreakHalfAt;
  const isHalvedByExperiment = halfPositionExperiment;
  const expMult = isHalvedByExperiment ? RULES_CONFIG.discipline.experimentHalfRiskMultiplier : 1;
  const effectiveRiskPct = Number(
    (regimeRule.singleRiskPct * expMult * (isHalvedByLossStreak ? 0.5 : 1)).toFixed(3),
  );

  if (totalCapital <= 0) {
    return {
      canCalculate: false,
      reason: '請輸入總資金以自動試算股數',
      entryPrice,
      hardStopPrice,
      stopDistPct,
      riskPerShare: Math.max(0, riskPerShare),
      breakevenPrice,
      breakevenPct: regimeRule.breakevenTriggerPct,
      tp1Price,
      tp1GainPct,
      tp1RMultiple: regimeRule.tp1RMultiple,
      trailMaLabel: regimeRule.trailMaLabel,
      effectiveRiskPct,
      effectiveRiskNtd: 0,
      totalShares: 0,
      tranche1Shares: 0,
      tranche2Shares: 0,
      tranche3Shares: 0,
      tranche1Cost: 0,
      tranche2Cost: 0,
      tranche3Cost: 0,
      positionValueNtd: 0,
      positionPctOfCapital: 0,
      isCappedByExposure: false,
      isHalvedByLossStreak,
      isHalvedByExperiment,
      splitMode,
    };
  }

  if (entryPrice <= 0 || riskPerShare <= 0) {
    return {
      canCalculate: false,
      reason: '進場價須高於硬停損價',
      entryPrice,
      hardStopPrice,
      stopDistPct,
      riskPerShare: 0,
      breakevenPrice,
      breakevenPct: regimeRule.breakevenTriggerPct,
      tp1Price,
      tp1GainPct,
      tp1RMultiple: regimeRule.tp1RMultiple,
      trailMaLabel: regimeRule.trailMaLabel,
      effectiveRiskPct,
      effectiveRiskNtd: 0,
      totalShares: 0,
      tranche1Shares: 0,
      tranche2Shares: 0,
      tranche3Shares: 0,
      tranche1Cost: 0,
      tranche2Cost: 0,
      tranche3Cost: 0,
      positionValueNtd: 0,
      positionPctOfCapital: 0,
      isCappedByExposure: false,
      isHalvedByLossStreak,
      isHalvedByExperiment,
      splitMode,
    };
  }

  const effectiveRiskNtd = Math.floor(totalCapital * (effectiveRiskPct / 100));
  const riskBasedShares = Math.floor(effectiveRiskNtd / riskPerShare);

  const maxExposureNtd = totalCapital * (regimeRule.exposureCapMaxPct / 100);
  const remainingExposureNtd = Math.max(0, maxExposureNtd - currentExposureNtd);
  const exposureCappedShares = Math.floor(remainingExposureNtd / entryPrice);
  const isCappedByExposure = exposureCappedShares < riskBasedShares;
  const fullTargetShares = Math.max(0, Math.min(riskBasedShares, exposureCappedShares));

  const [r1, r2] = RULES_CONFIG.discipline.trancheRatios;
  let tranche1Shares = 0;
  let tranche2Shares = 0;
  let tranche3Shares = 0;
  let totalShares = fullTargetShares;

  if (splitMode === 'probe_20') {
    tranche1Shares = Math.floor(fullTargetShares * RULES_CONFIG.discipline.probeRatio);
    tranche2Shares = 0;
    tranche3Shares = 0;
    totalShares = tranche1Shares;
  } else {
    tranche1Shares = Math.floor(fullTargetShares * r1);
    tranche2Shares = Math.floor(fullTargetShares * r2);
    tranche3Shares = Math.max(0, fullTargetShares - tranche1Shares - tranche2Shares);
    totalShares = tranche1Shares + tranche2Shares + tranche3Shares;
  }

  const tranche1Cost = Math.round(tranche1Shares * entryPrice);
  const tranche2Cost = Math.round(tranche2Shares * entryPrice);
  const tranche3Cost = Math.round(tranche3Shares * entryPrice);
  const positionValueNtd = Math.round(totalShares * entryPrice);
  const positionPctOfCapital = Number(((positionValueNtd / totalCapital) * 100).toFixed(1));

  return {
    canCalculate: true,
    entryPrice,
    hardStopPrice,
    stopDistPct,
    riskPerShare,
    breakevenPrice,
    breakevenPct: regimeRule.breakevenTriggerPct,
    tp1Price,
    tp1GainPct,
    tp1RMultiple: regimeRule.tp1RMultiple,
    trailMaLabel: regimeRule.trailMaLabel,
    effectiveRiskPct,
    effectiveRiskNtd,
    totalShares,
    tranche1Shares,
    tranche2Shares,
    tranche3Shares,
    tranche1Cost,
    tranche2Cost,
    tranche3Cost,
    positionValueNtd,
    positionPctOfCapital,
    isCappedByExposure,
    isHalvedByLossStreak,
    isHalvedByExperiment,
    splitMode,
  };
}

export function evaluateCardAlerts(
  card: BlueprintCard,
  stock: StockRecord | undefined,
  daysHeld: number,
  regimeRule: RegimeRule,
): CardAlertStatus {
  const hasOverride =
    card.livePriceOverride !== undefined &&
    card.livePriceOverride !== null &&
    card.livePriceOverride > 0;
  const refPrice = hasOverride ? card.livePriceOverride! : (stock?.close ?? null);
  const refPriceLabel = hasOverride ? '盤中自填價' : stock?.date ? `收盤 (${stock.date.slice(5)})` : '無報價';

  const pnlPct =
    refPrice !== null && card.entryPrice > 0
      ? Number((((refPrice - card.entryPrice) / card.entryPrice) * 100).toFixed(2))
      : null;

  const isActivePosition = card.stage === 'bought' || card.stage === 'half_sold';
  const effectiveStop =
    card.stage === 'half_sold' ? Math.max(card.hardStopPrice, card.entryPrice) : card.hardStopPrice;

  const trailMaValue = getTrailMaValue(stock, regimeRule);
  const hitHardStop = isActivePosition && refPrice !== null && refPrice <= effectiveStop;
  const hitTp1 = card.stage === 'bought' && refPrice !== null && refPrice >= card.tp1Price;
  const hitBreakeven =
    card.stage === 'bought' && refPrice !== null && refPrice >= card.breakevenPrice && !hitTp1;
  const hitTrailMaBreak =
    card.stage === 'half_sold' &&
    refPrice !== null &&
    trailMaValue !== null &&
    refPrice < trailMaValue;

  const day11Settle = isActivePosition && daysHeld >= RULES_CONFIG.discipline.daySettle;
  const day5Check =
    card.stage === 'bought' &&
    daysHeld >= RULES_CONFIG.discipline.dayCheck &&
    daysHeld < RULES_CONFIG.discipline.daySettle;

  let severity: CardAlertStatus['severity'] = 'neutral';
  let headlineAlert: string | null = null;

  if (hitHardStop) {
    severity = 'danger';
    headlineAlert =
      card.stage === 'half_sold'
        ? `跌破保本/停損價 ${effectiveStop}，立即執行全出`
        : `觸及硬停損 ${card.hardStopPrice}，紀律執行停損（當日不買回）`;
  } else if (hitTrailMaBreak) {
    severity = 'danger';
    headlineAlert = `跌破 ${regimeRule.trailMaLabel} (${trailMaValue?.toFixed(2)})，獲利部位依紀律全數了結`;
  } else if (day11Settle) {
    severity = 'warning';
    headlineAlert = `已達 Day ${daysHeld}/${RULES_CONFIG.discipline.daySettle} 結算門檻，依紀律結算檢討`;
  } else if (hitTp1) {
    severity = 'success';
    headlineAlert = `觸及 ${regimeRule.tp1RMultiple}R 停利 (${card.tp1Price})，賣出一半並改守 ${regimeRule.trailMaLabel}`;
  } else if (hitBreakeven) {
    severity = 'success';
    headlineAlert = `達 +${regimeRule.breakevenTriggerPct}% (${card.breakevenPrice})，停損上移至成本 ${card.entryPrice} 保本鎖`;
  } else if (day5Check) {
    severity = 'warning';
    headlineAlert = `Day ${daysHeld}/${RULES_CONFIG.discipline.daySettle} 檢查點：確認動能是否發動，不強抱死水股`;
  }

  return {
    refPrice,
    refPriceLabel,
    pnlPct,
    daysHeld,
    trailMaLabel: regimeRule.trailMaLabel,
    trailMaValue,
    hitHardStop,
    hitTp1,
    hitBreakeven,
    hitTrailMaBreak,
    day5Check,
    day11Settle,
    severity,
    headlineAlert,
  };
}

export function evaluateReclaimList(
  list: StoppedReclaimWatch[],
  stocks: Record<string, StockRecord> | undefined,
  todayIso: string,
): ReclaimEvaluation[] {
  return list.map((item) => {
    const st = stocks?.[item.code];
    const currentPrice = st?.has_data ? st.close : null;
    const sameDayBlocked = todayIso <= item.stopOutDate;
    const canReclaim = !sameDayBlocked && currentPrice !== null && currentPrice >= item.reclaimPrice;
    const distToReclaimPct =
      currentPrice !== null && item.reclaimPrice > 0
        ? Number((((currentPrice - item.reclaimPrice) / item.reclaimPrice) * 100).toFixed(2))
        : null;
    return {
      item,
      currentPrice,
      sameDayBlocked,
      canReclaim,
      distToReclaimPct,
    };
  });
}

export interface DynamicLightQuote {
  id: string;
  tag: string;
  title: string;
  quote: string;
  tone: 'red' | 'yellow' | 'green';
}

const LIGHT_SPECIFIC_QUOTES: Record<TrafficLightState, DynamicLightQuote[]> = {
  red: [
    {
      id: 'red_1',
      tag: '紅燈月線下鐵律',
      title: '禁用 C/D，僅留 B 純外資 1–2 檔、曝險 ≤ 20%',
      quote: '多數人不會一次畢業，都是一次凹一個大的畢業了。紅燈月線下只做純外資 B 最多 2 檔，單筆風險鎖死 0.5%（實驗減半 0.25%）。',
      tone: 'red',
    },
    {
      id: 'red_2',
      tag: '紅燈快收快守',
      title: '達 +6% 保本、1.2R 賣半、剩餘緊守 3EMA',
      quote: '空頭反彈不戀戰。+6% 先把停損拉回成本，1.2R 落袋一半，剩下守 3EMA，跌破硬停損當日嚴禁買回。',
      tone: 'red',
    },
    {
      id: 'red_3',
      tag: '禁攤平接刀',
      title: '跌幅大不構成進場理由，絕不向下攤平',
      quote: '越跌買越多，部位最大的時候，正是判斷最沒被證實的時候。真強勢隔日帶量站回賣價 +1% 再上車。',
      tone: 'red',
    },
  ],
  yellow: [
    {
      id: 'yellow_1',
      tag: '黃燈震盪控管',
      title: '總曝險 ≤ 40%、單筆風險 0.8%（實驗減半 0.4%）',
      quote: '不到位置，不急著做。寧可錯過也不要勉強進場，用 20/30/50 分批或 20% 試單確認站穩再加。',
      tone: 'yellow',
    },
    {
      id: 'yellow_2',
      tag: '黃燈停利節奏',
      title: '+6% 保本、1.5R 賣一半、剩餘改守 5EMA',
      quote: '資金停在不會動的標的也是機會成本。Day 5 檢查動能、Day 11 結算，+6% 先鎖保本再看 1.5R 賣半守 5EMA。',
      tone: 'yellow',
    },
    {
      id: 'yellow_3',
      tag: '雙共振優先',
      title: '主選 C（投信＋外資雙共振），不足再由 D 遞補',
      quote: '籌碼雙共振才有人幫你抬轎；若盤面連共振股都走不動，今天保留現金就是完成工作。',
      tone: 'yellow',
    },
  ],
  green: [
    {
      id: 'green_1',
      tag: '綠燈順勢推進',
      title: '2R 賣一半後守 10MA，讓主升段獲利奔跑',
      quote: '別被低成本錨定了，優勢在於 +6% 已保本且 2R 把一半獲利存在手上。剩下那半守住 10MA，才能吃到波段魚身。',
      tone: 'green',
    },
    {
      id: 'green_2',
      tag: '綠燈水位紀律',
      title: '曝險 60–80%、單筆風險 1.0%（實驗減半 0.5%）',
      quote: '感覺是魔鬼，順風時最容易放大部位。主選 C 雙共振、D 三法人遞補，同時最多管好 3 檔大綱卡。',
      tone: 'green',
    },
    {
      id: 'green_3',
      tag: '停損不猶豫',
      title: '對帳單是唯一基準，破結構立刻閃人',
      quote: '靈活像鹿，不對就是得閃人；停損只是執行劇本，隔日帶量站回賣價 +1% 隨時可以堂堂正正買回來。',
      tone: 'green',
    },
  ],
  unknown: [
    {
      id: 'unk_1',
      tag: '資料不足防守',
      title: '數據未齊前視同紅燈：曝險 ≤ 20%、風險 0.5%',
      quote: '沒有完整數據就不重壓。比照紅燈僅觀察 B 純外資 1–2 檔，待盤後數據更新確認 20MA 位置再進場。',
      tone: 'red',
    },
    {
      id: 'unk_2',
      tag: '風控優先',
      title: '先算風險再算股數，絕不憑感覺下單',
      quote: '先決定能虧多少，再決定買多少，部位不是靠信心決定的。',
      tone: 'yellow',
    },
  ],
};

export function getDynamicQuotesForLight(
  light: TrafficLightState,
  crashMode: boolean,
  consecutiveLosses: number,
  userQuotes: BossQuote[],
): DynamicLightQuote[] {
  const base = [...LIGHT_SPECIFIC_QUOTES[light]];
  const extras: DynamicLightQuote[] = [];

  if (crashMode) {
    extras.push({
      id: 'dyn_crash',
      tag: '崩盤防禦 0.5%',
      title: '紅燈月線下禁用 C/D，現金是最高戰力',
      quote: '市場失控時不需要當英雄。單筆風險壓到 0.5%（實驗期 0.25%），僅看純外資 B 最多 2 檔，無明確結構低點就空手。',
      tone: 'red',
    });
  }
  if (consecutiveLosses >= RULES_CONFIG.discipline.lossStreakPauseAt) {
    extras.push({
      id: 'dyn_loss5',
      tag: `連虧 ${RULES_CONFIG.discipline.lossStreakPauseAt} 筆停手 ${RULES_CONFIG.discipline.lossStreakPauseDays} 天`,
      title: `強制冷靜 ${RULES_CONFIG.discipline.lossStreakPauseDays} 個交易日，切斷報復性交易`,
      quote: '連虧 5 筆代表節奏與盤面不同步，現在最賺錢的動作就是關掉下單軟體停手 3 天。',
      tone: 'red',
    });
  } else if (consecutiveLosses >= RULES_CONFIG.discipline.lossStreakHalfAt) {
    extras.push({
      id: 'dyn_loss3',
      tag: `連虧 ${RULES_CONFIG.discipline.lossStreakHalfAt} 筆減半`,
      title: '下一筆部位自動減半，直到重新找回勝率',
      quote: '連虧 3 筆時不要想一把翻本，把部位砍半先找回執行節奏。',
      tone: 'yellow',
    });
  }

  const customMatched = userQuotes
    .filter(
      (q) =>
        q.enabled &&
        q.isCustom &&
        (light === 'unknown' || q.severity === light || q.trigger === 'always_checklist'),
    )
    .map<DynamicLightQuote>((q) => ({
      id: q.id,
      tag: '自訂老大語錄',
      title: q.title,
      quote: q.quote,
      tone: q.severity,
    }));

  return [...extras, ...customMatched, ...base].slice(0, 6);
}
