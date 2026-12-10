import { CONCENTRATION_RULES, REGIME_SPECS } from '../constants/warroomRules';
import {
  BossQuote,
  HoldingPosition,
  MaSystemMode,
  MarketDataPayload,
  MarketRegimeId,
  ResearchItem,
  StockRecord,
  TradeJournalEntry,
} from '../types/warroom';

export interface ValuationCell {
  epsLabel: string;
  epsValue: number;
  peLabel: string;
  peValue: number;
  targetPrice: number;
  returnPct: number | null;
}

export interface ValuationMatrixResult {
  valid: boolean;
  reason?: string;
  rows: ValuationCell[][];
  conservativeUpsidePct: number | null;
  stressDownsidePct: number | null;
}

export function computeValuationMatrix(item: ResearchItem, currentPrice: number | null): ValuationMatrixResult {
  if (item.estimatedEps === null || item.estimatedEps <= 0) {
    return {
      valid: false,
      reason: '尚未輸入預估 EPS，無法計算估值情境',
      rows: [],
      conservativeUpsidePct: null,
      stressDownsidePct: null,
    };
  }
  const pes = [
    { label: '再下修 PE', val: item.peLower },
    { label: '目前 PE', val: item.peCurrent },
    { label: '保守回升 PE', val: item.peConservative },
    { label: '接近前高 PE', val: item.peNearHigh },
  ];
  if (pes.some((p) => p.val === null || p.val <= 0)) {
    return {
      valid: false,
      reason: '請填寫完整的四段本益比區間（需大於 0）',
      rows: [],
      conservativeUpsidePct: null,
      stressDownsidePct: null,
    };
  }

  const epsScenarios = [
    { label: 'EPS 如期 (100%)', val: item.estimatedEps },
    { label: 'EPS 少 10% (90%)', val: item.estimatedEps * 0.9 },
    { label: 'EPS 少 20% (80%)', val: item.estimatedEps * 0.8 },
  ];

  const rows: ValuationCell[][] = epsScenarios.map((es) =>
    pes.map((pe) => {
      const target = Number((es.val * (pe.val as number)).toFixed(2));
      const ret =
        currentPrice && currentPrice > 0
          ? Number((((target - currentPrice) / currentPrice) * 100).toFixed(1))
          : null;
      return {
        epsLabel: es.label,
        epsValue: Number(es.val.toFixed(2)),
        peLabel: pe.label,
        peValue: pe.val as number,
        targetPrice: target,
        returnPct: ret,
      };
    }),
  );

  // 保守情境上漲空間：EPS 少 10% × 保守回升 PE；壓力情境下跌風險：EPS 少 20% × 再下修 PE
  const conservativeUpsidePct = rows[1]?.[2]?.returnPct ?? null;
  const stressDownsidePct = rows[2]?.[0]?.returnPct ?? null;

  return {
    valid: true,
    rows,
    conservativeUpsidePct,
    stressDownsidePct,
  };
}

export interface VennResult {
  fundamentalOk: boolean;
  fundamentalNote: string;
  valuationOk: boolean;
  valuationNote: string;
  rsOk: boolean | null;
  rsNote: string;
  allPassed: boolean;
}

export function evaluateThreeCircleVenn(
  item: ResearchItem,
  stock: StockRecord | undefined,
  currentPrice: number | null,
): VennResult {
  const checksCount = Object.values(item.checks).filter(Boolean).length;
  const isDeteriorating = item.correctionType === 'fundamental_deterioration';
  const fundamentalOk = !isDeteriorating && checksCount >= 4 && item.correctionType !== '';
  const fundamentalNote = isDeteriorating
    ? '修正類型為「基本面惡化」，紅燈禁做'
    : `已完成 ${checksCount}/5 項檢查${item.correctionType ? '' : '（未選修正類型）'}`;

  const matrix = computeValuationMatrix(item, currentPrice);
  const valuationOk = Boolean(
    matrix.valid &&
      matrix.conservativeUpsidePct !== null &&
      matrix.conservativeUpsidePct >= 15 &&
      (matrix.stressDownsidePct === null || matrix.conservativeUpsidePct > Math.abs(matrix.stressDownsidePct)),
  );
  const valuationNote = !matrix.valid
    ? matrix.reason || '無法試算'
    : `保守空間 ${matrix.conservativeUpsidePct ?? '--'}% / 壓力風險 ${matrix.stressDownsidePct ?? '--'}%`;

  let rsOk: boolean | null = null;
  let rsNote = '資料不足，暫不判定（尚未抓到此股 RS 數據）';
  if (stock?.has_data && stock.rs_market_dir) {
    rsOk = stock.rs_market_dir === 'up' || Boolean(stock.rs_10d_up) || (stock.excess_10d ?? -999) > 0;
    rsNote = rsOk
      ? `相對大盤 RS 轉強（10日超額 ${stock.excess_10d ?? '--'}%）`
      : `相對大盤 RS 偏弱（方向：${stock.rs_market_dir}）`;
  }

  return {
    fundamentalOk,
    fundamentalNote,
    valuationOk,
    valuationNote,
    rsOk,
    rsNote,
    allPassed: Boolean(fundamentalOk && valuationOk && rsOk === true),
  };
}

