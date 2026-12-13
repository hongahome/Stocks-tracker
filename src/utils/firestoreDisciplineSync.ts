import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  isOfflineError,
  isQuotaExceededError,
} from '../firebase';
import {
  BlueprintCard,
  BossQuote,
  ChipSource,
  DisciplineScoreChecks,
  DisciplineState,
  ExperimentTradeRecord,
  FrozenEnvSnapshot,
  MarketRegimeId,
  MarketTemperatureEntry,
  StoppedReclaimWatch,
  TrafficLightState,
  UserWarRoomState,
} from '../types/warroom';
import { getTodayTaipeiIso } from './disciplineCalc';

export interface CloudWriteResult {
  ok: boolean;
  quotaExceeded?: boolean;
  offline?: boolean;
  errorMessage?: string;
}

export interface LoadedCloudPayload {
  exists: boolean;
  quotaExceeded: boolean;
  offline: boolean;
  profile?: {
    totalCapital: number;
    manualCrashMode: boolean;
    halfPositionExperiment: boolean;
    experimentTarget: number;
    consecutiveLosses: number;
    pauseUntilDate: string | null;
    theme: 'light' | 'dark';
    regime: MarketRegimeId;
    maMode: 'ma60' | 'ma47';
    watchlist: string[];
  };
  blueprintCards: BlueprintCard[];
  experimentTrades: ExperimentTradeRecord[];
  reclaimWatchlist: StoppedReclaimWatch[];
  customQuotes: BossQuote[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function sanitizeId(raw: string, prefix: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
  return cleaned.length > 0 ? cleaned : `${prefix}_${Date.now()}`;
}

function sanitizeTicker(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12);
  return cleaned.length > 0 ? cleaned : 'UNKNOWN';
}

function sanitizeDateOpt(raw: string | null | undefined): string {
  if (!raw) return '';
  const trimmed = raw.trim().slice(0, 10);
  return DATE_RE.test(trimmed) ? trimmed : '';
}

function sanitizeDateReq(raw: string | null | undefined): string {
  const opt = sanitizeDateOpt(raw);
  return opt || getTodayTaipeiIso();
}

function clampNum(val: number, min: number, max: number, fallback = min): number {
  if (!Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function sanitizeWatchlist(list: string[]): string[] {
  return list
    .map((c) => c.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12))
    .filter((c) => c.length > 0)
    .slice(0, 50);
}

const VALID_LIGHTS: readonly TrafficLightState[] = ['green', 'yellow', 'red', 'unknown'];
const VALID_CHIP_SOURCES: readonly ChipSource[] = ['C', 'D', 'B', 'manual'];

function serializeEnvSnapshot(snap: FrozenEnvSnapshot) {
  const hasTwiiClose = snap.twiiClose !== null && Number.isFinite(snap.twiiClose);
  const hasTwiiDistMa20 = snap.twiiDistMa20Pct !== null && Number.isFinite(snap.twiiDistMa20Pct);
  const hasTwoiiRs = snap.twoiiRsPct !== null && Number.isFinite(snap.twoiiRsPct);
  const hasAtr14 = snap.atr14Pct !== null && Number.isFinite(snap.atr14Pct);
  const hasUpperShadow = snap.upperShadowRatePct !== null && Number.isFinite(snap.upperShadowRatePct);
  const hasMsbkTemp = snap.msbkTemp !== null && Number.isFinite(snap.msbkTemp);

  return {
    capturedAt: (snap.capturedAt || getTodayTaipeiIso()).trim().slice(0, 32) || getTodayTaipeiIso(),
    light: VALID_LIGHTS.includes(snap.light) ? snap.light : 'unknown',
    hasTwiiClose,
    twiiClose: hasTwiiClose ? Number(clampNum(snap.twiiClose!, 0, 1000000, 0).toFixed(2)) : 0,
    hasTwiiDistMa20,
    twiiDistMa20Pct: hasTwiiDistMa20
      ? Number(clampNum(snap.twiiDistMa20Pct!, -100, 100, 0).toFixed(2))
      : 0,
    hasTwoiiRs,
    twoiiRsPct: hasTwoiiRs ? Number(clampNum(snap.twoiiRsPct!, -100, 100, 0).toFixed(2)) : 0,
    hasAtr14,
    atr14Pct: hasAtr14 ? Number(clampNum(snap.atr14Pct!, 0, 100, 0).toFixed(2)) : 0,
    hasUpperShadow,
    upperShadowRatePct: hasUpperShadow
      ? Number(clampNum(snap.upperShadowRatePct!, 0, 100, 0).toFixed(2))
      : 0,
    chipSource: VALID_CHIP_SOURCES.includes(snap.chipSource) ? snap.chipSource : 'manual',
    instiConsecBuyDays: clampNum(Math.round(snap.instiConsecBuyDays || 0), 0, 365, 0),
    sector: (snap.sector || '').trim().slice(0, 40),
    hasMsbkTemp,
    msbkTemp: hasMsbkTemp ? Number(clampNum(snap.msbkTemp!, 0, 100, 0).toFixed(2)) : 0,
  };
}

function deserializeEnvSnapshot(raw: unknown): FrozenEnvSnapshot | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.capturedAt !== 'string') return undefined;
  const light = VALID_LIGHTS.includes(r.light as TrafficLightState)
    ? (r.light as TrafficLightState)
    : 'unknown';
  const chipSource = VALID_CHIP_SOURCES.includes(r.chipSource as ChipSource)
    ? (r.chipSource as ChipSource)
    : 'manual';
  return {
    capturedAt: r.capturedAt,
    light,
    twiiClose: r.hasTwiiClose === true ? Number(r.twiiClose) : null,
    twiiDistMa20Pct: r.hasTwiiDistMa20 === true ? Number(r.twiiDistMa20Pct) : null,
    twoiiRsPct: r.hasTwoiiRs === true ? Number(r.twoiiRsPct) : null,
    atr14Pct: r.hasAtr14 === true ? Number(r.atr14Pct) : null,
    upperShadowRatePct: r.hasUpperShadow === true ? Number(r.upperShadowRatePct) : null,
    chipSource,
    instiConsecBuyDays: Number(r.instiConsecBuyDays || 0),
    sector: typeof r.sector === 'string' ? r.sector : '',
    msbkTemp: r.hasMsbkTemp === true ? Number(r.msbkTemp) : null,
  };
}

