export type MarketRegimeId = 'panic' | 'stabilize' | 'repair' | 'trend';

export type MaSystemMode = 'ma60' | 'ma47';

export type StrategyType = 'swing' | 'contrarian' | 'momentum';

export type CorrectionType = 'sentiment' | 'valuation_reset' | 'fundamental_deterioration';

export type ThesisStatus = 'fulfilled' | 'tracking' | 'failed';

export type QuoteSeverity = 'red' | 'yellow' | 'green';

export type QuoteTriggerKey =
  | 'bias_overheated'
  | 'bear_catching_knife'
  | 'single_stock_weak_sector'
  | 'stop_loss_broken'
  | 'changing_reason_when_trapped'
  | 'averaging_down'
  | 'feeling_position_size'
  | 'profit_target_anchor'
  | 'momentum_laggard'
  | 'momentum_break_prev_close'
  | 'momentum_averaging_down'
  | 'momentum_volumeless'
  | 'market_down_stock_resilient'
  | 'always_checklist';

export interface SmaMetric {
  period: number;
  value: number | null;
  pos: 'above' | 'below' | null;
  dist_pct: number | null;
  dir_5d: 'up' | 'flat' | 'down' | null;
  deduct_tomorrow: number | null;
  deduct_5d_min: number | null;
  deduct_5d_max: number | null;
  insufficient_days: number | null;
}

export interface OverheadResistance {
  period: number;
  label: string;
  value: number;
  dir_5d: 'up' | 'flat' | 'down' | null;
  space_pct: number;
  space_in_atr: number | null;
}

export interface StockMeta {
  capital_billion: number | null;
  is_small_cap: boolean | null;
  monthly_rev_yoy: number | null;
  monthly_rev_period: string | null;
  is_disposition: boolean | null;
  is_attention: boolean | null;
  inst_foreign_net: number | null;
  inst_trust_net: number | null;
  inst_total_net: number | null;
  margin_balance: number | null;
  margin_chg: number | null;
}

export interface StockFinMind {
  broker_diff_1d: number | null;
  broker_diff_5d: number | null;
  chip_concentration_5d: number | null;
  gross_margin_pct: number | null;
  operating_margin_pct: number | null;
  fin_quarter: string | null;
  finmind_note: string;
}

export interface SectorRankTag {
  sector: string;
  rank: number;
}

export type TrafficLightState = 'green' | 'yellow' | 'red' | 'unknown';

export type ScreeningMode = 'C' | 'D' | 'B';

export type PickTier = 'primary' | 'backup';

export type ObvFilterTag = 'bull_turn' | 'bull_above' | 'neutral_recover' | 'bear_persist';

export type PatternStyleType = 'breakout' | 'basing';

export interface Top3TrustPick {
  rank: number;
  mode?: ScreeningMode;
  tier?: PickTier;
  is_backup?: boolean;
  pattern_type?: PatternStyleType;
  pattern_label?: '發動型' | '打底型';
  code: string;
  name: string;
  market: 'TWSE' | 'TPEX';
  sectors: string[];
  close: number;
  change_pct: number | null;
  ema3?: number | null;
  ema5: number | null;
  ma10?: number | null;
  low_5d: number | null;
  atr14: number | null;
  atr14_pct: number | null;
  structural_stop_price: number | null;
  upper_shadow_rate_pct: number | null;
  today_upper_shadow_pct?: number | null;
  upper_shadow_no_chase?: boolean;
  in_liquidity_top100?: boolean;
  obv_status?: '剛上穿' | '持續在上方' | '在下方' | null;
  obv_dir_5d?: 'up' | 'flat' | 'down' | null;
  obv_filter_tag?: ObvFilterTag | null;
  trust_consec_buy_days: number;
  trust_net_buy_million: number;
  trust_consec_buy_million: number | null;
  foreign_consec_buy_days?: number;
  foreign_net_buy_million?: number;
  foreign_consec_buy_million?: number | null;
  dual_consec_buy_days?: number;
  dual_net_buy_million?: number;
  dual_consec_buy_million?: number | null;
  inst_total_consec_buy_days?: number;
  inst_total_net_buy_million?: number;
  inst_total_consec_buy_million?: number | null;
  inst_foreign_net_lots?: number | null;
  inst_trust_net_lots: number | null;
  inst_total_net_lots?: number | null;
  is_disposition: boolean | null;
  is_attention: boolean | null;
}