export interface StockDiagnosticResult {
  light: 'red' | 'yellow' | 'green' | 'insufficient';
  headline: string;
  reasons: string[];
  triggeredQuotes: BossQuote[];
  biasOverheated: boolean;
  overheadBlocked: boolean;
  weakSectorBreadth: boolean;
}

export function evaluateStockDiagnostic(
  stock: StockRecord | undefined,
  maMode: MaSystemMode,
  quotes: BossQuote[],
  scenariosChecked?: {
    wantAvgDown?: boolean;
    wantChangeLine?: boolean;
    wantChangeReason?: boolean;
    wantFeelingSize?: boolean;
    profitAnchor?: boolean;
  },
): StockDiagnosticResult {
  const enabledQuotes = quotes.filter((q) => q.enabled);
  const pickQuotes = (triggers: BossQuote['trigger'][]) =>
    enabledQuotes.filter((q) => triggers.includes(q.trigger) || q.trigger === 'always_checklist');

  if (!stock || !stock.has_data || stock.close === null || !stock.mas) {
    return {
      light: 'insufficient',
      headline: '資料不足，暫不判定',
      reasons: ['尚未執行盤後資料抓取或個股無有效報價，無法判讀均線、乖離與壓力位置。'],
      triggeredQuotes: enabledQuotes.filter((q) => q.trigger === 'always_checklist'),
      biasOverheated: false,
      overheadBlocked: false,
      weakSectorBreadth: false,
    };
  }

  const ma20 = stock.mas['20'];
  const midKey = maMode === 'ma47' ? '47' : '60';
  const maMid = stock.mas[midKey];
  if (!ma20 || ma20.value === null) {
    return {
      light: 'insufficient',
      headline: '資料不足，暫不判定',
      reasons: [`歷史 K 棒僅 ${stock.history_days} 日，不足以計算 MA20，禁止強行亮燈。`],
      triggeredQuotes: enabledQuotes.filter((q) => q.trigger === 'always_checklist'),
      biasOverheated: false,
      overheadBlocked: false,
      weakSectorBreadth: false,
    };
  }

  const reasons: string[] = [];
  const triggers: BossQuote['trigger'][] = [];

  // 1. 股性自適應乖離過大
  const bias = stock.ma20_bias_pct ?? 0;
  const threshold = stock.adaptive_bias_threshold;
  const biasOverheated = threshold !== null && threshold !== undefined && bias > threshold;
  if (biasOverheated) {
    reasons.push(`MA20 乖離 +${bias.toFixed(2)}% 超過此股近 60 日股性門檻 +${threshold.toFixed(2)}%`);
    triggers.push('bias_overheated');
  }

  // 2. 空頭排列或跌破 MA20
  const bearStructure =
    ma20.pos === 'below' &&
    ma20.dir_5d === 'down' &&
    (maMid?.value === null || ma20.value < (maMid?.value ?? Infinity));
  if (bearStructure) {
    reasons.push('股價在 MA20 之下且均線下彎，屬空頭結構（不應只因跌幅大就接刀）');
    triggers.push('bear_catching_knife');
  }

  // 3. 上方第一道壓力空間不足 (依 ATR 1.5 倍自適應)
  const res = maMode === 'ma47' ? stock.first_res_47 : stock.first_res_60;
  const overheadBlocked = Boolean(
    res &&
      res.dir_5d !== 'up' &&
      ((res.space_in_atr !== null && res.space_in_atr < 1.5) || res.space_pct < 2.5),
  );
  if (overheadBlocked && res) {
    reasons.push(
      `上方緊鄰下彎壓力 ${res.label} (${res.value})，僅剩 ${res.space_pct}% 空間（約 ${res.space_in_atr ?? '--'}x ATR），空間不足禁追高`,
    );
    triggers.push('bias_overheated');
  }

  // 4. 單股強但所屬族群廣度 < 50%
  const weakSectorBreadth = Boolean(
    ma20.pos === 'above' &&
      stock.primary_sector_breadth_pct !== null &&
      stock.primary_sector_breadth_pct !== undefined &&
      stock.primary_sector_breadth_pct < 50,
  );
  if (weakSectorBreadth) {
    reasons.push(`所屬族群站上 MA20 廣度僅 ${stock.primary_sector_breadth_pct}%（未達 50% 觀察門檻）`);
    triggers.push('single_stock_weak_sector');
  }

  // 5. 飆股規則檢核
  if (stock.sectors.length > 0 && !stock.is_sector_top3) {
    triggers.push('momentum_laggard');
  }
  if (stock.prev_close && stock.close < stock.prev_close) {
    triggers.push('momentum_break_prev_close');
  }
  if (stock.low_liquidity_flag || stock.volumeless_surge_flag) {
    reasons.push('量能異常或流動性偏低（防範無量硬拉）');
    triggers.push('momentum_volumeless');
  }
  if (stock.anti_drop_leader) {
    reasons.push('大盤破底期間個股維持抗跌與相對強勢');
    triggers.push('market_down_stock_resilient');
  }

  // 6. 使用者行為檢核情境
  if (scenariosChecked?.wantAvgDown) {
    triggers.push('averaging_down', 'momentum_averaging_down');
  }
  if (scenariosChecked?.wantChangeLine) {
    triggers.push('stop_loss_broken');
  }
  if (scenariosChecked?.wantChangeReason) {
    triggers.push('changing_reason_when_trapped');
  }
  if (scenariosChecked?.wantFeelingSize) {
    triggers.push('feeling_position_size');
  }
  if (scenariosChecked?.profitAnchor) {
    triggers.push('profit_target_anchor');
  }

  // 決定燈號
  let light: StockDiagnosticResult['light'] = 'green';
  let headline = '結構合規，可依計畫紀律追蹤';

  if (
    bearStructure ||
    biasOverheated ||
    overheadBlocked ||
    stock.meta.is_disposition ||
    scenariosChecked?.wantAvgDown ||
    scenariosChecked?.wantChangeLine ||
    scenariosChecked?.wantChangeReason ||
    scenariosChecked?.wantFeelingSize
  ) {
    light = 'red';
    headline = '紅燈警戒：目前位置或行為違反紀律，不建議買進／加碼';
  } else if (weakSectorBreadth || ma20.pos === 'below' || stock.obv_status === '在下方') {
    light = 'yellow';
    headline = '黃燈觀察：僅屬局部候選訊號，未達全面共振前控制小倉或保留現金';
  }

  if (reasons.length === 0) {
    reasons.push('價格站穩關鍵均線之上，上方壓力空間與股性乖離均在合理區間。');
  }

  return {
    light,
    headline,
    reasons,
    triggeredQuotes: pickQuotes(triggers),
    biasOverheated,
    overheadBlocked,
    weakSectorBreadth,
  };
}