function serializeDisciplineChecks(checks: DisciplineScoreChecks) {
  return {
    entryRule: Boolean(checks.entryRule),
    sizingRule: Boolean(checks.sizingRule),
    hardStopZeroHold: Boolean(checks.hardStopZeroHold),
    tpTimeRule: Boolean(checks.tpTimeRule),
  };
}

function deserializeDisciplineChecks(raw: unknown): DisciplineScoreChecks | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (typeof r.entryRule !== 'boolean') return undefined;
  return {
    entryRule: Boolean(r.entryRule),
    sizingRule: Boolean(r.sizingRule),
    hardStopZeroHold: Boolean(r.hardStopZeroHold),
    tpTimeRule: Boolean(r.tpTimeRule),
  };
}

function formatFirestoreErrorZh(err: unknown, op: OperationType): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code).toLowerCase()
      : '';
  const msg = err instanceof Error ? err.message : String(err);
  const msgLower = msg.toLowerCase();

  if (code.includes('permission-denied') || msgLower.includes('insufficient permissions')) {
    if (!auth.currentUser) {
      return '尚未登入或登入階段已過期，請重新點擊 Google 登入後再儲存。';
    }
    if (auth.currentUser.emailVerified === false) {
      return '目前帳號 Email 尚未通過驗證，Firestore 安全規則拒絕寫入。';
    }
    return `Firestore 權限拒絕（${op} / permission-denied）：請確認此紀錄為本人建立或管理員帳號，且各欄位符合格式限制。`;
  }
  if (code.includes('invalid-argument') || msgLower.includes('invalid-argument')) {
    return '資料格式不符 Firestore 規定，請檢查數值範圍與字數後重試。';
  }
  if (code.includes('failed-precondition') || msgLower.includes('failed-precondition')) {
    return 'Firestore 操作前置條件未就緒（failed-precondition），請稍後再試。';
  }
  if (code.includes('unauthenticated')) {
    return '登入憑證無效或已過期，請重新登入 Google 後再試。';
  }
  const detail = code || msg.slice(0, 100);
  return `Firestore 操作失敗（${detail}），請稍後再試。`;
}

function mapCloudError(
  err: unknown,
  op: OperationType,
  path: string,
): CloudWriteResult {
  if (isQuotaExceededError(err)) {
    return {
      ok: false,
      quotaExceeded: true,
      errorMessage: 'Firestore 每日免費額度已達上限，已自動改用本機儲存。',
    };
  }
  if (isOfflineError(err)) {
    return {
      ok: false,
      offline: true,
      errorMessage: '目前網路離線或無法連線至 Firestore，暫存於本機瀏覽器。',
    };
  }
  const friendlyMessage = formatFirestoreErrorZh(err, op);
  // Log structured diagnostic info per firebase-integration-rpc contract without crashing user flow
  try {
    handleFirestoreError(err, op, path);
  } catch {
    return {
      ok: false,
      errorMessage: friendlyMessage,
    };
  }
}

export async function ensureUserProfileDoc(
  uid: string,
  state: UserWarRoomState,
): Promise<CloudWriteResult> {
  const path = `users/${uid}`;
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return { ok: true };
    }
    const d = state.discipline;
    await setDoc(ref, {
      ownerUid: uid,
      totalCapital: clampNum(d.totalCapital || state.accountEquity || 0, 0, 100000000000, 0),
      manualCrashMode: Boolean(d.manualCrashMode),
      halfPositionExperiment: Boolean(d.halfPositionExperiment),
      experimentTarget: clampNum(Math.round(d.experimentTarget || 20), 1, 200, 20),
      consecutiveLosses: clampNum(Math.round(d.consecutiveLosses || 0), 0, 100, 0),
      pauseUntilDate: sanitizeDateOpt(d.pauseUntilDate),
      theme: state.theme === 'dark' ? 'dark' : 'light',
      regime: (['panic', 'stabilize', 'repair', 'trend'] as const).includes(state.regime)
        ? state.regime
        : 'stabilize',
      maMode: state.maMode === 'ma47' ? 'ma47' : 'ma60',
      watchlist: sanitizeWatchlist(state.watchlist || []),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    return mapCloudError(err, OperationType.CREATE, path);
  }
}