export interface MarketTemperatureEntry {
  id: string;
  date: string;
  twTemp: number;
  usTemp: number | null;
  drawdown60dPct: number | null;
  leadingSectors: string[];
  laggingSectors: string[];
  note: string;
  authorUid?: string;
}

export interface StockRecord {
  code: string;
  name: string;
  market: 'TWSE' | 'TPEX';
  has_data: boolean;
  history_days: number;
  date: string | null;
  open?: number | null;
  high?: number | null;
  low?: number | null;
  close: number | null;
  prev_close?: number | null;
  prev_high?: number | null;
  prev_low?: number | null;
  change_pct?: number | null;
  volume_lots?: number | null;
  value_billion?: number | null;
  vol_ma5_lots?: number | null;
  mas?: Record<string, SmaMetric>;
  ema3?: number | null;
  ema5?: number | null;
  ma10?: number | null;
  low_5d?: number | null;
  short_entangle_pct?: number | null;
  atr14?: number | null;
  atr14_pct?: number | null;
  structural_stop_price?: number | null;
  upper_shadow_rate_pct?: number | null;
  today_upper_shadow_pct?: number | null;
  upper_shadow_no_chase?: boolean;
  in_liquidity_top100?: boolean;
  trust_consec_buy_days?: number | null;
  trust_net_buy_million?: number | null;
  trust_consec_buy_million?: number | null;
  trust_history_days?: number | null;
  foreign_consec_buy_days?: number | null;
  foreign_net_buy_million?: number | null;
  foreign_consec_buy_million?: number | null;
  dual_consec_buy_days?: number | null;
  dual_net_buy_million?: number | null;
  dual_consec_buy_million?: number | null;
  inst_total_consec_buy_days?: number | null;
  inst_total_net_buy_million?: number | null;
  inst_total_consec_buy_million?: number | null;
  ma20_bias_pct?: number | null;
  bias_60d_p85?: number | null;
  adaptive_bias_threshold?: number | null;
  stage_60?: string | null;
  stage_47?: string | null;
  first_res_60?: OverheadResistance | null;
  first_res_47?: OverheadResistance | null;
  obv?: number | null;
  obv20?: number | null;
  obv_status?: '剛上穿' | '持續在上方' | '在下方' | null;
  obv_dir_5d?: 'up' | 'flat' | 'down' | null;
  obv_filter_tag?: ObvFilterTag | null;
  pattern_type?: PatternStyleType;
  pattern_label?: '發動型' | '打底型';
  rs_market_dir?: 'up' | 'flat' | 'down' | null;
  rs_10d_up?: boolean | null;
  excess_3d?: number | null;
  excess_10d?: number | null;
  ret_3d?: number | null;
  ret_10d?: number | null;
  ret_30d?: number | null;
  low_20d?: number | null;
  stock_broke_low?: boolean;
  is_black_candle_high_vol?: boolean;
  low_liquidity_flag?: boolean;
  volumeless_surge_flag?: boolean;
  is_limit_up?: boolean;
  sectors: string[];
  top3_10d_sectors: SectorRankTag[];
  top3_30d_sectors: SectorRankTag[];
  is_sector_top3: boolean;
  primary_sector_breadth_pct?: number | null;
  primary_sector_rs_dir?: 'up' | 'flat' | 'down' | null;
  market_broke_low?: boolean | null;
  anti_drop_leader?: boolean | null;
  is_bull_30d_50pct?: boolean;
  is_bear_drop_20pct?: boolean;
  meta: StockMeta;
  finmind: StockFinMind;
}

export interface SectorSummary {
  id: string;
  name: string;
  tickers: string[];
  total_count: number;
  valid_count: number;
  ma20_valid_count: number;
  unavailable_tickers: string[];
  above_ma20_count: number;
  breadth_pct: number | null;
  value_billion: number | null;
  value_weighted_change_pct: number | null;
  up_count: number;
  flat_count: number;
  down_count: number;
  all_down: boolean;
  equal_weight_rs_dir: 'up' | 'flat' | 'down' | null;
  top_concentration_ticker: string | null;
  top_concentration_pct: number | null;
  top3_10d: string[];
  top3_30d: string[];
}