export interface HoldingInspection {
  holdingId: string;
  alertLevel: 'red' | 'yellow' | 'ok' | 'no_data';
  alerts: string[];
  daysHeld: number;
  currentPrice: number | null;
  unrealizedPnlNtd: number | null;
  plannedRiskNtd: number;
  marketValueNtd: number;
}

export function inspectHolding(
  h: HoldingPosition,
  stock: StockRecord | undefined,
  maMode: MaSystemMode,
  todayStr: string,
): HoldingInspection {
  const entryTs = Date.parse(h.entryDate);
  const nowTs = Date.parse(todayStr);
  const daysHeld =
    Number.isFinite(entryTs) && Number.isFinite(nowTs)
      ? Math.max(0, Math.round((nowTs - entryTs) / 86400000))
      : 0;

  const riskPerShare = Math.max(0, h.entryPrice - h.stopPrice + h.bufferPerShare);
  const plannedRiskNtd = Math.round(riskPerShare * h.shares);

  if (!stock || !stock.has_data || stock.close === null) {
    return {
      holdingId: h.id,
      alertLevel: 'no_data',
      alerts: ['無最新日線報價（請確認是否已更新 data.json 或加入 watchlist.json）'],
      daysHeld,
      currentPrice: null,
      unrealizedPnlNtd: null,
      plannedRiskNtd,
      marketValueNtd: Math.round(h.entryPrice * h.shares),
    };
  }

  const close = stock.close;
  const alerts: string[] = [];
  let level: HoldingInspection['alertLevel'] = 'ok';

  // 1. 跌破失效價
  if (close < h.stopPrice) {
    alerts.push(`跌破失效價 ${h.stopPrice}（現價 ${close}），應立即執行停損`);
    level = 'red';
  }

  // 2. 跌破對應出場均線
  const mas = stock.mas || {};
  if (h.purpose === 'tactical_ma5_ma10') {
    const ma5 = mas['5']?.value;
    const ma10 = mas['10']?.value;
    if ((ma5 && close < ma5) || (ma10 && close < ma10)) {
      alerts.push(`跌破機動倉均線（MA5: ${ma5 ?? '--'} / MA10: ${ma10 ?? '--'}）`);
      level = 'red';
    }
  } else if (h.purpose === 'swing_ma20') {
    const ma20 = mas['20']?.value;
    if (ma20 && close < ma20) {
      alerts.push(`跌破波段防守線 MA20 (${ma20})`);
      level = 'red';
    }
  } else if (h.purpose === 'trend_ma60_ma47') {
    const midP = maMode === 'ma47' ? '47' : '60';
    const maMid = mas[midP]?.value;
    if (maMid && close < maMid) {
      alerts.push(`跌破趨勢線 MA${midP} (${maMid})`);
      level = 'red';
    }
  } else if (h.purpose === 'momentum_rocket') {
    if (stock.prev_close && close < stock.prev_close) {
      alerts.push(`火箭型觸發出場：跌破前一日收盤價 ${stock.prev_close}`);
      level = 'red';
    }
    if (stock.is_black_candle_high_vol) {
      alerts.push('火箭型爆量收黑警示：請依盤勢減碼或全出');
      level = 'red';
    }
  } else if (h.purpose === 'momentum_stack') {
    const ma10 = mas['10']?.value;
    const ma5 = mas['5']?.value;
    if (h.consolidationLow && close < h.consolidationLow) {
      alerts.push(`堆疊型跌破整理區低點 ${h.consolidationLow}，提醒全出`);
      level = 'red';
    } else if (ma10 && close < ma10) {
      alerts.push(`堆疊型跌破 MA10 (${ma10})，提醒全出`);
      level = 'red';
    } else if (ma5 && close < ma5) {
      alerts.push(`堆疊型跌破 MA5 (${ma5})，提醒減碼 70%`);
      if (level !== 'red') level = 'yellow';
    }
  }

  // 3. 時間停損檢核
  if (h.timeStopDays > 0 && daysHeld >= h.timeStopDays && close <= h.entryPrice) {
    alerts.push(`已持有 ${daysHeld} 天達時間停損上限（${h.timeStopDays} 天）且未脫離成本區`);
    level = 'red';
  }

  // 4. 逆勢倉 5 項投資假設落空或過熱
  if (h.thesisItems && h.thesisItems.length > 0) {
    const failed = h.thesisItems.filter((item) => item.status === 'failed');
    if (failed.length > 0) {
      alerts.push(`投資假設落空／過熱：${failed.map((f) => f.label).join('、')}，立即提醒減碼或出場`);
      level = 'red';
    }
  }

  // 5. 處置股警示
  if (stock.meta.is_disposition) {
    alerts.push('個股目前列入處置股（注意流動性風險）');
    if (level === 'ok') level = 'yellow';
  }

  return {
    holdingId: h.id,
    alertLevel: level,
    alerts,
    daysHeld,
    currentPrice: close,
    unrealizedPnlNtd: Math.round((close - h.entryPrice) * h.shares),
    plannedRiskNtd,
    marketValueNtd: Math.round(close * h.shares),
  };
}