export async function loadAllUserCloudData(uid: string): Promise<LoadedCloudPayload> {
  const profilePath = `users/${uid}`;
  try {
    const profileSnap = await getDoc(doc(db, 'users', uid));
    if (!profileSnap.exists()) {
      return {
        exists: false,
        quotaExceeded: false,
        offline: false,
        blueprintCards: [],
        experimentTrades: [],
        reclaimWatchlist: [],
        customQuotes: [],
      };
    }

    const rawProfile = profileSnap.data();

    const [bpSnap, expSnap, recSnap, quoteSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'users', uid, 'blueprints'),
          where('ownerUid', '==', uid),
          limit(50),
        ),
      ),
      getDocs(
        query(
          collection(db, 'users', uid, 'experimentTrades'),
          where('ownerUid', '==', uid),
          limit(50),
        ),
      ),
      getDocs(
        query(
          collection(db, 'users', uid, 'reclaimWatch'),
          where('ownerUid', '==', uid),
          limit(50),
        ),
      ),
      getDocs(
        query(
          collection(db, 'users', uid, 'customQuotes'),
          where('ownerUid', '==', uid),
          limit(50),
        ),
      ),
    ]);

    const blueprintCards: BlueprintCard[] = bpSnap.docs
      .map((d) => {
        const data = d.data();
        const createdIso =
          typeof data.createdAt?.toDate === 'function'
            ? data.createdAt.toDate().toISOString()
            : new Date().toISOString();
        return {
          id: d.id,
          code: String(data.code || ''),
          name: String(data.name || ''),
          market: data.market === 'TPEX' ? 'TPEX' : 'TWSE',
          stage: (['planned', 'bought', 'half_sold', 'exited'] as const).includes(data.stage)
            ? data.stage
            : 'planned',
          createdAt: createdIso,
          entryDate: data.entryDate ? String(data.entryDate) : null,
          entryPrice: Number(data.entryPrice || 0),
          plannedEntryPrice:
            typeof data.plannedEntryPrice === 'number' && data.plannedEntryPrice > 0
              ? data.plannedEntryPrice
              : Number(data.entryPrice || 0),
          actualEntryPrice:
            typeof data.actualEntryPrice === 'number' && data.actualEntryPrice > 0
              ? data.actualEntryPrice
              : null,
          hardStopPrice: Number(data.hardStopPrice || 0),
          tranche1Shares: Number(data.tranche1Shares || 0),
          tranche2Shares: Number(data.tranche2Shares || 0),
          tranche2Filled: Boolean(data.tranche2Filled),
          tp1Price: Number(data.tp1Price || 0),
          breakevenPrice: Number(data.breakevenPrice || 0),
          livePriceOverride:
            typeof data.livePriceOverride === 'number' && data.livePriceOverride > 0
              ? data.livePriceOverride
              : null,
          chipSource: VALID_CHIP_SOURCES.includes(data.chipSource) ? data.chipSource : undefined,
          envSnapshot: deserializeEnvSnapshot(data.envSnapshot),
          note: typeof data.note === 'string' && data.note.length > 0 ? data.note : undefined,
        } satisfies BlueprintCard;
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    const experimentTrades: ExperimentTradeRecord[] = expSnap.docs
      .map((d) => {
        const data = d.data();
        const disciplineChecks = deserializeDisciplineChecks(data.disciplineChecks);
        return {
          id: d.id,
          code: String(data.code || ''),
          name: String(data.name || ''),
          entryDate: String(data.entryDate || ''),
          exitDate: String(data.exitDate || ''),
          entryPrice: Number(data.entryPrice || 0),
          exitPrice: Number(data.exitPrice || 0),
          plannedEntryPrice:
            typeof data.plannedEntryPrice === 'number' ? data.plannedEntryPrice : undefined,
          actualEntryPrice:
            typeof data.actualEntryPrice === 'number' ? data.actualEntryPrice : undefined,
          plannedExitPrice:
            typeof data.plannedExitPrice === 'number' ? data.plannedExitPrice : undefined,
          actualExitPrice:
            typeof data.actualExitPrice === 'number' ? data.actualExitPrice : undefined,
          hardStopPrice: typeof data.hardStopPrice === 'number' ? data.hardStopPrice : undefined,
          entrySlippagePct:
            typeof data.entrySlippagePct === 'number' ? data.entrySlippagePct : undefined,
          exitSlippagePct:
            typeof data.exitSlippagePct === 'number' ? data.exitSlippagePct : undefined,
          totalSlippagePct:
            typeof data.totalSlippagePct === 'number' ? data.totalSlippagePct : undefined,
          realizedR: typeof data.realizedR === 'number' ? data.realizedR : undefined,
          capitalAtEntry: typeof data.capitalAtEntry === 'number' ? data.capitalAtEntry : undefined,
          shares: Number(data.shares || 1),
          pnlNtd: Number(data.pnlNtd || 0),
          pnlPct: Number(data.pnlPct || 0),
          outcome: (['win', 'loss', 'breakeven'] as const).includes(data.outcome)
            ? data.outcome
            : 'breakeven',
          exitType: (['tp_ema5', 'hard_stop', 'day11_settle', 'manual'] as const).includes(
            data.exitType,
          )
            ? data.exitType
            : 'manual',
          daysHeld: Number(data.daysHeld || 1),
          disciplineScore:
            typeof data.disciplineScore === 'number' ? data.disciplineScore : undefined,
          disciplineChecks,
          envSnapshot: deserializeEnvSnapshot(data.envSnapshot),
          note: typeof data.note === 'string' && data.note.length > 0 ? data.note : undefined,
        } satisfies ExperimentTradeRecord;
      })
      .sort((a, b) => b.exitDate.localeCompare(a.exitDate));

    const reclaimWatchlist: StoppedReclaimWatch[] = recSnap.docs
      .map((d) => {
        const data = d.data();
        return {
          id: d.id,
          code: String(data.code || ''),
          name: String(data.name || ''),
          stopOutDate: String(data.stopOutDate || ''),
          stopOutPrice: Number(data.stopOutPrice || 0),
          reclaimPrice: Number(data.reclaimPrice || 0),
        } satisfies StoppedReclaimWatch;
      })
      .sort((a, b) => b.stopOutDate.localeCompare(a.stopOutDate));

    const customQuotes: BossQuote[] = quoteSnap.docs.map((d) => {
      const data = d.data();
      return {
        id: d.id,
        trigger: 'always_checklist',
        category: '自訂語錄',
        title: String(data.title || ''),
        quote: String(data.quote || ''),
        severity: (['red', 'yellow', 'green'] as const).includes(data.severity)
          ? data.severity
          : 'yellow',
        enabled: Boolean(data.enabled),
        isCustom: true,
      } satisfies BossQuote;
    });

    return {
      exists: true,
      quotaExceeded: false,
      offline: false,
      profile: {
        totalCapital: Number(rawProfile.totalCapital || 0),
        manualCrashMode: Boolean(rawProfile.manualCrashMode),
        halfPositionExperiment: Boolean(rawProfile.halfPositionExperiment),
        experimentTarget: Number(rawProfile.experimentTarget || 20),
        consecutiveLosses: Number(rawProfile.consecutiveLosses || 0),
        pauseUntilDate: rawProfile.pauseUntilDate ? String(rawProfile.pauseUntilDate) : null,
        theme: rawProfile.theme === 'dark' ? 'dark' : 'light',
        regime: (['panic', 'stabilize', 'repair', 'trend'] as const).includes(rawProfile.regime)
          ? rawProfile.regime
          : 'stabilize',
        maMode: rawProfile.maMode === 'ma47' ? 'ma47' : 'ma60',
        watchlist: Array.isArray(rawProfile.watchlist)
          ? rawProfile.watchlist.map((v: unknown) => String(v))
          : [],
      },
      blueprintCards,
      experimentTrades,
      reclaimWatchlist,
      customQuotes,
    };
  } catch (err) {
    if (isQuotaExceededError(err)) {
      return {
        exists: false,
        quotaExceeded: true,
        offline: false,
        blueprintCards: [],
        experimentTrades: [],
        reclaimWatchlist: [],
        customQuotes: [],
      };
    }
    if (isOfflineError(err)) {
      return {
        exists: false,
        quotaExceeded: false,
        offline: true,
        blueprintCards: [],
        experimentTrades: [],
        reclaimWatchlist: [],
        customQuotes: [],
      };
    }
    handleFirestoreError(err, OperationType.GET, profilePath);
  }
}