export interface TwiiSummary {
  close: number | null;
  change_pct: number | null;
  date: string | null;
  broke_20d_low: boolean | null;
  ma20?: number | null;
  ma20_dir_5d?: 'up' | 'flat' | 'down' | null;
  dist_ma20_pct?: number | null;
  traffic_light?: TrafficLightState;
  crash_mode?: boolean;
  exposure_cap_pct?: number;
  single_risk_pct?: number;
  traffic_light_reason?: string;
}

export interface MarketDataPayload {
  schema_version: number;
  status: 'ok' | 'awaiting_first_run' | 'no_market_data';
  last_updated_taipei: string | null;
  trade_date: string | null;
  trading_dates?: string[];
  data_integrity: {
    total_tracked_tickers: number;
    fixed_sector_tickers?: number;
    liquidity_top100_tickers?: number;
    valid_price_tickers: number;
    missing_price_tickers: string[];
    twse_source: string;
    twse_trade_date?: string | null;
    twse_endpoint?: string | null;
    twse_error?: string | null;
    tpex_source: string;
    tpex_trade_date?: string | null;
    tpex_endpoint?: string | null;
    tpex_error?: string | null;
    price_source?: string;
    finmind_trade_date?: string | null;
    finmind_probe_date?: string | null;
    finmind_daily_error?: string | null;
    official_trade_date?: string | null;
    expected_trade_date?: string | null;
    finmind_status: 'ok' | 'no_token' | 'quota_exhausted' | string;
    finmind_requests_made: number;
    fallback_mode?: string;
    trust_history_days?: number;
    insti_history_days?: number;
    etf0050_history_days?: number;
    days_stale?: number | null;
    is_stale?: boolean;
    stale_reason?: string | null;
    last_attempt_taipei?: string | null;
  };
  market: {
    twii: TwiiSummary;
    twoii: {
      close: number | null;
      change_pct: number | null;
      date: string | null;
      broke_20d_low: boolean | null;
      vs_twii_1d_pct?: number | null;
      vs_twii_5d_pct?: number | null;
      vs_twii_10d_pct?: number | null;
    };
    summary: {
      twse_up: number | null;
      twse_flat: number | null;
      twse_down: number | null;
      tpex_up: number | null;
      tpex_flat: number | null;
      tpex_down: number | null;
      foreign_net_billion: number | null;
      trust_net_billion: number | null;
      dealer_net_billion: number | null;
      twse_margin_billion: number | null;
      twse_margin_chg_billion: number | null;
      tpex_margin_billion: number | null;
      tpex_margin_chg_billion: number | null;
      taifex_foreign_net_oi: number | null;
      vix: number | null;
    };
  };
  benchmarks?: {
    etf_0050?: {
      close: number | null;
      change_pct: number | null;
      date: string | null;
      history: [string, number][];
    };
  };
  recent_closes?: Record<string, [string, number][]>;
  mode_c_picks?: Top3TrustPick[];
  mode_d_picks?: Top3TrustPick[];
  mode_b_picks?: Top3TrustPick[];
  active_watch_picks?: Top3TrustPick[];
  mode_counts?: {
    C: number;
    D: number;
    B: number;
    C_primary?: number;
    C_backup?: number;
    D_primary?: number;
    D_backup?: number;
    B_primary?: number;
    B_backup?: number;
    C_obv_excluded?: number;
    D_obv_excluded?: number;
    B_obv_excluded?: number;
  };
  top3_trust_picks?: Top3TrustPick[];
  trust_qualified_count?: number;
  watchlist: string[];
  sectors: SectorSummary[];
  stocks: Record<string, StockRecord>;
}

export interface PdfSectorRank {
  name: string;
  changePct: number | null;
  valueBillion: number | null;
  upCount: number | null;
  flatCount: number | null;
  downCount: number | null;
  includedCount: number | null;
  totalCount: number | null;
  concentrationNote?: string;
}

