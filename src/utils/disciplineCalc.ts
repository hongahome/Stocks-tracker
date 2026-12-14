import { RULES_CONFIG, RegimeRule, getRegimeRule } from '../constants/rulesConfig';
import {
  BlueprintCard,
  BossQuote,
  ChipSource,
  DisciplineScoreChecks,
  ExperimentTradeRecord,
  FrozenEnvSnapshot,
  MarketDataPayload,
  MarketTemperatureEntry,
  ObvFilterTag,
  PatternStyleType,
  PickTier,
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
  severity: 'fresh' | 'warn' | 'critical';
  warningText: string | null;
  tradeDate: string | null;
  expectedTradeDate: string | null;
  daysStale: number | null;
  lastUpdatedTaipei: string | null;
  twseSource: string;
  tpexSource: string;
  twseTradeDate: string | null;
  tpexTradeDate: string | null;
  twseError: string | null;
  tpexError: string | null;
  finmindStatus: string;
  finmindDailyError: string | null;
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
  breakevenStopPrice: number;
  breakevenTriggerR: number;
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
  breakevenTriggerPrice: number;
  breakevenStopPrice: number;
  tp1TargetPrice: number;
  hitHardStop: boolean;
  hitTp1: boolean;
  hitBreakeven: boolean;
  hitTrailMaBreak: boolean;
  holdingWinnerAbove10Ma: boolean;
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

export interface ObvFilterEvaluation {
  tag: ObvFilterTag | null;
  label: string;
  shortLabel: string;
  priorityOrder: number;
  tone: 'positive' | 'neutral' | 'negative';
  isBearPersist: boolean;
  isBullBonus: boolean;
}

export interface PatternStyleEvaluation {
  type: PatternStyleType;
  label: '發動型' | '打底型';
  priorityOrder: 0 | 1;
}

export interface WatchPoolModeCounts {
  C: number;
  D: number;
  B: number;
  C_primary: number;
  C_backup: number;
  D_primary: number;
  D_backup: number;
  B_primary: number;
  B_backup: number;
  C_obv_excluded: number;
  D_obv_excluded: number;
  B_obv_excluded: number;
}

export interface WatchPoolSelection {
  picks: Top3TrustPick[];
  allowedModes: ScreeningMode[];
  disabledModes: ScreeningMode[];
  pickLimit: number;
  isRedStopTrading: boolean;
  isRedDefenseOnly: boolean;
  modeCounts: WatchPoolModeCounts;
  primaryCount: number;
  backupCount: number;
  obvExcludedActiveCount: number;
  usedFallbackD: boolean;
}

function getTaipeiNowParts(): {
  isoDate: string;
  weekday: number;
  hour: number;
  minute: number;
} {
  const tpe = new Date(Date.now() + 8 * 3600_000);
  return {
    isoDate: tpe.toISOString().slice(0, 10),
    weekday: tpe.getUTCDay(), // 0=Sun .. 6=Sat
    hour: tpe.getUTCHours(),
    minute: tpe.getUTCMinutes(),
  };
}

function shiftIsoDateDays(isoDate: string, deltaDays: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

export function getExpectedTaipeiTradeDate(): string {
  const { isoDate, weekday, hour } = getTaipeiNowParts();
  if (weekday === 6) return shiftIsoDateDays(isoDate, -1); // Sat -> Fri
  if (weekday === 0) return shiftIsoDateDays(isoDate, -2); // Sun -> Fri
  if (hour >= 15) return isoDate; // 平日 15:00 後預期應有今日收盤資料
  return shiftIsoDateDays(isoDate, weekday === 1 ? -3 : -1); // 平日 15:00 前退回前一個平日
}

export function getTodayTaipeiIso(): string {
  return getTaipeiNowParts().isoDate;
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

export function computeBreakevenStopPrice(entryPrice: number, regimeRule?: RegimeRule): number {
  const mult =
    regimeRule?.breakevenStopMultiplier ?? RULES_CONFIG.discipline.breakevenStopMultiplier;
  return Number((entryPrice * mult).toFixed(2));
}

export function computeBreakevenPrice(
  entryPrice: number,
  regimeRule?: RegimeRule,
  hardStopPrice?: number,
): number {
  const triggerR = regimeRule?.breakevenTriggerR ?? RULES_CONFIG.discipline.breakevenTriggerR;
  if (hardStopPrice !== undefined && hardStopPrice > 0 && entryPrice > hardStopPrice) {
    const risk = entryPrice - hardStopPrice;
    return Number((entryPrice + risk * triggerR).toFixed(2));
  }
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
        '尚未取得完整加權指數或 20MA 數據，保守比照紅燈：紅燈不適合操作／空手等待（不顯示買進標的）',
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
      ? '紅燈・崩盤停做空手'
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
      ? '已手動啟用崩盤防禦（視同紅燈）：紅燈不適合操作／空手等待，全面停做新單'
      : light === 'red'
        ? `加權 ${close.toLocaleString()} vs 20MA ${ma20.toLocaleString()}（乖離 ${
            distMa20Pct !== null ? `${distMa20Pct > 0 ? '+' : ''}${distMa20Pct.toFixed(2)}%` : '--'
          }）｜紅燈不適合操作／空手等待（停做新單，不顯示 B 純外資買進標的）`
        : `加權 ${close.toLocaleString()} vs 20MA ${ma20.toLocaleString()}（乖離 ${
            distMa20Pct !== null ? `${distMa20Pct > 0 ? '+' : ''}${distMa20Pct.toFixed(2)}%` : '--'
          }）｜曝險 ${regimeRule.exposureDisplay} · 單筆風險 ${regimeRule.singleRiskPct}% · ${regimeRule.tp1RMultiple}R 賣半守 ${regimeRule.trailMaLabel}（收盤破才出）`;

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

export function evaluateObvFilter(
  pick: Pick<Top3TrustPick, 'obv_status' | 'obv_dir_5d' | 'obv_filter_tag'>,
  stock?: StockRecord,
): ObvFilterEvaluation {
  const rawTag: ObvFilterTag | null =
    pick.obv_filter_tag ??
    stock?.obv_filter_tag ??
    (() => {
      const status = pick.obv_status ?? stock?.obv_status ?? null;
      const dir5d = pick.obv_dir_5d ?? stock?.obv_dir_5d ?? null;
      if (status === '剛上穿') return 'bull_turn';
      if (status === '持續在上方') return 'bull_above';
      if (status === '在下方') return dir5d === 'up' ? 'neutral_recover' : 'bear_persist';
      return null;
    })();

  if (rawTag === 'bull_turn') {
    return {
      tag: 'bull_turn',
      label: 'OBV 翻多加分',
      shortLabel: 'OBV翻多+分',
      priorityOrder: 0,
      tone: 'positive',
      isBearPersist: false,
      isBullBonus: true,
    };
  }
  if (rawTag === 'bull_above') {
    return {
      tag: 'bull_above',
      label: 'OBV 多頭加分',
      shortLabel: 'OBV多頭+分',
      priorityOrder: 1,
      tone: 'positive',
      isBearPersist: false,
      isBullBonus: true,
    };
  }
  if (rawTag === 'neutral_recover') {
    return {
      tag: 'neutral_recover',
      label: 'OBV 低檔回升',
      shortLabel: 'OBV止穩',
      priorityOrder: 2,
      tone: 'neutral',
      isBearPersist: false,
      isBullBonus: false,
    };
  }
  if (rawTag === 'bear_persist') {
    return {
      tag: 'bear_persist',
      label: 'OBV 持續空頭・降優先',
      shortLabel: 'OBV空頭降序',
      priorityOrder: 4,
      tone: 'negative',
      isBearPersist: true,
      isBullBonus: false,
    };
  }
  return {
    tag: null,
    label: 'OBV 無資料',
    shortLabel: 'OBV無資料',
    priorityOrder: 3,
    tone: 'neutral',
    isBearPersist: false,
    isBullBonus: false,
  };
}

export function evaluatePatternType(
  pick: Pick<Top3TrustPick, 'pattern_type' | 'pattern_label' | 'close' | 'ma10' | 'obv_filter_tag'>,
  stock?: StockRecord,
): PatternStyleEvaluation {
  const existing = pick.pattern_type ?? stock?.pattern_type;
  if (existing === 'breakout') {
    return { type: 'breakout', label: '發動型', priorityOrder: 0 };
  }
  if (existing === 'basing') {
    return { type: 'basing', label: '打底型', priorityOrder: 1 };
  }

  const close = pick.close ?? stock?.close ?? null;
  const ma5 = stock?.mas?.['5']?.value ?? null;
  const ma10 = pick.ma10 ?? stock?.ma10 ?? stock?.mas?.['10']?.value ?? null;
  const ma20 = stock?.mas?.['20']?.value ?? null;
  const ma20Dir = stock?.mas?.['20']?.dir_5d ?? null;
  const ret10d = stock?.ret_10d ?? null;
  const obvTag = pick.obv_filter_tag ?? stock?.obv_filter_tag ?? null;

  const isBreakout = Boolean(
    close !== null &&
      ma20 !== null &&
      close > ma20 &&
      ma20Dir !== 'down' &&
      ((ma5 !== null && ma10 !== null && close >= ma5 && ma5 >= ma10) ||
        (ret10d !== null && ret10d >= 5.0) ||
        obvTag === 'bull_turn'),
  );

  return isBreakout
    ? { type: 'breakout', label: '發動型', priorityOrder: 0 }
    : { type: 'basing', label: '打底型', priorityOrder: 1 };
}

/**
 * 依目前有效燈號（含 MSBK <20 降級後）動態選出合規觀察池：
 * - 紅燈 / 未知：依回測最佳組合全面停做新單（不提供 B 純外資買進標的），回傳空陣列並顯示「紅燈不適合操作／空手等待」
 * - 黃燈 / 綠燈：主選 C 雙共振 + D 三法人遞補（已硬剔除 OBV 持續空頭），正式（≥3日）優先於備選（2日），同層內發動型優先排在打底型前面
 */
export function selectWatchPoolByLight(
  data: MarketDataPayload | null,
  light: TrafficLightState,
): WatchPoolSelection {
  const rule = getRegimeRule(light);
  const minDays = RULES_CONFIG.discipline.consecBuyMinDays;
  const backupMinDays = RULES_CONFIG.discipline.consecBuyBackupMinDays;
  const isRedStopTrading =
    light === 'red' ||
    light === 'unknown' ||
    rule.allowedModes.length === 0 ||
    rule.pickLimit <= 0;

  const stockValues = data?.stocks ? Object.values(data.stocks) : [];

  const toPick = (
    s: StockRecord,
    rank: number,
    mode: ScreeningMode,
    tier: PickTier,
  ): Top3TrustPick => {
    const noChase =
      s.upper_shadow_no_chase ??
      ((s.upper_shadow_rate_pct ?? 0) >= RULES_CONFIG.discipline.upperShadowNoChasePct ||
        (s.today_upper_shadow_pct ?? 0) >= RULES_CONFIG.discipline.todayUpperShadowNoChasePct);
    const pattern = evaluatePatternType(
      {
        pattern_type: s.pattern_type,
        pattern_label: s.pattern_label,
        close: s.close!,
        ma10: s.ma10 ?? s.mas?.['10']?.value ?? null,
        obv_filter_tag: s.obv_filter_tag ?? null,
      },
      s,
    );
    return {
      rank,
      mode,
      tier,
      is_backup: tier === 'backup',
      pattern_type: pattern.type,
      pattern_label: pattern.label,
      code: s.code,
      name: s.name,
      market: s.market,
      sectors: s.sectors || [],
      in_liquidity_top100: s.in_liquidity_top100 ?? false,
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
      today_upper_shadow_pct: s.today_upper_shadow_pct ?? null,
      upper_shadow_no_chase: noChase,
      obv_status: s.obv_status ?? null,
      obv_dir_5d: s.obv_dir_5d ?? null,
      obv_filter_tag: s.obv_filter_tag ?? null,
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
    };
  };

  const passesObvHardFilter = (
    pick: Pick<Top3TrustPick, 'obv_status' | 'obv_dir_5d' | 'obv_filter_tag'>,
    stock?: StockRecord,
  ): boolean => {
    const ev = evaluateObvFilter(pick, stock);
    return ev.tag !== null && !ev.isBearPersist;
  };

  const obvRankStock = (s: StockRecord) =>
    evaluateObvFilter(
      { obv_status: s.obv_status, obv_dir_5d: s.obv_dir_5d, obv_filter_tag: s.obv_filter_tag },
      s,
    ).priorityOrder;

  const patternRankStock = (s: StockRecord) =>
    evaluatePatternType(
      {
        pattern_type: s.pattern_type,
        pattern_label: s.pattern_label,
        close: s.close ?? 0,
        ma10: s.ma10 ?? s.mas?.['10']?.value ?? null,
        obv_filter_tag: s.obv_filter_tag ?? null,
      },
      s,
    ).priorityOrder;

  const buildFromStocks = (
    mode: ScreeningMode,
    getDays: (s: StockRecord) => number,
    getAmt: (s: StockRecord) => number,
  ): { primary: Top3TrustPick[]; backup: Top3TrustPick[]; obvExcluded: number } => {
    const primaryChip = stockValues.filter(
      (s) => s.has_data && s.close !== null && getDays(s) >= minDays && getAmt(s) > 0,
    );
    const backupChip = stockValues.filter(
      (s) =>
        s.has_data &&
        s.close !== null &&
        getDays(s) >= backupMinDays &&
        getDays(s) < minDays &&
        getAmt(s) > 0,
    );
    const primaryRaw = primaryChip
      .filter((s) => passesObvHardFilter(s, s))
      .sort(
        (a, b) =>
          patternRankStock(a) - patternRankStock(b) ||
          obvRankStock(a) - obvRankStock(b) ||
          getAmt(b) - getAmt(a),
      );
    const backupRaw = backupChip
      .filter((s) => passesObvHardFilter(s, s))
      .sort(
        (a, b) =>
          patternRankStock(a) - patternRankStock(b) ||
          obvRankStock(a) - obvRankStock(b) ||
          getAmt(b) - getAmt(a),
      );
    const obvExcluded =
      primaryChip.length - primaryRaw.length + (backupChip.length - backupRaw.length);
    return {
      primary: primaryRaw.map((s, idx) => toPick(s, idx + 1, mode, 'primary')),
      backup: backupRaw.map((s, idx) => toPick(s, primaryRaw.length + idx + 1, mode, 'backup')),
      obvExcluded,
    };
  };

  const hasBackendObvFiltered = data?.mode_counts?.B_obv_excluded !== undefined;

  const splitPrebuilt = (
    arr: Top3TrustPick[] | undefined,
    mode: ScreeningMode,
    obvExcludedCount: number,
  ): { primary: Top3TrustPick[]; backup: Top3TrustPick[]; obvExcluded: number } => {
    const items = (arr || [])
      .map((p) => {
        const st = data?.stocks?.[p.code];
        const tier: PickTier = p.tier ?? (p.is_backup ? 'backup' : 'primary');
        const noChase =
          p.upper_shadow_no_chase ??
          st?.upper_shadow_no_chase ??
          ((p.upper_shadow_rate_pct ?? 0) >= RULES_CONFIG.discipline.upperShadowNoChasePct ||
            (p.today_upper_shadow_pct ?? st?.today_upper_shadow_pct ?? 0) >=
              RULES_CONFIG.discipline.todayUpperShadowNoChasePct);
        const pattern = evaluatePatternType(p, st);
        return {
          ...p,
          mode,
          tier,
          is_backup: tier === 'backup',
          pattern_type: pattern.type,
          pattern_label: pattern.label,
          in_liquidity_top100: p.in_liquidity_top100 ?? st?.in_liquidity_top100 ?? false,
          today_upper_shadow_pct: p.today_upper_shadow_pct ?? st?.today_upper_shadow_pct ?? null,
          upper_shadow_no_chase: noChase,
          obv_status: p.obv_status ?? st?.obv_status ?? null,
          obv_dir_5d: p.obv_dir_5d ?? st?.obv_dir_5d ?? null,
          obv_filter_tag: p.obv_filter_tag ?? st?.obv_filter_tag ?? null,
        };
      })
      .filter((p) => passesObvHardFilter(p, data?.stocks?.[p.code]));
    return {
      primary: items.filter((p) => !p.is_backup),
      backup: items.filter((p) => p.is_backup),
      obvExcluded: obvExcludedCount,
    };
  };

  const cPool = hasBackendObvFiltered
    ? splitPrebuilt(data?.mode_c_picks, 'C', data?.mode_counts?.C_obv_excluded ?? 0)
    : buildFromStocks(
        'C',
        (s) => s.dual_consec_buy_days ?? 0,
        (s) => s.dual_net_buy_million ?? 0,
      );

  const dPool = hasBackendObvFiltered
    ? splitPrebuilt(data?.mode_d_picks, 'D', data?.mode_counts?.D_obv_excluded ?? 0)
    : buildFromStocks(
        'D',
        (s) => s.inst_total_consec_buy_days ?? 0,
        (s) => s.inst_total_net_buy_million ?? 0,
      );

  const bPool = hasBackendObvFiltered
    ? splitPrebuilt(data?.mode_b_picks, 'B', data?.mode_counts?.B_obv_excluded ?? 0)
    : buildFromStocks(
        'B',
        (s) => s.foreign_consec_buy_days ?? 0,
        (s) => s.foreign_net_buy_million ?? 0,
      );

  const modeCounts: WatchPoolModeCounts = {
    C_primary: hasBackendObvFiltered ? (data?.mode_counts?.C_primary ?? cPool.primary.length) : cPool.primary.length,
    C_backup: hasBackendObvFiltered ? (data?.mode_counts?.C_backup ?? cPool.backup.length) : cPool.backup.length,
    D_primary: hasBackendObvFiltered ? (data?.mode_counts?.D_primary ?? dPool.primary.length) : dPool.primary.length,
    D_backup: hasBackendObvFiltered ? (data?.mode_counts?.D_backup ?? dPool.backup.length) : dPool.backup.length,
    B_primary: hasBackendObvFiltered ? (data?.mode_counts?.B_primary ?? bPool.primary.length) : bPool.primary.length,
    B_backup: hasBackendObvFiltered ? (data?.mode_counts?.B_backup ?? bPool.backup.length) : bPool.backup.length,
    C_obv_excluded: cPool.obvExcluded,
    D_obv_excluded: dPool.obvExcluded,
    B_obv_excluded: bPool.obvExcluded,
    C: 0,
    D: 0,
    B: 0,
  };
  modeCounts.C = modeCounts.C_primary + modeCounts.C_backup;
  modeCounts.D = modeCounts.D_primary + modeCounts.D_backup;
  modeCounts.B = modeCounts.B_primary + modeCounts.B_backup;

  if (isRedStopTrading) {
    return {
      picks: [],
      allowedModes: [],
      disabledModes: rule.disabledModes,
      pickLimit: 0,
      isRedStopTrading: true,
      isRedDefenseOnly: true,
      modeCounts,
      primaryCount: 0,
      backupCount: 0,
      obvExcludedActiveCount: 0,
      usedFallbackD: false,
    };
  }

  const chosen: Top3TrustPick[] = [];
  const used = new Set<string>();
  let usedFallbackD = false;

  const sortByPatternThenMode = (list: Top3TrustPick[]) =>
    [...list].sort((a, b) => {
      const pa = evaluatePatternType(a, data?.stocks?.[a.code]).priorityOrder;
      const pb = evaluatePatternType(b, data?.stocks?.[b.code]).priorityOrder;
      const ma = a.mode === 'C' ? 0 : 1;
      const mb = b.mode === 'C' ? 0 : 1;
      return pa - pb || ma - mb || a.rank - b.rank;
    });

  const primaryCandidates = sortByPatternThenMode([
    ...cPool.primary.map((p) => ({ ...p, mode: 'C' as ScreeningMode })),
    ...dPool.primary.map((p) => ({ ...p, mode: 'D' as ScreeningMode })),
  ]);
  const backupCandidates = sortByPatternThenMode([
    ...cPool.backup.map((p) => ({ ...p, mode: 'C' as ScreeningMode })),
    ...dPool.backup.map((p) => ({ ...p, mode: 'D' as ScreeningMode })),
  ]);

  for (const p of [...primaryCandidates, ...backupCandidates]) {
    if (chosen.length >= rule.pickLimit) break;
    if (!used.has(p.code)) {
      chosen.push({ ...p, rank: chosen.length + 1 });
      used.add(p.code);
      if (p.mode === 'D') usedFallbackD = true;
    }
  }

  return {
    picks: chosen,
    allowedModes: rule.allowedModes,
    disabledModes: rule.disabledModes,
    pickLimit: rule.pickLimit,
    isRedStopTrading: false,
    isRedDefenseOnly: false,
    modeCounts,
    primaryCount: chosen.filter((p) => !p.is_backup).length,
    backupCount: chosen.filter((p) => p.is_backup).length,
    obvExcludedActiveCount: modeCounts.C_obv_excluded + modeCounts.D_obv_excluded,
    usedFallbackD,
  };
}

export function evaluateDataStaleness(data: MarketDataPayload | null): DataStalenessInfo {
  const expectedTradeDate = getExpectedTaipeiTradeDate();

  if (!data || data.status !== 'ok') {
    return {
      isStale: true,
      severity: 'critical',
      warningText: '尚未取得有效盤後市場數據（data.json 無資料），請先執行每日盤後更新或使用緊急匯入。',
      tradeDate: data?.trade_date ?? null,
      expectedTradeDate,
      daysStale: null,
      lastUpdatedTaipei: data?.last_updated_taipei ?? null,
      twseSource: data?.data_integrity?.twse_source ?? 'unavailable',
      tpexSource: data?.data_integrity?.tpex_source ?? 'unavailable',
      twseTradeDate: data?.data_integrity?.twse_trade_date ?? null,
      tpexTradeDate: data?.data_integrity?.tpex_trade_date ?? null,
      twseError: data?.data_integrity?.twse_error ?? null,
      tpexError: data?.data_integrity?.tpex_error ?? null,
      finmindStatus: data?.data_integrity?.finmind_status ?? 'unknown',
      finmindDailyError: data?.data_integrity?.finmind_daily_error ?? null,
      fallbackLabel: '無資料',
    };
  }

  const integ = data.data_integrity;
  const tradeDate = data.trade_date;
  const fallbackMode = integ?.fallback_mode;
  const fallbackLabel =
    fallbackMode === 'finmind_and_official'
      ? 'FinMind + 官方 T86/MI_INDEX'
      : fallbackMode === 'official_t86_mi_index_fallback'
        ? '官方 TWSE RWD / TPEX 輕量行情'
        : fallbackMode === 'last_success_snapshot'
          ? '最後成功快照（過期備援）'
          : integ?.finmind_status === 'ok'
            ? 'FinMind + 官方資料'
            : '官方公開資料';

  const todayIso = getTodayTaipeiIso();
  let daysStale: number | null =
    typeof integ?.days_stale === 'number' ? integ.days_stale : null;
  if (tradeDate) {
    const tDate = new Date(`${tradeDate}T00:00:00Z`);
    const nowDate = new Date(`${todayIso}T00:00:00Z`);
    if (!Number.isNaN(tDate.getTime()) && !Number.isNaN(nowDate.getTime())) {
      daysStale = Math.max(0, Math.floor((nowDate.getTime() - tDate.getTime()) / 86_400_000));
    }
  }

  const twseSource = integ?.twse_source ?? 'unknown';
  const tpexSource = integ?.tpex_source ?? 'unknown';
  const twseTradeDate = integ?.twse_trade_date ?? null;
  const tpexTradeDate = integ?.tpex_trade_date ?? null;
  const twseError = integ?.twse_error ?? null;
  const tpexError = integ?.tpex_error ?? null;
  const finmindStatus = integ?.finmind_status ?? 'unknown';
  const finmindDailyError = integ?.finmind_daily_error ?? null;

  const warnings: string[] = [];
  let severity: 'fresh' | 'warn' | 'critical' = 'fresh';

  if (tradeDate && daysStale !== null && daysStale > 4) {
    severity = 'critical';
    warnings.push(
      `數據交易日為 ${tradeDate}（已落後 ${daysStale} 天，預期最新交易日 ${expectedTradeDate}），請檢查盤後排程或手動執行更新。`,
    );
  } else if (tradeDate && tradeDate < expectedTradeDate) {
    severity = 'warn';
    warnings.push(
      `數據交易日為 ${tradeDate}，落後預期交易日 ${expectedTradeDate}${
        daysStale !== null ? `（距今 ${daysStale} 天）` : ''
      }；若今日休市請忽略。`,
    );
  }

  if (twseSource !== 'ok') {
    severity = 'critical';
    warnings.push(`上市行情(TWSE)抓取異常${twseError ? `：${twseError}` : ''}`);
  }
  if (tpexSource !== 'ok') {
    severity = 'critical';
    warnings.push(`上櫃行情(TPEX)抓取異常${tpexError ? `：${tpexError}` : ''}`);
  }

  if (integ?.is_stale && warnings.length === 0) {
    severity = daysStale !== null && daysStale > 4 ? 'critical' : 'warn';
    warnings.push(
      integ.stale_reason ||
        `API 抓取異常，目前顯示最後成功數據（交易日 ${tradeDate ?? '未知'}），請勿誤當今日新數據。`,
    );
  }

  const isStale = warnings.length > 0;
  return {
    isStale,
    severity: isStale ? severity : 'fresh',
    warningText: isStale ? warnings.join(' ') : null,
    tradeDate,
    expectedTradeDate,
    daysStale,
    lastUpdatedTaipei: data.last_updated_taipei ?? null,
    twseSource,
    tpexSource,
    twseTradeDate,
    tpexTradeDate,
    twseError,
    tpexError,
    finmindStatus,
    finmindDailyError,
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
 * 觀察池內嵌試算：依統一 rules_config 計算結構停損（低點 - 1.5~2%）、
 * +1.5R 保本觸發（停損移至成本 ×1.006）、2R 賣 50%、剩餘守 10MA（收盤破才出、解除 Day11 上限），
 * 以及 20/30/50 分批或 20% 試單股數。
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
  const breakevenPrice = computeBreakevenPrice(entryPrice, regimeRule, hardStopPrice);
  const breakevenStopPrice = computeBreakevenStopPrice(entryPrice, regimeRule);
  const breakevenTriggerR = regimeRule.breakevenTriggerR;
  const breakevenPct =
    entryPrice > 0 ? Number((((breakevenPrice - entryPrice) / entryPrice) * 100).toFixed(2)) : 0;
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
      breakevenStopPrice,
      breakevenTriggerR,
      breakevenPct,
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
      breakevenStopPrice,
      breakevenTriggerR,
      breakevenPct,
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
    breakevenStopPrice,
    breakevenTriggerR,
    breakevenPct,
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
  const breakevenTriggerPrice = computeBreakevenPrice(card.entryPrice, regimeRule, card.hardStopPrice);
  const breakevenStopPrice = computeBreakevenStopPrice(card.entryPrice, regimeRule);
  const tp1TargetPrice = computeRegimeTp1Price(card.entryPrice, card.hardStopPrice, regimeRule);

  const effectiveStop =
    card.stage === 'half_sold'
      ? Math.max(card.hardStopPrice, breakevenStopPrice)
      : card.hardStopPrice;

  const trailMaValue = getTrailMaValue(stock, regimeRule);
  const hitHardStop = isActivePosition && refPrice !== null && refPrice <= effectiveStop;
  const hitTp1 = card.stage === 'bought' && refPrice !== null && refPrice >= tp1TargetPrice;
  const hitBreakeven =
    card.stage === 'bought' && refPrice !== null && refPrice >= breakevenTriggerPrice && !hitTp1;
  // 剩餘一半守 10MA，收盤跌破 10MA 才出
  const closeForTrail = hasOverride ? refPrice : (stock?.close ?? null);
  const hitTrailMaBreak =
    card.stage === 'half_sold' &&
    closeForTrail !== null &&
    trailMaValue !== null &&
    closeForTrail < trailMaValue;

  // 解除 Day11 強制結算上限：獲利且站穩 10MA 就續抱
  const day11Settle = false;
  const holdingWinnerAbove10Ma =
    isActivePosition &&
    refPrice !== null &&
    pnlPct !== null &&
    pnlPct > 0 &&
    trailMaValue !== null &&
    refPrice >= trailMaValue &&
    (card.stage === 'half_sold' || daysHeld >= RULES_CONFIG.discipline.daySettle);

  const day5Check =
    card.stage === 'bought' &&
    daysHeld >= RULES_CONFIG.discipline.dayCheck &&
    (pnlPct === null || pnlPct <= 0);

  let severity: CardAlertStatus['severity'] = 'neutral';
  let headlineAlert: string | null = null;

  if (card.stage === 'planned') {
    severity = 'neutral';
    headlineAlert = `篩出隔日直接進場（不等回測 5MA）｜硬停損 ${card.hardStopPrice.toFixed(2)} · +1.5R (${breakevenTriggerPrice.toFixed(2)}) 移保本至 ${breakevenStopPrice.toFixed(2)}`;
  } else if (hitHardStop) {
    severity = 'danger';
    headlineAlert =
      card.stage === 'half_sold'
        ? `跌破保本停損 ${effectiveStop.toFixed(2)}（成本×1.006），立即執行全出`
        : `觸及硬停損 ${card.hardStopPrice.toFixed(2)}，紀律執行停損（當日不買回）`;
  } else if (hitTrailMaBreak) {
    severity = 'danger';
    headlineAlert = hasOverride
      ? `盤中低於 ${regimeRule.trailMaLabel} (${trailMaValue?.toFixed(2)})：確認收盤跌破 ${regimeRule.trailMaLabel} 才全數了結`
      : `收盤跌破 ${regimeRule.trailMaLabel} (${trailMaValue?.toFixed(2)})，剩餘獲利部位依紀律全數了結`;
  } else if (hitTp1) {
    severity = 'success';
    headlineAlert = `觸及 ${regimeRule.tp1RMultiple}R 停利 (${tp1TargetPrice.toFixed(2)})，賣出一半、剩餘守 ${regimeRule.trailMaLabel}（收盤跌破才出）`;
  } else if (hitBreakeven) {
    severity = 'success';
    headlineAlert = `達 +${regimeRule.breakevenTriggerR}R (${breakevenTriggerPrice.toFixed(2)})，停損上移至成本×1.006 (${breakevenStopPrice.toFixed(2)}) 保本`;
  } else if (holdingWinnerAbove10Ma) {
    severity = 'success';
    headlineAlert = `獲利且站穩 ${regimeRule.trailMaLabel} (${trailMaValue?.toFixed(2)})，已解除 Day11 上限、續抱拉長贏家（收盤跌破 10MA 才出）`;
  } else if (day5Check) {
    severity = 'warning';
    headlineAlert = `已持 Day ${daysHeld} 仍未脫離成本區，檢視動能是否發動、不強抱弱勢股`;
  }

  return {
    refPrice,
    refPriceLabel,
    pnlPct,
    daysHeld,
    trailMaLabel: regimeRule.trailMaLabel,
    trailMaValue,
    breakevenTriggerPrice,
    breakevenStopPrice,
    tp1TargetPrice,
    hitHardStop,
    hitTp1,
    hitBreakeven,
    hitTrailMaBreak,
    holdingWinnerAbove10Ma,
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
      tag: '紅燈停做鐵律',
      title: '紅燈不適合操作／空手等待，全面停做新單',
      quote: '多數人不會一次畢業，都是一次凹一個大的畢業了。大盤跌破月線轉紅燈時不給任何買進標的，現金就是最好的部位。',
      tone: 'red',
    },
    {
      id: 'red_2',
      tag: '現有持股紀律',
      title: '既有多單照守硬停損／2R 賣半／收盤破 10MA 才出',
      quote: '紅燈不開新倉，手中既有多單仍照原劇本執行：破硬停損立刻閃人、獲利且站穩 10MA 續抱、收盤破 10MA 全出。',
      tone: 'red',
    },
    {
      id: 'red_3',
      tag: '禁攤平接刀',
      title: '跌幅大不構成進場理由，絕不向下攤平',
      quote: '越跌買越多，部位最大的時候，正是判斷最沒被證實的時候。等大盤站回月線轉黃／綠燈再重新啟動選股。',
      tone: 'red',
    },
  ],
  yellow: [
    {
      id: 'yellow_1',
      tag: '隔日直接進場',
      title: '篩出隔日直接進場（不等回測 5MA），發動型優先',
      quote: '回測證實等回測 5MA 表現最差，強勢標的往往不回頭。主選 C 雙共振／D 遞補，發動型排前面、隔日直接按紀律進場。',
      tone: 'yellow',
    },
    {
      id: 'yellow_2',
      tag: '出場拉長贏家',
      title: '+1.5R 才移保本(成本×1.006)、2R 賣半、剩守 10MA',
      quote: '保本別移太早免得被洗掉。達 +1.5R 才移停損至成本×1.006，2R 先賣一半，剩餘守 10MA 收盤跌破才出、解除 Day11 上限。',
      tone: 'yellow',
    },
    {
      id: 'yellow_3',
      tag: '黃燈水位控管',
      title: '總曝險 ≤ 40%、單筆風險 0.8%（實驗減半 0.4%）',
      quote: '籌碼雙共振才有人幫你抬轎；嚴守硬停損零凹單，把大賠鎖死、讓贏家靠 10MA 走完波段。',
      tone: 'yellow',
    },
  ],
  green: [
    {
      id: 'green_1',
      tag: '出場拉長贏家',
      title: '2R 賣一半、剩餘守 10MA 收盤破才出（解除 Day11 上限）',
      quote: '別太早把贏家趕下車！+1.5R 才移保本至成本×1.006，2R 落袋一半後剩餘只看收盤是否跌破 10MA，站穩就續抱吃完整段魚身。',
      tone: 'green',
    },
    {
      id: 'green_2',
      tag: '隔日直接進場',
      title: '發動型優先、篩出隔日直接進場（不等回測 5MA）',
      quote: '曝險 60–80%、單筆風險 1.0%（實驗減半 0.5%）。主選 C 雙共振、D 遞補，發動型優先切入，最多管好 3 檔大綱卡。',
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
      tag: '資料不足停做',
      title: '數據未齊前視同紅燈：紅燈不適合操作／空手等待',
      quote: '沒有完整數據就不開新單。待盤後數據更新確認加權 20MA 站穩轉黃／綠燈，再啟動 C/D 觀察池。',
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
      tag: '崩盤防禦停做',
      title: '紅燈不適合操作／空手等待，現金是最高戰力',
      quote: '市場失控時不需要當英雄。紅燈全面停做新單、不顯示任何買進標的，等大盤重回月線再出手。',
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

// ============================================================================
// 20 筆實驗紀錄：零手動環境快照凍結、滑價 / R 倍數、4 分紀律評分、5 大判定門檻、
// 同期 0050 對照組與影子模擬（不停損抱 11 天）
// ============================================================================

export function buildFrozenEnvSnapshot(params: {
  code: string;
  chipSource: ChipSource;
  data: MarketDataPayload | null;
  trafficLight: TrafficLightEvaluation;
  latestTemp: MarketTemperatureEntry | null;
}): FrozenEnvSnapshot {
  const { code, chipSource, data, trafficLight, latestTemp } = params;
  const st = data?.stocks?.[code];
  const twoii = data?.market?.twoii;

  const twoiiRsPct =
    twoii?.vs_twii_5d_pct !== undefined && twoii.vs_twii_5d_pct !== null
      ? twoii.vs_twii_5d_pct
      : twoii?.vs_twii_1d_pct !== undefined && twoii.vs_twii_1d_pct !== null
        ? twoii.vs_twii_1d_pct
        : null;

  let instiConsecBuyDays = 0;
  if (st) {
    if (chipSource === 'C') {
      instiConsecBuyDays = st.dual_consec_buy_days ?? 0;
    } else if (chipSource === 'D') {
      instiConsecBuyDays = st.inst_total_consec_buy_days ?? 0;
    } else if (chipSource === 'B') {
      instiConsecBuyDays = st.foreign_consec_buy_days ?? 0;
    } else {
      instiConsecBuyDays = Math.max(
        st.dual_consec_buy_days ?? 0,
        st.foreign_consec_buy_days ?? 0,
        st.trust_consec_buy_days ?? 0,
        st.inst_total_consec_buy_days ?? 0,
      );
    }
  }

  const sector =
    st?.sectors && st.sectors.length > 0 ? st.sectors[0] : st?.market || '未分類';

  return {
    capturedAt: data?.trade_date || getTodayTaipeiIso(),
    light: trafficLight.light,
    twiiClose: trafficLight.twiiClose,
    twiiDistMa20Pct: trafficLight.distMa20Pct,
    twoiiRsPct,
    atr14Pct: st?.atr14_pct ?? null,
    upperShadowRatePct: st?.upper_shadow_rate_pct ?? null,
    chipSource,
    instiConsecBuyDays,
    sector,
    msbkTemp: latestTemp && Number.isFinite(latestTemp.twTemp) ? latestTemp.twTemp : null,
  };
}

export function computeDisciplineScore(checks: DisciplineScoreChecks): number {
  return (
    (checks.entryRule ? 1 : 0) +
    (checks.sizingRule ? 1 : 0) +
    (checks.hardStopZeroHold ? 1 : 0) +
    (checks.tpTimeRule ? 1 : 0)
  );
}

export function computeSlippageAndR(params: {
  plannedEntry: number;
  actualEntry: number;
  plannedExit: number;
  actualExit: number;
  hardStopPrice: number;
}): {
  entrySlippagePct: number;
  exitSlippagePct: number;
  totalSlippagePct: number;
  realizedR: number;
} {
  const { plannedEntry, actualEntry, plannedExit, actualExit, hardStopPrice } = params;
  // 買進滑價：實際買貴為正值（不利滑價），買便宜為負值（有利改善）
  const entrySlippagePct =
    plannedEntry > 0
      ? Number((((actualEntry - plannedEntry) / plannedEntry) * 100).toFixed(2))
      : 0;
  // 賣出滑價：實際賣低為正值（不利滑價），賣更高為負值（有利改善）
  const exitSlippagePct =
    plannedExit > 0
      ? Number((((plannedExit - actualExit) / plannedExit) * 100).toFixed(2))
      : 0;
  const totalSlippagePct = Number((entrySlippagePct + exitSlippagePct).toFixed(2));
  const riskPerShare = actualEntry - hardStopPrice;
  const realizedR =
    riskPerShare > 0 ? Number(((actualExit - actualEntry) / riskPerShare).toFixed(2)) : 0;

  return {
    entrySlippagePct,
    exitSlippagePct,
    totalSlippagePct,
    realizedR,
  };
}

function lookupCloseNearDate(
  history: [string, number][] | undefined,
  targetDate: string,
  maxCalendarGapDays = 5,
): { date: string; close: number } | null {
  if (!history || history.length === 0 || !targetDate) return null;
  // 1. 先找精確日期
  for (let i = 0; i < history.length; i += 1) {
    if (history[i][0] === targetDate && history[i][1] > 0) {
      return { date: history[i][0], close: history[i][1] };
    }
  }
  const targetMs = Date.parse(`${targetDate}T00:00:00Z`);
  if (Number.isNaN(targetMs)) return null;

  // 2. 找 <= targetDate 最近一個交易日（差距在 maxCalendarGapDays 內）
  let bestPrev: { date: string; close: number; diffDays: number } | null = null;
  let bestNext: { date: string; close: number; diffDays: number } | null = null;
  for (const [d, c] of history) {
    if (c <= 0) continue;
    const ms = Date.parse(`${d}T00:00:00Z`);
    if (Number.isNaN(ms)) continue;
    const diffDays = (ms - targetMs) / 86_400_000;
    if (diffDays <= 0 && Math.abs(diffDays) <= maxCalendarGapDays) {
      if (!bestPrev || Math.abs(diffDays) < bestPrev.diffDays) {
        bestPrev = { date: d, close: c, diffDays: Math.abs(diffDays) };
      }
    } else if (diffDays > 0 && diffDays <= maxCalendarGapDays) {
      if (!bestNext || diffDays < bestNext.diffDays) {
        bestNext = { date: d, close: c, diffDays };
      }
    }
  }
  if (bestPrev) return { date: bestPrev.date, close: bestPrev.close };
  if (bestNext) return { date: bestNext.date, close: bestNext.close };
  return null;
}

export interface TradeControlMetrics {
  etf0050EntryClose: number | null;
  etf0050ExitClose: number | null;
  etf0050ReturnPct: number | null;
  alphaVs0050Pct: number | null;
  shadowStatus: 'locked_day11' | 'tracking_live' | 'no_data';
  shadowDayCount: number | null;
  shadowDate: string | null;
  shadowPrice: number | null;
  shadowReturnPct: number | null;
  shadowPnlNtd: number | null;
  disciplineVsShadowNtd: number | null;
}

export function evaluateTradeControls(
  trade: ExperimentTradeRecord,
  data: MarketDataPayload | null,
): TradeControlMetrics {
  const actualEntry = trade.actualEntryPrice ?? trade.entryPrice;

  // 1. 同期 0050 對照組
  const hist0050 = data?.benchmarks?.etf_0050?.history;
  const p0050In = lookupCloseNearDate(hist0050, trade.entryDate);
  const p0050Out = lookupCloseNearDate(hist0050, trade.exitDate);
  const etf0050ReturnPct =
    p0050In && p0050Out && p0050In.close > 0
      ? Number((((p0050Out.close - p0050In.close) / p0050In.close) * 100).toFixed(2))
      : null;
  const alphaVs0050Pct =
    etf0050ReturnPct !== null ? Number((trade.pnlPct - etf0050ReturnPct).toFixed(2)) : null;

  // 2. 影子模擬（沒停損直接抱 11 個交易日）
  const stockCloses = data?.recent_closes?.[trade.code];
  let shadowStatus: TradeControlMetrics['shadowStatus'] = 'no_data';
  let shadowDayCount: number | null = null;
  let shadowDate: string | null = null;
  let shadowPrice: number | null = null;
  let shadowReturnPct: number | null = null;
  let shadowPnlNtd: number | null = null;
  let disciplineVsShadowNtd: number | null = null;

  if (stockCloses && stockCloses.length > 0 && actualEntry > 0) {
    // 找出 >= entryDate 的交易日序列（優先用個股自身收盤日，確保價位真實存在）
    const fromEntry = stockCloses.filter(([d, c]) => d >= trade.entryDate && c > 0);
    if (fromEntry.length >= 11) {
      const [d11, c11] = fromEntry[10]; // index 0 = Day 1, index 10 = Day 11
      shadowStatus = 'locked_day11';
      shadowDayCount = 11;
      shadowDate = d11;
      shadowPrice = c11;
    } else if (fromEntry.length >= 1) {
      const [dLast, cLast] = fromEntry[fromEntry.length - 1];
      shadowStatus = 'tracking_live';
      shadowDayCount = fromEntry.length;
      shadowDate = dLast;
      shadowPrice = cLast;
    }
  } else if (data?.stocks?.[trade.code]?.close && actualEntry > 0) {
    const st = data.stocks[trade.code];
    if (st.date && st.date >= trade.entryDate && st.close !== null) {
      shadowStatus = 'tracking_live';
      shadowDayCount = countTradingDaysHeld(trade.entryDate, data.trading_dates, data.trade_date);
      shadowDate = st.date;
      shadowPrice = st.close;
    }
  }

  if (shadowPrice !== null && actualEntry > 0) {
    shadowReturnPct = Number((((shadowPrice - actualEntry) / actualEntry) * 100).toFixed(2));
    shadowPnlNtd = Math.round((shadowPrice - actualEntry) * trade.shares);
    disciplineVsShadowNtd = trade.pnlNtd - shadowPnlNtd;
  }

  return {
    etf0050EntryClose: p0050In?.close ?? null,
    etf0050ExitClose: p0050Out?.close ?? null,
    etf0050ReturnPct,
    alphaVs0050Pct,
    shadowStatus,
    shadowDayCount,
    shadowDate,
    shadowPrice,
    shadowReturnPct,
    shadowPnlNtd,
    disciplineVsShadowNtd,
  };
}

export interface ExperimentGateResult {
  key: 'compliance' | 'zero_hold' | 'max_loss_r' | 'payoff_ratio' | 'max_drawdown';
  label: string;
  thresholdText: string;
  currentText: string;
  subText: string;
  status: 'pass' | 'fail' | 'pending';
}

export interface ExperimentAuditSummary {
  completedCount: number;
  targetCount: number;
  maxPossibleScore: number; // targetCount * 4 = 80
  scoredCount: number;
  earnedScore: number;
  currentMaxScore: number; // scoredCount * 4
  complianceRatePct: number | null;
  zeroHoldRatePct: number | null;
  worstLossR: number | null;
  payoffRatio: number | null;
  maxDrawdownPct: number | null;
  avgEntrySlippagePct: number | null;
  avgExitSlippagePct: number | null;
  avgTotalSlippagePct: number | null;
  totalActualPnlNtd: number;
  avgActualReturnPct: number | null;
  winRatePct: number | null;
  benchmark0050Count: number;
  avg0050ReturnPct: number | null;
  avgAlphaVs0050Pct: number | null;
  shadowComparedCount: number;
  shadowLockedCount: number;
  shadowActualSumNtd: number;
  shadowHold11dSumNtd: number;
  shadowSavedNtd: number;
  gates: ExperimentGateResult[];
  allGatesPassed: boolean;
  perTradeControls: Record<string, TradeControlMetrics>;
}

export function evaluateExperimentAudit(
  trades: ExperimentTradeRecord[],
  data: MarketDataPayload | null,
  currentCapital: number,
  targetCount = RULES_CONFIG.discipline.experimentTargetTrades,
): ExperimentAuditSummary {
  const completedCount = trades.length;
  const maxPossibleScore = targetCount * 4;
  const perTradeControls: Record<string, TradeControlMetrics> = {};

  for (const t of trades) {
    perTradeControls[t.id] = evaluateTradeControls(t, data);
  }

  // 1. 紀律評分（每筆 4 分，滿分 80）與零凹單率
  const scoredTrades = trades.filter(
    (t) => typeof t.disciplineScore === 'number' || Boolean(t.disciplineChecks),
  );
  const scoredCount = scoredTrades.length;
  const earnedScore = scoredTrades.reduce((sum, t) => {
    if (t.disciplineChecks) return sum + computeDisciplineScore(t.disciplineChecks);
    return sum + (t.disciplineScore ?? 0);
  }, 0);
  const currentMaxScore = scoredCount * 4;
  const complianceRatePct =
    currentMaxScore > 0 ? Number(((earnedScore / currentMaxScore) * 100).toFixed(1)) : null;

  const zeroHoldChecks = trades.filter((t) => Boolean(t.disciplineChecks));
  const zeroHoldPassed = zeroHoldChecks.filter((t) => t.disciplineChecks?.hardStopZeroHold).length;
  const zeroHoldRatePct =
    zeroHoldChecks.length > 0
      ? Number(((zeroHoldPassed / zeroHoldChecks.length) * 100).toFixed(1))
      : null;

  // 2. 單筆最大虧損 R 與賺賠比
  const tradesWithR = trades.filter(
    (t) => typeof t.realizedR === 'number' && Number.isFinite(t.realizedR),
  );
  const negativeRs = tradesWithR
    .map((t) => t.realizedR!)
    .filter((r) => r < 0);
  const worstLossR =
    tradesWithR.length > 0
      ? negativeRs.length > 0
        ? Number(Math.max(...negativeRs.map((r) => Math.abs(r))).toFixed(2))
        : 0
      : null;

  const winTrades = trades.filter((t) => t.pnlNtd > 0);
  const lossTrades = trades.filter((t) => t.pnlNtd < 0);
  let payoffRatio: number | null = null;
  let payoffInfinite = false;
  if (tradesWithR.length > 0) {
    const winRs = tradesWithR.filter((t) => t.realizedR! > 0).map((t) => t.realizedR!);
    const lossRs = tradesWithR.filter((t) => t.realizedR! < 0).map((t) => Math.abs(t.realizedR!));
    if (winRs.length > 0 && lossRs.length > 0) {
      const avgWin = winRs.reduce((a, b) => a + b, 0) / winRs.length;
      const avgLoss = lossRs.reduce((a, b) => a + b, 0) / lossRs.length;
      payoffRatio = avgLoss > 0 ? Number((avgWin / avgLoss).toFixed(2)) : null;
    } else if (winRs.length > 0 && lossRs.length === 0) {
      payoffInfinite = true;
    }
  } else if (winTrades.length > 0 && lossTrades.length > 0) {
    const avgWin = winTrades.reduce((s, t) => s + t.pnlNtd, 0) / winTrades.length;
    const avgLoss = Math.abs(lossTrades.reduce((s, t) => s + t.pnlNtd, 0) / lossTrades.length);
    payoffRatio = avgLoss > 0 ? Number((avgWin / avgLoss).toFixed(2)) : null;
  } else if (winTrades.length > 0 && lossTrades.length === 0) {
    payoffInfinite = true;
  }

  // 3. 累積最大回撤 %（按出場日期時間軸計算）
  const chronological = [...trades].sort((a, b) => a.exitDate.localeCompare(b.exitDate));
  const baseCapital =
    chronological.find((t) => t.capitalAtEntry && t.capitalAtEntry > 0)?.capitalAtEntry ??
    (currentCapital > 0 ? currentCapital : 0);

  let maxDrawdownPct: number | null = null;
  if (completedCount > 0 && baseCapital > 0) {
    let equity = baseCapital;
    let peak = baseCapital;
    let maxDd = 0;
    for (const t of chronological) {
      equity += t.pnlNtd;
      if (equity > peak) peak = equity;
      const ddPct = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
      if (ddPct > maxDd) maxDd = ddPct;
    }
    maxDrawdownPct = Number(maxDd.toFixed(2));
  }

  // 4. 平均進出場滑價
  const entrySlips = trades
    .map((t) => t.entrySlippagePct)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const exitSlips = trades
    .map((t) => t.exitSlippagePct)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  const totalSlips = trades
    .map((t) => t.totalSlippagePct)
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v));

  const avg = (arr: number[]) =>
    arr.length > 0 ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : null;

  // 5. 實際績效 / 同期 0050 / 影子模擬 11 天對照
  const totalActualPnlNtd = trades.reduce((s, t) => s + t.pnlNtd, 0);
  const avgActualReturnPct =
    completedCount > 0
      ? Number((trades.reduce((s, t) => s + t.pnlPct, 0) / completedCount).toFixed(2))
      : null;
  const winRatePct =
    completedCount > 0
      ? Number(((trades.filter((t) => t.outcome === 'win').length / completedCount) * 100).toFixed(1))
      : null;

  const bench0050Returns: number[] = [];
  const alpha0050List: number[] = [];
  let shadowComparedCount = 0;
  let shadowLockedCount = 0;
  let shadowActualSumNtd = 0;
  let shadowHold11dSumNtd = 0;

  for (const t of trades) {
    const ctrl = perTradeControls[t.id];
    if (ctrl.etf0050ReturnPct !== null) {
      bench0050Returns.push(ctrl.etf0050ReturnPct);
      if (ctrl.alphaVs0050Pct !== null) alpha0050List.push(ctrl.alphaVs0050Pct);
    }
    if (ctrl.shadowStatus !== 'no_data' && ctrl.shadowPnlNtd !== null) {
      shadowComparedCount += 1;
      if (ctrl.shadowStatus === 'locked_day11') shadowLockedCount += 1;
      shadowActualSumNtd += t.pnlNtd;
      shadowHold11dSumNtd += ctrl.shadowPnlNtd;
    }
  }

  const gates: ExperimentGateResult[] = [
    {
      key: 'compliance',
      label: '紀律遵守率',
      thresholdText: '≥ 85%',
      currentText: complianceRatePct !== null ? `${complianceRatePct}%` : '尚無評分',
      subText:
        scoredCount > 0
          ? `${earnedScore} / ${currentMaxScore} 分（20筆滿分 ${maxPossibleScore}）`
          : `每筆 4 分・目標 ≥ ${Math.ceil(maxPossibleScore * 0.85)}/${maxPossibleScore}`,
      status:
        complianceRatePct === null
          ? 'pending'
          : complianceRatePct >= 85
            ? 'pass'
            : 'fail',
    },
    {
      key: 'zero_hold',
      label: '硬停損零凹單',
      thresholdText: '= 100%',
      currentText: zeroHoldRatePct !== null ? `${zeroHoldRatePct}%` : '尚無評分',
      subText:
        zeroHoldChecks.length > 0
          ? `${zeroHoldPassed} / ${zeroHoldChecks.length} 筆零凹單`
          : '不得向下攤平或拖延硬停損',
      status:
        zeroHoldRatePct === null
          ? 'pending'
          : zeroHoldRatePct === 100
            ? 'pass'
            : 'fail',
    },
    {
      key: 'max_loss_r',
      label: '單筆最大虧損',
      thresholdText: '≤ 1.2R',
      currentText:
        worstLossR !== null
          ? worstLossR === 0
            ? '0.00R'
            : `-${worstLossR.toFixed(2)}R`
          : '尚無樣本',
      subText:
        tradesWithR.length > 0
          ? `已追蹤 ${tradesWithR.length} 筆實現 R 倍數`
          : '結算自動依實際進出場算 R',
      status:
        worstLossR === null ? 'pending' : worstLossR <= 1.2 ? 'pass' : 'fail',
    },
    {
      key: 'payoff_ratio',
      label: '賺賠比',
      thresholdText: '≥ 1.3',
      currentText: payoffInfinite
        ? '全勝 (∞)'
        : payoffRatio !== null
          ? `${payoffRatio.toFixed(2)}`
          : '待盈虧樣本',
      subText: `${winTrades.length} 勝 / ${lossTrades.length} 負`,
      status: payoffInfinite
        ? 'pass'
        : payoffRatio === null
          ? 'pending'
          : payoffRatio >= 1.3
            ? 'pass'
            : 'fail',
    },
    {
      key: 'max_drawdown',
      label: '累積最大回撤',
      thresholdText: '≤ 3.0%',
      currentText: maxDrawdownPct !== null ? `-${maxDrawdownPct.toFixed(2)}%` : '待設定資金',
      subText:
        baseCapital > 0
          ? `基準資金 NT$${baseCapital.toLocaleString()}`
          : '請先設定總資金計算回撤',
      status:
        maxDrawdownPct === null
          ? 'pending'
          : maxDrawdownPct <= 3.0
            ? 'pass'
            : 'fail',
    },
  ];

  const allGatesPassed =
    completedCount >= targetCount && gates.every((g) => g.status === 'pass');

  return {
    completedCount,
    targetCount,
    maxPossibleScore,
    scoredCount,
    earnedScore,
    currentMaxScore,
    complianceRatePct,
    zeroHoldRatePct,
    worstLossR,
    payoffRatio,
    maxDrawdownPct,
    avgEntrySlippagePct: avg(entrySlips),
    avgExitSlippagePct: avg(exitSlips),
    avgTotalSlippagePct: avg(totalSlips),
    totalActualPnlNtd,
    avgActualReturnPct,
    winRatePct,
    benchmark0050Count: bench0050Returns.length,
    avg0050ReturnPct: avg(bench0050Returns),
    avgAlphaVs0050Pct: avg(alpha0050List),
    shadowComparedCount,
    shadowLockedCount,
    shadowActualSumNtd,
    shadowHold11dSumNtd,
    shadowSavedNtd: shadowActualSumNtd - shadowHold11dSumNtd,
    gates,
    allGatesPassed,
    perTradeControls,
  };
}
