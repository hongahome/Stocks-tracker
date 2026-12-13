import {
  BlueprintCard,
  BossQuote,
  MarketDataPayload,
  MarketTemperatureEntry,
  StockRecord,
  StoppedReclaimWatch,
  TrafficLightState,
} from '../types/warroom';

export type TemperatureZone = 'extreme_cold' | 'cold' | 'neutral' | 'overheated' | 'none';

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
  label: string;
  exposureCapPct: number;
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

export interface CardAlertStatus {
  refPrice: number | null;
  refPriceLabel: string;
  pnlPct: number | null;
  daysHeld: number;
  hitHardStop: boolean;
  hitTp1: boolean;
  hitBreakeven: boolean;
  hitEma5Break: boolean;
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
  if (t < 20) {
    return {
      hasRecord: true,
      entry: latestTemp,
      zone: 'extreme_cold',
      label: '極冷保守・燈號降一級',
      shortLabel: '極冷保守',
      actionHint: '台股溫度 < 20 極冷保守，大盤環境燈號自動降一級，嚴守現金與防禦上限。',
      downgradesLight: true,
    };
  }
  if (t < 40) {
    return {
      hasRecord: true,
      entry: latestTemp,
      zone: 'cold',
      label: '偏冷・保守節奏',
      shortLabel: '偏冷',
      actionHint: '台股溫度 20–40 偏冷，進場節奏宜保守、只挑最強勢領先族群。',
      downgradesLight: false,
    };
  }
  if (t <= 60) {
    return {
      hasRecord: true,
      entry: latestTemp,
      zone: 'neutral',
      label: '中性・常態紀律',
      shortLabel: '中性',
      actionHint: '台股溫度 40–60 中性，依常態燈號上限與停損紀律操作。',
      downgradesLight: false,
    };
  }
  return {
    hasRecord: true,
    entry: latestTemp,
    zone: 'overheated',
    label: '偏熱・提醒獲利了結',
    shortLabel: '偏熱提醒',
    actionHint: '台股溫度 > 60 偏熱，提醒分批獲利了結、嚴禁追高擴大曝險。',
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
    return {
      light: 'unknown',
      baseLight: 'unknown',
      downgradedByTemp: false,
      tempEval,
      label: '資料不足・保守防守',
      exposureCapPct: 30,
      singleRiskPct: manualCrashMode ? 0.5 : 0.8,
      crashMode: manualCrashMode,
      reason:
        twii?.traffic_light_reason ||
        '尚未取得完整加權指數或 20MA 數據，暫不判定燈號（保守套用紅燈持股 ≤ 30% 上限）',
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
  let exposureCapPct = twii.exposure_cap_pct ?? 30;
  if (baseLight === 'unknown') {
    if (close >= ma20 && twii.ma20_dir_5d !== 'down') {
      baseLight = 'green';
      exposureCapPct = 70;
    } else if (close < ma20 && ((distMa20Pct ?? 0) <= -2 || twii.broke_20d_low)) {
      baseLight = 'red';
      exposureCapPct = 30;
    } else {
      baseLight = 'yellow';
      exposureCapPct = 50;
    }
  }

  if (crashMode) {
    baseLight = 'red';
    exposureCapPct = 30;
  }

  let light: TrafficLightState = baseLight;
  let downgradedByTemp = false;
  if (tempEval.downgradesLight) {
    if (baseLight === 'green') {
      light = 'yellow';
      exposureCapPct = 50;
      downgradedByTemp = true;
    } else if (baseLight === 'yellow') {
      light = 'red';
      exposureCapPct = 30;
      downgradedByTemp = true;
    } else if (baseLight === 'red') {
      light = 'red';
      exposureCapPct = 30;
    }
  }

  const singleRiskPct = crashMode ? 0.5 : 0.8;
  const labelMap: Record<TrafficLightState, string> = {
    green: '綠燈・偏多推進',
    yellow: downgradedByTemp ? '黃燈・極冷降級防守' : '黃燈・月線震盪',
    red: crashMode
      ? '紅燈・崩盤防禦'
      : downgradedByTemp
        ? '紅燈・極冷降級防守'
        : '紅燈・破線防守',
    unknown: '資料不足・保守防守',
  };

  const shortLightName: Record<TrafficLightState, string> = {
    green: '綠燈',
    yellow: '黃燈',
    red: '紅燈',
    unknown: '未知',
  };

  let reason =
    manualCrashMode && !autoCrash
      ? `已手動啟用崩盤防禦模式：個股總持股上限 ≤ 30%，單筆風險降為 0.5%`
      : twii.traffic_light_reason ||
        `加權指數 ${close.toLocaleString()} vs 20MA ${ma20.toLocaleString()}（乖離 ${
          distMa20Pct !== null ? `${distMa20Pct > 0 ? '+' : ''}${distMa20Pct.toFixed(2)}%` : '--'
        }）`;

  if (tempEval.downgradesLight && tempEval.entry) {
    if (downgradedByTemp) {
      reason += `｜MSBK 溫度 ${tempEval.entry.twTemp} (<20 極冷保守)，燈號由${shortLightName[baseLight]}自動降一級至${shortLightName[light]}（上限 ≤ ${exposureCapPct}%）`;
    } else {
      reason += `｜MSBK 溫度 ${tempEval.entry.twTemp} (<20 極冷保守，已處最高防守層級)`;
    }
  }

  return {
    light,
    baseLight,
    downgradedByTemp,
    tempEval,
    label: labelMap[light],
    exposureCapPct,
    singleRiskPct,
    crashMode,
    reason,
    twiiClose: close,
    twiiChangePct: changePct,
    ma20,
    distMa20Pct,
    tradeDate: date,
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
    // 超過 4 個日曆日（扣除週末仍超過 2 個交易日）即標記過期警告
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

/**
 * 依真實台股交易日陣列計算持有交易天數 (Day 1 = 進場當日；最長觀察 11 日)
 */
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

  // 若 entryDate 恰好是新的一天（尚未進 trading_dates）或 todayIso 超過 latestTradeDate，補足工作日
  const lastKnownDate =
    sortedRealDates.length > 0
      ? sortedRealDates[sortedRealDates.length - 1]
      : latestTradeDate && latestTradeDate >= entryDate
        ? latestTradeDate
        : null;

  if (count === 0) {
    // 沒有涵蓋到的區間，以週一～週五計算真實工作日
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

  const isHalvedByLossStreak = consecutiveLosses >= 3;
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

  const multiplier = (isHalvedByExperiment ? 0.5 : 1) * (isHalvedByLossStreak ? 0.5 : 1);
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

export function evaluateCardAlerts(
  card: BlueprintCard,
  stock: StockRecord | undefined,
  daysHeld: number,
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

  const hitHardStop = isActivePosition && refPrice !== null && refPrice <= effectiveStop;
  const hitTp1 = card.stage === 'bought' && refPrice !== null && refPrice >= card.tp1Price;
  const hitBreakeven =
    card.stage === 'bought' && refPrice !== null && refPrice >= card.breakevenPrice && !hitTp1;
  const hitEma5Break =
    card.stage === 'half_sold' &&
    refPrice !== null &&
    stock?.ema5 !== undefined &&
    stock.ema5 !== null &&
    refPrice < stock.ema5;

  const day11Settle = isActivePosition && daysHeld >= 11;
  const day5Check = card.stage === 'bought' && daysHeld >= 5 && daysHeld < 11;

  let severity: CardAlertStatus['severity'] = 'neutral';
  let headlineAlert: string | null = null;

  if (hitHardStop) {
    severity = 'danger';
    headlineAlert =
      card.stage === 'half_sold'
        ? `跌破保本/停損價 ${effectiveStop}，立即執行全出`
        : `觸及硬停損 ${card.hardStopPrice}，紀律執行停損（當日不買回）`;
  } else if (hitEma5Break) {
    severity = 'danger';
    headlineAlert = `跌破 5EMA (${stock?.ema5})，獲利部位依規則全數了結`;
  } else if (day11Settle) {
    severity = 'warning';
    headlineAlert = `已達 Day ${daysHeld}/11 結算門檻，依紀律結算檢討`;
  } else if (hitTp1) {
    severity = 'success';
    headlineAlert = `觸及第 1 停利 +7.5% (${card.tp1Price})，執行賣出一半並改守 5EMA`;
  } else if (hitBreakeven) {
    severity = 'success';
    headlineAlert = `達 +5% (${card.breakevenPrice})，停損上移至成本 ${card.entryPrice} 保本`;
  } else if (day5Check) {
    severity = 'warning';
    headlineAlert = `Day ${daysHeld}/11 檢查點：確認動能是否發動，不強抱死水股`;
  }

  return {
    refPrice,
    refPriceLabel,
    pnlPct,
    daysHeld,
    hitHardStop,
    hitTp1,
    hitBreakeven,
    hitEma5Break,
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
      tag: '紅燈鐵律',
      title: '月線之下，先活下來才有資格談賺錢',
      quote: '多數人不會一次畢業，都是一次凹一個大的畢業了。紅燈總持股壓在 30% 以內，跌破硬停損不准改守季線。',
      tone: 'red',
    },
    {
      id: 'red_2',
      tag: '防接刀',
      title: '跌幅大本身不構成進場理由',
      quote: '感覺便宜就接刀沒有失效依據，不做。停損後當日嚴禁手癢買回，真強勢隔日帶量站回賣價 +1% 再上車。',
      tone: 'red',
    },
    {
      id: 'red_3',
      tag: '禁攤平',
      title: '絕不向下攤平，絕不憑感覺加張',
      quote: '越跌買越多，部位最大的時候，正是判斷最沒被證實的時候。先決定能虧 0.8%（崩盤 0.5%），再算股數。',
      tone: 'red',
    },
  ],
  yellow: [
    {
      id: 'yellow_1',
      tag: '黃燈紀律',
      title: '月線附近震盪，進場分兩批不追高',
      quote: '不到位置，不急著做。寧可錯過，也不要勉強進場，別一股腦衝進去當繼父。總持股嚴控 50% 上限。',
      tone: 'yellow',
    },
    {
      id: 'yellow_2',
      tag: '時間紀律',
      title: 'Day 5 檢查、Day 11 結算，不抱死水股',
      quote: '資金停在不會動的標的也是機會成本。進場後 5 天看動能、+5% 先保本、+7.5% 先賣一半落袋。',
      tone: 'yellow',
    },
    {
      id: 'yellow_3',
      tag: '只做籌碼前排',
      title: '只挑投信連買前三名，放棄後段班',
      quote: '籌碼集中才有人幫你抬轎；如果連投信連買的股票都走不動，今天保留現金就是完成工作。',
      tone: 'yellow',
    },
  ],
  green: [
    {
      id: 'green_1',
      tag: '綠燈推進',
      title: '順勢抱牢，賣一半後守 5EMA 讓獲利奔跑',
      quote: '別被低成本錨定了，優勢在於你已經把 +7.5% 的一半獲利存在手上。剩下那半守住 5EMA，活下去比什麼都重要。',
      tone: 'green',
    },
    {
      id: 'green_2',
      tag: '上限紀律',
      title: '再強勢也嚴守 70% 上限與最多 3 檔',
      quote: '感覺是魔鬼，總是讓你墜入深淵。順風時最容易放大部位，單筆風險鎖死 0.8%、同時最多管好 3 檔大綱卡。',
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
      title: '行情數據未齊前，保守視同紅燈上限 30%',
      quote: '沒有把握與完整數據就不重壓。先等盤後數據更新確認 20MA 位置，再依紀律進場。',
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
      title: '崩盤模式單筆風險減半，現金是最高戰力',
      quote: '市場失控時不需要當英雄。單筆風險壓到 0.5%，沒有明確結構低點就空手觀望。',
      tone: 'red',
    });
  }
  if (consecutiveLosses >= 5) {
    extras.push({
      id: 'dyn_loss5',
      tag: '連虧 5 筆停手 3 天',
      title: '強制冷靜 3 個交易日，切斷報復性交易',
      quote: '連虧 5 筆代表節奏與盤面不同步，現在最賺錢的動作就是關掉下單軟體停手 3 天。',
      tone: 'red',
    });
  } else if (consecutiveLosses >= 3) {
    extras.push({
      id: 'dyn_loss3',
      tag: '連虧 3 筆減半',
      title: '下一筆部位自動減半，直到重新找回勝率',
      quote: '連虧 3 筆時不要想一把翻本，把部位砍半先找回執行節奏。',
      tone: 'yellow',
    });
  }

  // 合併使用者自行新增的自訂語錄（依對應燈號 severity 優先呈現）
  const customMatched = userQuotes
    .filter((q) => q.enabled && q.isCustom && (light === 'unknown' || q.severity === light || q.trigger === 'always_checklist'))
    .map<DynamicLightQuote>((q) => ({
      id: q.id,
      tag: '自訂老大語錄',
      title: q.title,
      quote: q.quote,
      tone: q.severity,
    }));

  return [...extras, ...customMatched, ...base].slice(0, 6);
}