export interface ParsedClosingPdf {
  type: 'closing_overview';
  fileName: string;
  reportDate: string | null;
  twiiClose: number | null;
  twiiChangePct: number | null;
  twiiTurnoverBillion: number | null;
  twoiiClose: number | null;
  twoiiChangePct: number | null;
  twoiiTurnoverBillion: number | null;
  ordinarySampleTotal: number | null;
  ordinaryLimitUp: number | null;
  ordinaryLimitDown: number | null;
  ordinaryUpPct: number | null;
  ordinaryFlatPct: number | null;
  ordinaryDownPct: number | null;
  twseOrdinarySample: number | null;
  tpexOrdinarySample: number | null;
  foreignNetBillion: number | null;
  trustNetBillion: number | null;
  dealerNetBillion: number | null;
  txClose: number | null;
  txChangePct: number | null;
  foreignBigTaifexNetShort: number | null;
  foreignBigTaifexNetShortDelta: number | null;
  taifexVix: number | null;
  taifexVixChange: number | null;
  putCallVolPct: number | null;
  putCallOiPct: number | null;
  sectorRanks: PdfSectorRank[];
  concentrationAlerts: string[];
  allDownSectors: string[];
  missingNote: string | null;
}

export interface ParsedNightPdf {
  type: 'night_margin';
  fileName: string;
  reportDate: string | null;
  dowFuturesPct: number | null;
  spFuturesPct: number | null;
  nasdaqFuturesPct: number | null;
  txNightPoint: number | null;
  txNightDiffPct: number | null;
  marginTotalBillion: number | null;
  marginDailyChangeBillion: number | null;
  twseMaintRatioPct: number | null;
  tpexMaintRatioPct: number | null;
  combinedMaintRatioPct: number | null;
  conclusionText: string | null;
}

export interface BossQuote {
  id: string;
  trigger: QuoteTriggerKey;
  severity: QuoteSeverity;
  category: '波段逆勢' | '風控紀律' | '飆股戰法' | '自訂語錄';
  title: string;
  quote: string;
  enabled: boolean;
  isCustom?: boolean;
}

export interface FundamentalChecks {
  industryDemandGrowth: boolean;
  newProductClientCapacity: boolean;
  marginExpansion: boolean;
  competitiveMoat: boolean;
  epsUpwardRevision: boolean;
}

export interface ResearchItem {
  code: string;
  name: string;
  updatedAt: string;
  checks: FundamentalChecks;
  notes: string;
  correctionType: CorrectionType | '';
  currentPriceInput: number | null;
  estimatedEps: number | null;
  peLower: number | null;
  peCurrent: number | null;
  peConservative: number | null;
  peNearHigh: number | null;
  // 飆股題材與避雷手動核對
  momentumThemeNote?: string;
  momentumEarningsNote?: string;
  manualDisposition?: boolean;
  manualMandatoryRevenue?: boolean;
  manualVolumelessOverplayed?: boolean;
}

export interface PreMarketScenario {
  id: string;
  date: string;
  code: string;
  prevHigh: string;
  prevLow: string;
  openLevel: string;
  gapLevel: string;
  rangeUpper: string;
  rangeLower: string;
  longPlan: string;
  shortPlan: string;
  noTradePlan: string;
}

export interface ContrarianThesisItem {
  key: 'mass_production' | 'revenue_growth' | 'gross_margin' | 'eps_upgrade' | 'valuation_overheat';
  label: string;
  status: ThesisStatus;
  note: string;
}

export type HoldingPurpose =
  | 'tactical_ma5_ma10'
  | 'swing_ma20'
  | 'trend_ma60_ma47'
  | 'contrarian_fundamental'
  | 'momentum_rocket'
  | 'momentum_stack';

export interface HoldingPosition {
  id: string;
  code: string;
  name: string;
  ledger: 'swing_contrarian' | 'momentum';
  purpose: HoldingPurpose;
  sector: string;
  entryDate: string;
  entryPrice: number;
  shares: number;
  stopPrice: number;
  bufferPerShare: number;
  timeStopDays: number;
  consolidationLow?: number | null;
  thesisItems?: ContrarianThesisItem[];
  note: string;
}

