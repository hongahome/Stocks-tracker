import rulesConfigJson from '../../rules_config.json';
import { ScreeningMode, TrafficLightState } from '../types/warroom';

export type TrailMaKey = 'ma10' | 'ema5' | 'ema3';

export interface RegimeRule {
  label: string;
  shortLabel: string;
  exposureCapMinPct: number;
  exposureCapMaxPct: number;
  exposureDisplay: string;
  singleRiskPct: number;
  tp1RMultiple: number;
  trailMaLabel: string;
  trailMaKey: TrailMaKey;
  breakevenTriggerR: number;
  breakevenStopMultiplier: number;
  breakevenTriggerPct: number;
  maxHoldings: number;
  pickLimit: number;
  allowedModes: ScreeningMode[];
  disabledModes: ScreeningMode[];
  screeningSummary: string;
}

export interface ScreeningModeMeta {
  code: ScreeningMode;
  name: string;
  description: string;
}

export interface DisciplineRulesConfig {
  version: number;
  regimes: Record<TrafficLightState, RegimeRule>;
  screeningModes: Record<ScreeningMode, ScreeningModeMeta>;
  discipline: {
    experimentHalfRiskMultiplier: number;
    experimentTargetTrades: number;
    consecBuyMinDays: number;
    consecBuyBackupMinDays: number;
    watchPoolDisplayLimit: number;
    liquidityTopN: number;
    upperShadowNoChasePct: number;
    todayUpperShadowNoChasePct: number;
    breakevenTriggerR: number;
    breakevenStopMultiplier: number;
    enforceDay11Exit: boolean;
    directNextDayEntry: boolean;
    stopBufferOptionsPct: number[];
    defaultStopBufferPct: number;
    trancheRatios: [number, number, number];
    probeRatio: number;
    dayCheck: number;
    daySettle: number;
    reclaimPlusPct: number;
    lossStreakHalfAt: number;
    lossStreakPauseAt: number;
    lossStreakPauseDays: number;
  };
  temperature: {
    extremeColdLt: number;
    coldLt: number;
    neutralLte: number;
    overheatedGt: number;
  };
}

interface RawRegimeRule {
  label: string;
  short_label: string;
  exposure_cap_min_pct: number;
  exposure_cap_max_pct: number;
  exposure_display: string;
  single_risk_pct: number;
  tp1_r_multiple: number;
  trail_ma_label: string;
  trail_ma_key: string;
  breakeven_trigger_r: number;
  breakeven_stop_multiplier: number;
  breakeven_trigger_pct: number;
  max_holdings: number;
  pick_limit: number;
  allowed_modes: string[];
  disabled_modes: string[];
  screening_summary: string;
}

function mapRegime(raw: RawRegimeRule): RegimeRule {
  return {
    label: raw.label,
    shortLabel: raw.short_label,
    exposureCapMinPct: raw.exposure_cap_min_pct,
    exposureCapMaxPct: raw.exposure_cap_max_pct,
    exposureDisplay: raw.exposure_display,
    singleRiskPct: raw.single_risk_pct,
    tp1RMultiple: raw.tp1_r_multiple,
    trailMaLabel: raw.trail_ma_label,
    trailMaKey: raw.trail_ma_key as TrailMaKey,
    breakevenTriggerR: raw.breakeven_trigger_r,
    breakevenStopMultiplier: raw.breakeven_stop_multiplier,
    breakevenTriggerPct: raw.breakeven_trigger_pct,
    maxHoldings: raw.max_holdings,
    pickLimit: raw.pick_limit,
    allowedModes: raw.allowed_modes as ScreeningMode[],
    disabledModes: raw.disabled_modes as ScreeningMode[],
    screeningSummary: raw.screening_summary,
  };
}

export const RULES_CONFIG: DisciplineRulesConfig = {
  version: rulesConfigJson.version,
  regimes: {
    green: mapRegime(rulesConfigJson.regimes.green),
    yellow: mapRegime(rulesConfigJson.regimes.yellow),
    red: mapRegime(rulesConfigJson.regimes.red),
    unknown: mapRegime(rulesConfigJson.regimes.unknown),
  },
  screeningModes: {
    C: rulesConfigJson.screening_modes.C as ScreeningModeMeta,
    D: rulesConfigJson.screening_modes.D as ScreeningModeMeta,
    B: rulesConfigJson.screening_modes.B as ScreeningModeMeta,
  },
  discipline: {
    experimentHalfRiskMultiplier: rulesConfigJson.discipline.experiment_half_risk_multiplier,
    experimentTargetTrades: rulesConfigJson.discipline.experiment_target_trades,
    consecBuyMinDays: rulesConfigJson.discipline.consec_buy_min_days,
    consecBuyBackupMinDays: rulesConfigJson.discipline.consec_buy_backup_min_days,
    watchPoolDisplayLimit: rulesConfigJson.discipline.watch_pool_display_limit,
    liquidityTopN: rulesConfigJson.discipline.liquidity_top_n,
    upperShadowNoChasePct: rulesConfigJson.discipline.upper_shadow_no_chase_pct,
    todayUpperShadowNoChasePct: rulesConfigJson.discipline.today_upper_shadow_no_chase_pct,
    breakevenTriggerR: rulesConfigJson.discipline.breakeven_trigger_r,
    breakevenStopMultiplier: rulesConfigJson.discipline.breakeven_stop_multiplier,
    enforceDay11Exit: rulesConfigJson.discipline.enforce_day11_exit,
    directNextDayEntry: rulesConfigJson.discipline.direct_next_day_entry,
    stopBufferOptionsPct: rulesConfigJson.discipline.stop_buffer_options_pct,
    defaultStopBufferPct: rulesConfigJson.discipline.default_stop_buffer_pct,
    trancheRatios: rulesConfigJson.discipline.tranche_ratios as [number, number, number],
    probeRatio: rulesConfigJson.discipline.probe_ratio,
    dayCheck: rulesConfigJson.discipline.day_check,
    daySettle: rulesConfigJson.discipline.day_settle,
    reclaimPlusPct: rulesConfigJson.discipline.reclaim_plus_pct,
    lossStreakHalfAt: rulesConfigJson.discipline.loss_streak_half_at,
    lossStreakPauseAt: rulesConfigJson.discipline.loss_streak_pause_at,
    lossStreakPauseDays: rulesConfigJson.discipline.loss_streak_pause_days,
  },
  temperature: {
    extremeColdLt: rulesConfigJson.temperature.extreme_cold_lt,
    coldLt: rulesConfigJson.temperature.cold_lt,
    neutralLte: rulesConfigJson.temperature.neutral_lte,
    overheatedGt: rulesConfigJson.temperature.overheated_gt,
  },
};

export function getRegimeRule(light: TrafficLightState): RegimeRule {
  return RULES_CONFIG.regimes[light] ?? RULES_CONFIG.regimes.unknown;
}