export interface PortfolioRiskAudit {
  totalEquity: number;
  totalMarketValue: number;
  totalEquityPct: number;
  maxEquityPctAllowed: number;
  totalPlannedRiskNtd: number;
  totalPlannedRiskPct: number;
  maxTotalRiskPctAllowed: number;
  stockConcentrationViolations: string[];
  themeConcentrationViolations: string[];
  sectorRiskViolations: string[];
  isOverTotalRisk: boolean;
  isOverEquityCap: boolean;
}

export function auditPortfolioRisk(
  equity: number,
  regime: MarketRegimeId,
  holdings: HoldingPosition[],
  data: MarketDataPayload | null,
  maMode: MaSystemMode,
  todayStr: string,
): PortfolioRiskAudit {
  const spec = REGIME_SPECS[regime];
  const inspections = holdings.map((h) =>
    inspectHolding(h, data?.stocks[h.code], maMode, todayStr),
  );

  const mvByStock = new Map<string, number>();
  const mvBySector = new Map<string, number>();
  const riskBySector = new Map<string, number>();

  let totalMv = 0;
  let totalRisk = 0;

  holdings.forEach((h, idx) => {
    const insp = inspections[idx];
    totalMv += insp.marketValueNtd;
    totalRisk += insp.plannedRiskNtd;

    mvByStock.set(h.code, (mvByStock.get(h.code) ?? 0) + insp.marketValueNtd);
    const sec = h.sector || '未分類';
    mvBySector.set(sec, (mvBySector.get(sec) ?? 0) + insp.marketValueNtd);
    riskBySector.set(sec, (riskBySector.get(sec) ?? 0) + insp.plannedRiskNtd);
  });

  const safeEquity = equity > 0 ? equity : 0;
  const totalEquityPct = safeEquity > 0 ? (totalMv / safeEquity) * 100 : 0;
  const totalPlannedRiskPct = safeEquity > 0 ? (totalRisk / safeEquity) * 100 : 0;

  const stockConcentrationViolations: string[] = [];
  const themeConcentrationViolations: string[] = [];
  const sectorRiskViolations: string[] = [];

  if (safeEquity > 0) {
    mvByStock.forEach((mv, code) => {
      const pct = (mv / safeEquity) * 100;
      if (pct > CONCENTRATION_RULES.singleStockMaxPctOfEquity) {
        stockConcentrationViolations.push(`${code} 市值占淨值 ${pct.toFixed(1)}%（上限 10%）`);
      }
    });
    mvBySector.forEach((mv, sec) => {
      const pct = (mv / safeEquity) * 100;
      if (pct > CONCENTRATION_RULES.sameThemeMaxPctOfEquity) {
        themeConcentrationViolations.push(`${sec} 總市值占淨值 ${pct.toFixed(1)}%（上限 25%）`);
      }
    });
    const halfMaxRisk = spec.totalOpenRiskPct * CONCENTRATION_RULES.sameSectorMaxShareOfTotalRisk;
    riskBySector.forEach((rNtd, sec) => {
      const pct = (rNtd / safeEquity) * 100;
      if (pct > halfMaxRisk) {
        sectorRiskViolations.push(`${sec} 計畫風險 ${pct.toFixed(2)}%（超過環境上限一半 ${halfMaxRisk.toFixed(2)}%）`);
      }
    });
  }

  return {
    totalEquity: safeEquity,
    totalMarketValue: totalMv,
    totalEquityPct: Number(totalEquityPct.toFixed(1)),
    maxEquityPctAllowed: spec.maxEquityPct,
    totalPlannedRiskNtd: totalRisk,
    totalPlannedRiskPct: Number(totalPlannedRiskPct.toFixed(2)),
    maxTotalRiskPctAllowed: spec.totalOpenRiskPct,
    stockConcentrationViolations,
    themeConcentrationViolations,
    sectorRiskViolations,
    isOverTotalRisk: safeEquity > 0 && totalPlannedRiskPct > spec.totalOpenRiskPct,
    isOverEquityCap: safeEquity > 0 && totalEquityPct > spec.maxEquityPct,
  };
}