export type ExitReason =
  | '價格達標'
  | '結構破壞'
  | '訊號消失'
  | '假設落空'
  | '情緒離場';

export interface TradeJournalEntry {
  id: string;
  date: string;
  code: string;
  name: string;
  regime: MarketRegimeId;
  strategy: StrategyType;
  positionZone: string;
  originalScript: string;
  entryReason: string;
  invalidationCondition: string;
  strictStopExecuted: boolean;
  exitReason: ExitReason;
  executionScore: number;
  processGoodQuestion: boolean;
  realizedR: number;
  realizedPnlNtd: number | null;
  isFalseBreakout: boolean;
  notes: string;
}

export interface GitHubSyncConfig {
  owner: string;
  repo: string;
  branch: string;
  token: string;
}

export type BlueprintStage = 'planned' | 'bought' | 'half_sold' | 'exited';

export type ChipSource = ScreeningMode | 'manual';

export interface FrozenEnvSnapshot {
  capturedAt: string;
  light: TrafficLightState;
  twiiClose: number | null;
  twiiDistMa20Pct: number | null;
  twoiiRsPct: number | null;
  atr14Pct: number | null;
  upperShadowRatePct: number | null;
  chipSource: ChipSource;
  instiConsecBuyDays: number;
  sector: string;
  msbkTemp: number | null;
}

export interface DisciplineScoreChecks {
  entryRule: boolean;
  sizingRule: boolean;
  hardStopZeroHold: boolean;
  tpTimeRule: boolean;
}

export interface BlueprintCard {
  id: string;
  code: string;
  name: string;
  market: 'TWSE' | 'TPEX';
  stage: BlueprintStage;
  createdAt: string;
  entryDate: string | null;
  entryPrice: number;
  plannedEntryPrice?: number;
  actualEntryPrice?: number | null;
  hardStopPrice: number;
  tranche1Shares: number;
  tranche2Shares: number;
  tranche2Filled: boolean;
  tp1Price: number;
  breakevenPrice: number;
  livePriceOverride?: number | null;
  chipSource?: ChipSource;
  envSnapshot?: FrozenEnvSnapshot;
  note?: string;
}

export interface StoppedReclaimWatch {
  id: string;
  code: string;
  name: string;
  stopOutDate: string;
  stopOutPrice: number;
  reclaimPrice: number;
}

export interface ExperimentTradeRecord {
  id: string;
  code: string;
  name: string;
  entryDate: string;
  exitDate: string;
  entryPrice: number;
  exitPrice: number;
  plannedEntryPrice?: number;
  actualEntryPrice?: number;
  plannedExitPrice?: number;
  actualExitPrice?: number;
  hardStopPrice?: number;
  entrySlippagePct?: number;
  exitSlippagePct?: number;
  totalSlippagePct?: number;
  realizedR?: number;
  capitalAtEntry?: number;
  shares: number;
  pnlNtd: number;
  pnlPct: number;
  outcome: 'win' | 'loss' | 'breakeven';
  exitType: 'tp_ema5' | 'hard_stop' | 'day11_settle' | 'manual';
  daysHeld: number;
  disciplineScore?: number;
  disciplineChecks?: DisciplineScoreChecks;
  envSnapshot?: FrozenEnvSnapshot;
  note?: string;
}

export interface DisciplineState {
  totalCapital: number;
  manualCrashMode: boolean;
  halfPositionExperiment: boolean;
  experimentTarget: number;
  experimentTrades: ExperimentTradeRecord[];
  consecutiveLosses: number;
  pauseUntilDate: string | null;
  blueprintCards: BlueprintCard[];
  reclaimWatchlist: StoppedReclaimWatch[];
  localUnlocked: boolean;
}

export interface UserWarRoomState {
  version: number;
  theme: 'light' | 'dark';
  regime: MarketRegimeId;
  maMode: MaSystemMode;
  accountEquity: number;
  watchlist: string[];
  research: Record<string, ResearchItem>;
  scenarios: PreMarketScenario[];
  holdings: HoldingPosition[];
  journal: TradeJournalEntry[];
  quotes: BossQuote[];
  githubSync: GitHubSyncConfig;
  firebaseConfigJson: string;
  discipline: DisciplineState;
}