export async function updateCloudRiskSettings(
  uid: string,
  discipline: Pick<
    DisciplineState,
    | 'totalCapital'
    | 'manualCrashMode'
    | 'halfPositionExperiment'
    | 'experimentTarget'
    | 'consecutiveLosses'
    | 'pauseUntilDate'
  >,
): Promise<CloudWriteResult> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      totalCapital: clampNum(discipline.totalCapital, 0, 100000000000, 0),
      manualCrashMode: Boolean(discipline.manualCrashMode),
      halfPositionExperiment: Boolean(discipline.halfPositionExperiment),
      experimentTarget: clampNum(Math.round(discipline.experimentTarget || 20), 1, 200, 20),
      consecutiveLosses: clampNum(Math.round(discipline.consecutiveLosses || 0), 0, 100, 0),
      pauseUntilDate: sanitizeDateOpt(discipline.pauseUntilDate),
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    return mapCloudError(err, OperationType.UPDATE, path);
  }
}

export async function updateCloudPreferences(
  uid: string,
  prefs: Pick<UserWarRoomState, 'theme' | 'regime' | 'maMode' | 'watchlist'>,
): Promise<CloudWriteResult> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      theme: prefs.theme === 'dark' ? 'dark' : 'light',
      regime: (['panic', 'stabilize', 'repair', 'trend'] as const).includes(prefs.regime)
        ? prefs.regime
        : 'stabilize',
      maMode: prefs.maMode === 'ma47' ? 'ma47' : 'ma60',
      watchlist: sanitizeWatchlist(prefs.watchlist || []),
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    return mapCloudError(err, OperationType.UPDATE, path);
  }
}