export interface JournalAnalytics {
  totalCount: number;
  winRatePct: number;
  avgWinR: number;
  avgLossR: number;
  netExpectancyR: number;
  maxDrawdownPct: number;
  weeklyLossPct: number;
  consecutiveFalseBreakouts: number;
  pauseTriggered: boolean;
  pauseReasons: string[];
}

export function computeJournalAnalytics(
  entries: TradeJournalEntry[],
  accountEquity: number,
  costR = 0.05,
): JournalAnalytics {
  if (entries.length === 0) {
    return {
      totalCount: 0,
      winRatePct: 0,
      avgWinR: 0,
      avgLossR: 0,
      netExpectancyR: 0,
      maxDrawdownPct: 0,
      weeklyLossPct: 0,
      consecutiveFalseBreakouts: 0,
      pauseTriggered: false,
      pauseReasons: [],
    };
  }

  const sorted = [...entries].sort((a, b) => a.date.localeCompare(b.date));
  const wins = sorted.filter((e) => e.realizedR > 0);
  const losses = sorted.filter((e) => e.realizedR <= 0);

  const p = wins.length / sorted.length;
  const avgWinR = wins.length > 0 ? wins.reduce((s, e) => s + e.realizedR, 0) / wins.length : 0;
  const avgLossR =
    losses.length > 0 ? Math.abs(losses.reduce((s, e) => s + e.realizedR, 0) / losses.length) : 0;
  const netExpectancyR = p * avgWinR - (1 - p) * avgLossR - costR;

  // 最大回撤 (依已實現損益相對於帳戶淨值推估，無損益元時改以 0.5% per R 換算近似參考)
  let peak = accountEquity > 0 ? accountEquity : 100;
  let cur = peak;
  let maxDd = 0;
  for (const e of sorted) {
    const delta =
      e.realizedPnlNtd !== null
        ? e.realizedPnlNtd
        : accountEquity > 0
          ? e.realizedR * accountEquity * 0.005
          : e.realizedR * 0.5;
    cur += delta;
    if (cur > peak) peak = cur;
    const dd = peak > 0 ? ((peak - cur) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
  }

  // 近 7 日累計虧損比例
  const latestTs = Date.parse(sorted[sorted.length - 1].date) || Date.now();
  const weekAgoTs = latestTs - 7 * 86400000;
  const weekPnl = sorted
    .filter((e) => (Date.parse(e.date) || 0) >= weekAgoTs)
    .reduce((acc, e) => {
      if (e.realizedPnlNtd !== null) return acc + e.realizedPnlNtd;
      return acc + (accountEquity > 0 ? e.realizedR * accountEquity * 0.005 : 0);
    }, 0);
  const weeklyLossPct = accountEquity > 0 && weekPnl < 0 ? (Math.abs(weekPnl) / accountEquity) * 100 : 0;

  // 連續同類假突破次數（自最後一筆往回算）
  let consecutiveFalseBreakouts = 0;
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].isFalseBreakout) {
      consecutiveFalseBreakouts++;
    } else {
      break;
    }
  }

  const pauseReasons: string[] = [];
  if (weeklyLossPct >= 2) {
    pauseReasons.push(`單週累計虧損達淨值 ${weeklyLossPct.toFixed(2)}%（已達 2% 警戒線）`);
  }
  if (consecutiveFalseBreakouts >= 3) {
    pauseReasons.push(`已連續 ${consecutiveFalseBreakouts} 次假突破虧損（達 3 次上限）`);
  }
  if (maxDd >= 5) {
    pauseReasons.push(`累計最大回撤達 ${maxDd.toFixed(2)}%（已達 5% 強制停火線）`);
  }

  return {
    totalCount: sorted.length,
    winRatePct: Number((p * 100).toFixed(1)),
    avgWinR: Number(avgWinR.toFixed(2)),
    avgLossR: Number(avgLossR.toFixed(2)),
    netExpectancyR: Number(netExpectancyR.toFixed(2)),
    maxDrawdownPct: Number(maxDd.toFixed(2)),
    weeklyLossPct: Number(weeklyLossPct.toFixed(2)),
    consecutiveFalseBreakouts,
    pauseTriggered: pauseReasons.length > 0,
    pauseReasons,
  };
}