export async function createCloudBlueprintCard(
  uid: string,
  card: BlueprintCard,
): Promise<CloudWriteResult> {
  const safeId = sanitizeId(card.id, 'bp');
  const path = `users/${uid}/blueprints/${safeId}`;
  try {
    const entryPrice = clampNum(card.entryPrice, 0.01, 1000000, 1);
    const hardStopPrice = clampNum(card.hardStopPrice, 0.01, 1000000, Number((entryPrice * 0.94).toFixed(2)));
    const tp1Price = clampNum(card.tp1Price, 0.01, 1000000, Number((entryPrice * 1.075).toFixed(2)));
    const breakevenPrice = clampNum(
      card.breakevenPrice,
      0.01,
      1000000,
      Number((entryPrice * 1.05).toFixed(2)),
    );
    const stage = (['planned', 'bought', 'half_sold', 'exited'] as const).includes(card.stage)
      ? card.stage
      : 'planned';
    const entryDate =
      stage === 'planned' ? sanitizeDateOpt(card.entryDate) : sanitizeDateReq(card.entryDate);

    const plannedEntryPrice = clampNum(
      card.plannedEntryPrice && card.plannedEntryPrice > 0 ? card.plannedEntryPrice : entryPrice,
      0.01,
      1000000,
      entryPrice,
    );
    const actualEntryPrice =
      card.actualEntryPrice && card.actualEntryPrice > 0
        ? clampNum(card.actualEntryPrice, 0, 1000000, 0)
        : 0;
    const chipSource: ChipSource =
      card.chipSource && VALID_CHIP_SOURCES.includes(card.chipSource) ? card.chipSource : 'manual';

    const payload: Record<string, unknown> = {
      ownerUid: uid,
      code: sanitizeTicker(card.code),
      name: (card.name || card.code).trim().slice(0, 40) || 'UNKNOWN',
      market: card.market === 'TPEX' ? 'TPEX' : 'TWSE',
      stage,
      entryDate,
      entryPrice,
      plannedEntryPrice,
      actualEntryPrice,
      hardStopPrice,
      tranche1Shares: clampNum(Math.round(card.tranche1Shares || 0), 0, 100000000, 0),
      tranche2Shares: clampNum(Math.round(card.tranche2Shares || 0), 0, 100000000, 0),
      tranche2Filled: Boolean(card.tranche2Filled),
      tp1Price,
      breakevenPrice,
      livePriceOverride:
        card.livePriceOverride && card.livePriceOverride > 0
          ? clampNum(card.livePriceOverride, 0, 1000000, 0)
          : 0,
      chipSource,
      note: (card.note || '').slice(0, 300),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (card.envSnapshot) {
      payload.envSnapshot = serializeEnvSnapshot(card.envSnapshot);
    }

    await setDoc(doc(db, 'users', uid, 'blueprints', safeId), payload);
    return { ok: true };
  } catch (err) {
    return mapCloudError(err, OperationType.CREATE, path);
  }
}

export async function updateCloudBlueprintStage(
  uid: string,
  card: BlueprintCard,
): Promise<CloudWriteResult> {
  const safeId = sanitizeId(card.id, 'bp');
  const path = `users/${uid}/blueprints/${safeId}`;
  try {
    const stage = (['planned', 'bought', 'half_sold', 'exited'] as const).includes(card.stage)
      ? card.stage
      : 'bought';
    const entryDate =
      stage === 'planned' ? sanitizeDateOpt(card.entryDate) : sanitizeDateReq(card.entryDate);
    const entryPrice = clampNum(card.entryPrice, 0.01, 1000000, 1);
    const patch: Record<string, unknown> = {
      stage,
      entryDate,
      entryPrice,
      actualEntryPrice:
        card.actualEntryPrice && card.actualEntryPrice > 0
          ? clampNum(card.actualEntryPrice, 0, 1000000, 0)
          : stage === 'planned'
            ? 0
            : entryPrice,
      tp1Price: clampNum(card.tp1Price, 0.01, 1000000, Number((entryPrice * 1.075).toFixed(2))),
      breakevenPrice: clampNum(
        card.breakevenPrice,
        0.01,
        1000000,
        Number((entryPrice * 1.06).toFixed(2)),
      ),
      tranche2Filled: Boolean(card.tranche2Filled),
      updatedAt: serverTimestamp(),
    };
    if (card.envSnapshot) {
      patch.envSnapshot = serializeEnvSnapshot(card.envSnapshot);
    }
    await updateDoc(doc(db, 'users', uid, 'blueprints', safeId), patch);
    return { ok: true };
  } catch (err) {
    return mapCloudError(err, OperationType.UPDATE, path);
  }
}

export async function updateCloudBlueprintLevels(
  uid: string,
  card: BlueprintCard,
): Promise<CloudWriteResult> {
  const safeId = sanitizeId(card.id, 'bp');
  const path = `users/${uid}/blueprints/${safeId}`;
  try {
    const entryPrice = clampNum(card.entryPrice, 0.01, 1000000, 1);
    const hardStopPrice = clampNum(card.hardStopPrice, 0.01, 1000000, Number((entryPrice * 0.94).toFixed(2)));
    const tp1Price = clampNum(card.tp1Price, 0.01, 1000000, Number((entryPrice * 1.075).toFixed(2)));
    const breakevenPrice = clampNum(
      card.breakevenPrice,
      0.01,
      1000000,
      Number((entryPrice * 1.05).toFixed(2)),
    );
    await updateDoc(doc(db, 'users', uid, 'blueprints', safeId), {
      entryPrice,
      hardStopPrice,
      tp1Price,
      breakevenPrice,
      tranche1Shares: clampNum(Math.round(card.tranche1Shares || 0), 0, 100000000, 0),
      tranche2Shares: clampNum(Math.round(card.tranche2Shares || 0), 0, 100000000, 0),
      livePriceOverride:
        card.livePriceOverride && card.livePriceOverride > 0
          ? clampNum(card.livePriceOverride, 0, 1000000, 0)
          : 0,
      note: (card.note || '').slice(0, 300),
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    return mapCloudError(err, OperationType.UPDATE, path);
  }
}

export async function deleteCloudBlueprintCard(
  uid: string,
  cardId: string,
): Promise<CloudWriteResult> {
  const safeId = sanitizeId(cardId, 'bp');
  const path = `users/${uid}/blueprints/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'blueprints', safeId));
    return { ok: true };
  } catch (err) {
    return mapCloudError(err, OperationType.DELETE, path);
  }
}

export async function createCloudExperimentTrade(
  uid: string,
  record: ExperimentTradeRecord,
): Promise<CloudWriteResult> {
  const safeId = sanitizeId(record.id, 'exp');
  const path = `users/${uid}/experimentTrades/${safeId}`;
  try {
    const entryPrice = clampNum(record.entryPrice, 0.01, 1000000, 1);
    const exitPrice = clampNum(record.exitPrice, 0.01, 1000000, 1);
    const payload: Record<string, unknown> = {
      ownerUid: uid,
      code: sanitizeTicker(record.code),
      name: (record.name || record.code).trim().slice(0, 40) || 'UNKNOWN',
      entryDate: sanitizeDateReq(record.entryDate),
      exitDate: sanitizeDateReq(record.exitDate),
      entryPrice,
      exitPrice,
      shares: clampNum(Math.round(record.shares || 1), 1, 100000000, 1),
      pnlNtd: clampNum(Math.round(record.pnlNtd || 0), -1000000000, 1000000000, 0),
      pnlPct: clampNum(record.pnlPct || 0, -100, 10000, 0),
      outcome: (['win', 'loss', 'breakeven'] as const).includes(record.outcome)
        ? record.outcome
        : 'breakeven',
      exitType: (['tp_ema5', 'hard_stop', 'day11_settle', 'manual'] as const).includes(
        record.exitType,
      )
        ? record.exitType
        : 'manual',
      daysHeld: clampNum(Math.round(record.daysHeld || 1), 1, 3650, 1),
      createdAt: serverTimestamp(),
    };

    if (record.plannedEntryPrice && record.plannedEntryPrice > 0) {
      payload.plannedEntryPrice = clampNum(record.plannedEntryPrice, 0.01, 1000000, entryPrice);
    }
    if (record.actualEntryPrice && record.actualEntryPrice > 0) {
      payload.actualEntryPrice = clampNum(record.actualEntryPrice, 0.01, 1000000, entryPrice);
    }
    if (record.plannedExitPrice && record.plannedExitPrice > 0) {
      payload.plannedExitPrice = clampNum(record.plannedExitPrice, 0.01, 1000000, exitPrice);
    }
    if (record.actualExitPrice && record.actualExitPrice > 0) {
      payload.actualExitPrice = clampNum(record.actualExitPrice, 0.01, 1000000, exitPrice);
    }
    if (record.hardStopPrice && record.hardStopPrice > 0) {
      payload.hardStopPrice = clampNum(record.hardStopPrice, 0.01, 1000000, entryPrice * 0.94);
    }
    if (typeof record.entrySlippagePct === 'number' && Number.isFinite(record.entrySlippagePct)) {
      payload.entrySlippagePct = Number(clampNum(record.entrySlippagePct, -100, 100, 0).toFixed(3));
    }
    if (typeof record.exitSlippagePct === 'number' && Number.isFinite(record.exitSlippagePct)) {
      payload.exitSlippagePct = Number(clampNum(record.exitSlippagePct, -100, 100, 0).toFixed(3));
    }
    if (typeof record.totalSlippagePct === 'number' && Number.isFinite(record.totalSlippagePct)) {
      payload.totalSlippagePct = Number(clampNum(record.totalSlippagePct, -100, 100, 0).toFixed(3));
    }
    if (typeof record.realizedR === 'number' && Number.isFinite(record.realizedR)) {
      payload.realizedR = Number(clampNum(record.realizedR, -50, 100, 0).toFixed(3));
    }
    if (typeof record.capitalAtEntry === 'number' && Number.isFinite(record.capitalAtEntry)) {
      payload.capitalAtEntry = clampNum(Math.round(record.capitalAtEntry), 0, 100000000000, 0);
    }
    if (record.disciplineChecks) {
      const checks = serializeDisciplineChecks(record.disciplineChecks);
      payload.disciplineChecks = checks;
      const computedScore =
        (checks.entryRule ? 1 : 0) +
        (checks.sizingRule ? 1 : 0) +
        (checks.hardStopZeroHold ? 1 : 0) +
        (checks.tpTimeRule ? 1 : 0);
      payload.disciplineScore = computedScore;
    } else if (typeof record.disciplineScore === 'number' && Number.isFinite(record.disciplineScore)) {
      payload.disciplineScore = clampNum(Math.round(record.disciplineScore), 0, 4, 0);
    }
    if (record.envSnapshot) {
      payload.envSnapshot = serializeEnvSnapshot(record.envSnapshot);
    }
    if (typeof record.note === 'string' && record.note.trim().length > 0) {
      payload.note = record.note.trim().slice(0, 300);
    }

    await setDoc(doc(db, 'users', uid, 'experimentTrades', safeId), payload);
    return { ok: true };
  } catch (err) {
    return mapCloudError(err, OperationType.CREATE, path);
  }
}

export async function deleteCloudExperimentTrade(
  uid: string,
  tradeId: string,
): Promise<CloudWriteResult> {
  const safeId = sanitizeId(tradeId, 'exp');
  const path = `users/${uid}/experimentTrades/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'experimentTrades', safeId));
    return { ok: true };
  } catch (err) {
    return mapCloudError(err, OperationType.DELETE, path);
  }
}

export async function createCloudReclaimWatch(
  uid: string,
  item: StoppedReclaimWatch,
): Promise<CloudWriteResult> {
  const safeId = sanitizeId(item.id, 'rec');
  const path = `users/${uid}/reclaimWatch/${safeId}`;
  try {
    const stopOutPrice = clampNum(item.stopOutPrice, 0.01, 1000000, 1);
    const reclaimPrice = clampNum(
      item.reclaimPrice,
      0.01,
      1000000,
      Number((stopOutPrice * 1.01).toFixed(2)),
    );
    await setDoc(doc(db, 'users', uid, 'reclaimWatch', safeId), {
      ownerUid: uid,
      code: sanitizeTicker(item.code),
      name: (item.name || item.code).trim().slice(0, 40) || 'UNKNOWN',
      stopOutDate: sanitizeDateReq(item.stopOutDate),
      stopOutPrice,
      reclaimPrice,
      createdAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    return mapCloudError(err, OperationType.CREATE, path);
  }
}

export async function deleteCloudReclaimWatch(
  uid: string,
  watchId: string,
): Promise<CloudWriteResult> {
  const safeId = sanitizeId(watchId, 'rec');
  const path = `users/${uid}/reclaimWatch/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'reclaimWatch', safeId));
    return { ok: true };
  } catch (err) {
    return mapCloudError(err, OperationType.DELETE, path);
  }
}

export async function createCloudCustomQuote(
  uid: string,
  quote: BossQuote,
): Promise<CloudWriteResult> {
  const safeId = sanitizeId(quote.id, 'quote');
  const path = `users/${uid}/customQuotes/${safeId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'customQuotes', safeId), {
      ownerUid: uid,
      title: quote.title.trim().slice(0, 80) || '自訂紀律語錄',
      quote: quote.quote.trim().slice(0, 400) || '嚴守紀律',
      severity: (['red', 'yellow', 'green'] as const).includes(quote.severity)
        ? quote.severity
        : 'yellow',
      enabled: Boolean(quote.enabled),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { ok: true };
  } catch (err) {
    return mapCloudError(err, OperationType.CREATE, path);
  }
}

export async function seedInitialCloudData(
  uid: string,
  state: UserWarRoomState,
): Promise<CloudWriteResult> {
  // Master Gate: parent /users/{uid} MUST exist before any subcollection write
  const rootRes = await ensureUserProfileDoc(uid, state);
  if (!rootRes.ok) return rootRes;

  const activeCards = state.discipline.blueprintCards
    .filter((c) => c.stage !== 'exited')
    .slice(0, 3);
  for (const card of activeCards) {
    const res = await createCloudBlueprintCard(uid, card);
    if (!res.ok) return res;
  }

  for (const trade of state.discipline.experimentTrades.slice(0, 20)) {
    const res = await createCloudExperimentTrade(uid, trade);
    if (!res.ok) return res;
  }

  for (const watch of state.discipline.reclaimWatchlist.slice(0, 8)) {
    const res = await createCloudReclaimWatch(uid, watch);
    if (!res.ok) return res;
  }

  const customQuotes = state.quotes.filter((q) => q.isCustom).slice(0, 10);
  for (const q of customQuotes) {
    const res = await createCloudCustomQuote(uid, q);
    if (!res.ok) return res;
  }

  return { ok: true };
}

function sanitizeSectorList(list: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of list) {
    const cleaned = raw.trim().slice(0, 40);
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    out.push(cleaned);
    if (out.length >= 3) break;
  }
  return out;
}

export interface LoadedTemperaturesResult {
  entries: MarketTemperatureEntry[];
  quotaExceeded: boolean;
  offline: boolean;
  errorMessage?: string;
}

export async function loadMarketTemperatures(): Promise<LoadedTemperaturesResult> {
  const path = 'marketTemperatures';
  try {
    const snap = await getDocs(
      query(collection(db, 'marketTemperatures'), where('isPublic', '==', true), limit(60)),
    );
    const entries: MarketTemperatureEntry[] = snap.docs
      .map((d) => {
        const data = d.data();
        const date = typeof data.date === 'string' && DATE_RE.test(data.date) ? data.date : d.id;
        return {
          id: date,
          date,
          twTemp: clampNum(Number(data.twTemp), 0, 100, 0),
          usTemp: data.hasUsTemp === true ? clampNum(Number(data.usTemp), 0, 100, 0) : null,
          drawdown60dPct:
            data.hasDrawdown60d === true
              ? clampNum(Number(data.drawdown60dPct), -100, 100, 0)
              : null,
          leadingSectors: Array.isArray(data.leadingSectors)
            ? sanitizeSectorList(data.leadingSectors.map((x: unknown) => String(x)))
            : [],
          laggingSectors: Array.isArray(data.laggingSectors)
            ? sanitizeSectorList(data.laggingSectors.map((x: unknown) => String(x)))
            : [],
          note: typeof data.note === 'string' ? data.note.slice(0, 300) : '',
          authorUid: typeof data.authorUid === 'string' ? data.authorUid : undefined,
        } satisfies MarketTemperatureEntry;
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    return { entries, quotaExceeded: false, offline: false };
  } catch (err) {
    if (isQuotaExceededError(err)) {
      return { entries: [], quotaExceeded: true, offline: false };
    }
    if (isOfflineError(err)) {
      return { entries: [], quotaExceeded: false, offline: true };
    }
    const friendly = formatFirestoreErrorZh(err, OperationType.LIST);
    try {
      handleFirestoreError(err, OperationType.LIST, path);
    } catch {
      return {
        entries: [],
        quotaExceeded: false,
        offline: false,
        errorMessage: friendly,
      };
    }
  }
}

export async function saveMarketTemperatureEntry(
  uid: string,
  entry: MarketTemperatureEntry,
): Promise<CloudWriteResult> {
  const safeDate = sanitizeDateReq(entry.date);
  const path = `marketTemperatures/${safeDate}`;
  const ref = doc(db, 'marketTemperatures', safeDate);
  const hasUsTemp = entry.usTemp !== null && Number.isFinite(entry.usTemp);
  const hasDrawdown60d = entry.drawdown60dPct !== null && Number.isFinite(entry.drawdown60dPct);

  const mutableFields = {
    twTemp: Number(clampNum(entry.twTemp, 0, 100, 0).toFixed(2)),
    hasUsTemp,
    usTemp: hasUsTemp ? Number(clampNum(entry.usTemp!, 0, 100, 0).toFixed(2)) : 0,
    hasDrawdown60d,
    drawdown60dPct: hasDrawdown60d
      ? Number(clampNum(entry.drawdown60dPct!, -100, 100, 0).toFixed(2))
      : 0,
    leadingSectors: sanitizeSectorList(entry.leadingSectors || []),
    laggingSectors: sanitizeSectorList(entry.laggingSectors || []),
    note: (entry.note || '').trim().slice(0, 300),
    updatedAt: serverTimestamp(),
  };

  let existsInCloud = false;
  try {
    const existingSnap = await getDoc(ref);
    existsInCloud = existingSnap.exists();
  } catch (err) {
    return mapCloudError(err, OperationType.GET, path);
  }

  try {
    if (existsInCloud) {
      await updateDoc(ref, mutableFields);
    } else {
      await setDoc(ref, {
        isPublic: true,
        date: safeDate,
        ...mutableFields,
        authorUid: uid,
        createdAt: serverTimestamp(),
      });
    }
    return { ok: true };
  } catch (err) {
    return mapCloudError(err, existsInCloud ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function deleteMarketTemperatureEntry(entryDate: string): Promise<CloudWriteResult> {
  const safeDate = sanitizeDateReq(entryDate);
  const path = `marketTemperatures/${safeDate}`;
  try {
    await deleteDoc(doc(db, 'marketTemperatures', safeDate));
    return { ok: true };
  } catch (err) {
    return mapCloudError(err, OperationType.DELETE, path);
  }
}
