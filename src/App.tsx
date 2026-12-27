import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  Cloud,
  Download,
  Flame,
  LogOut,
  Radar,
  Settings,
  ShieldCheck,
} from 'lucide-react';
import { User, onAuthStateChanged } from 'firebase/auth';
import { BuyConfirmModal } from './components/BuyConfirmModal';
import { MarketAndSectorsTab } from './components/MarketAndSectorsTab';
import { MomentumRadarTab } from './components/MomentumRadarTab';
import { SettingsBackupModal } from './components/SettingsBackupModal';
import { TradingTrackTab } from './components/TradingTrackTab';
import { WatchlistAndResearchTab } from './components/WatchlistAndResearchTab';
import { DynamicBossQuotesFooter } from './components/discipline/DynamicBossQuotesFooter';
import { ExperimentLedgerSection } from './components/discipline/ExperimentLedgerSection';
import {
  FullExitPayload,
  HoldingsBlueprintSection,
} from './components/discipline/HoldingsBlueprintSection';
import {
  MarketTemperaturePanel,
  TemperatureFeedback,
} from './components/discipline/MarketTemperaturePanel';
import { MarketTrafficLightBar } from './components/discipline/MarketTrafficLightBar';
import { Top3TrustWatchPool } from './components/discipline/Top3TrustWatchPool';
import { BUILTIN_BOSS_QUOTES } from './constants/warroomRules';
import {
  FIRESTORE_DATABASE_ID,
  FIRESTORE_PROJECT_ID,
  auth,
  signInWithGoogle,
  signOutGoogle,
} from './firebase';
import {
  BlueprintCard,
  BossQuote,
  ChipSource,
  DisciplineState,
  GitHubSyncConfig,
  HoldingPosition,
  MarketDataPayload,
  MarketTemperatureEntry,
  UserWarRoomState,
} from './types/warroom';
import {
  buildFrozenEnvSnapshot,
  calculateDisciplineSizing,
  computeBreakevenPrice,
  computeRegimeTp1Price,
  evaluateDataStaleness,
  evaluateExperimentAudit,
  evaluateTrafficLight,
  getTodayTaipeiIso,
} from './utils/disciplineCalc';
import {
  CloudWriteResult,
  createCloudBlueprintCard,
  createCloudCustomQuote,
  createCloudExperimentTrade,
  createCloudReclaimWatch,
  deleteCloudBlueprintCard,
  deleteCloudExperimentTrade,
  deleteCloudReclaimWatch,
  deleteMarketTemperatureEntry,
  loadAllUserCloudData,
  loadMarketTemperatures,
  saveMarketTemperatureEntry,
  seedInitialCloudData,
  updateCloudBlueprintLevels,
  updateCloudBlueprintStage,
  updateCloudPreferences,
  updateCloudRiskSettings,
} from './utils/firestoreDisciplineSync';
import {
  FullBackupExportSummary,
  loadLocalState,
  loadLocalTemperatures,
  saveLocalState,
  saveLocalTemperatures,
  triggerFullBackupDownload,
} from './utils/storageAndSync';

type ActiveModule = 'discipline' | 'sectors' | 'research' | 'trading' | 'momentum';

const NAV_ITEMS: { id: ActiveModule; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'discipline', label: '個股紀律戰情', icon: ShieldCheck },
  { id: 'sectors', label: '15族群雷達', icon: Radar },
  { id: 'research', label: '自選與研究', icon: BookOpen },
  { id: 'trading', label: '個股均線診斷', icon: Activity },
  { id: 'momentum', label: '飆股雷達', icon: Flame },
];

export default function App() {
  const [userState, setUserState] = useState<UserWarRoomState>(() => loadLocalState());
  const [marketData, setMarketData] = useState<MarketDataPayload | null>(null);
  const [dataLoadError, setDataLoadError] = useState<string>('');
  const [activeTab, setActiveTab] = useState<ActiveModule>('discipline');
  const [selectedTradeCode, setSelectedTradeCode] = useState<string>('2330');

  // Built-in provisioned Firebase Auth & Firestore sync state
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [authBusy, setAuthBusy] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string>('');
  const [cloudSyncStatus, setCloudSyncStatus] = useState<string>('');
  const [cloudQuotaFallback, setCloudQuotaFallback] = useState<boolean>(false);
  const [exportBusy, setExportBusy] = useState<boolean>(false);

  // MSBK 市場溫度計（公開可讀、登入可寫入 Firebase；超限退回本機）
  const [marketTemps, setMarketTemps] = useState<MarketTemperatureEntry[]>(() =>
    loadLocalTemperatures(),
  );
  const [tempPanelOpen, setTempPanelOpen] = useState<boolean>(false);
  const [ledgerOpen, setLedgerOpen] = useState<boolean>(false);
  const [tempSaving, setTempSaving] = useState<boolean>(false);
  const [tempFeedback, setTempFeedback] = useState<TemperatureFeedback | null>(null);

  const userStateRef = useRef<UserWarRoomState>(userState);
  const levelTimersRef = useRef<Record<string, number>>({});

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [buyModal, setBuyModal] = useState<{
    open: boolean;
    code: string;
    ledger: 'swing_contrarian' | 'momentum';
    stopPrice?: number | null;
  }>({ open: false, code: '2330', ledger: 'swing_contrarian' });

  useEffect(() => {
    userStateRef.current = userState;
    saveLocalState(userState);
    if (userState.theme === 'dark') {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [userState]);

  // Clear pending debounce timers on unmount
  useEffect(() => {
    const timers = levelTimersRef.current;
    return () => {
      Object.values(timers).forEach((id) => window.clearTimeout(id));
    };
  }, []);

  // 1. 靜態讀取 GitHub Pages 盤後 JSON（前端不直接打第三方市場 API 省額度）
  useEffect(() => {
    fetch(`./data.json?t=${Date.now()}`)
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<MarketDataPayload>;
      })
      .then((json) => {
        setMarketData(json);
        setDataLoadError('');
      })
      .catch((err) => {
        setDataLoadError(
          `無法讀取公開 data.json：${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }, []);

  // 1b. 讀取公開 MSBK 市場溫度紀錄（未登入也可於公開區看見最新溫度與日期）
  useEffect(() => {
    void loadMarketTemperatures().then((res) => {
      if (res.quotaExceeded) {
        setCloudQuotaFallback(true);
        setTempFeedback({
          type: 'warning',
          text: 'Firestore 每日額度已達上限，市場溫度改讀本機瀏覽器快取。',
        });
        return;
      }
      if (res.errorMessage) {
        setTempFeedback({
          type: 'error',
          text: `讀取雲端市場溫度失敗：${res.errorMessage}`,
        });
        return;
      }
      if (!res.offline) {
        setMarketTemps(res.entries);
        saveLocalTemperatures(res.entries);
      }
    });
  }, []);

  const applyCloudWriteResult = useCallback((res: CloudWriteResult, successLabel = '雲端已同步') => {
    if (res.ok) {
      setCloudQuotaFallback(false);
      setCloudSyncStatus(successLabel);
      return;
    }
    if (res.quotaExceeded) {
      setCloudQuotaFallback(true);
      setCloudSyncStatus('Firestore 額度超限，已自動改用本機儲存');
      return;
    }
    if (res.offline) {
      setCloudSyncStatus('離線模式（已存本機）');
      return;
    }
    if (res.errorMessage) {
      setCloudSyncStatus('同步失敗（已保留本機紀錄）');
    }
  }, []);

  const pullUserCloudData = useCallback(
    async (user: User, seedIfEmpty: boolean) => {
      setCloudSyncStatus('正在同步個人雲端資料...');
      try {
        const loaded = await loadAllUserCloudData(user.uid);
        if (loaded.quotaExceeded) {
          setCloudQuotaFallback(true);
          setCloudSyncStatus('Firestore 額度超限，已自動退回本機儲存');
          return;
        }
        if (loaded.offline) {
          setCloudSyncStatus('目前離線，暫用本機紀錄');
          return;
        }

        if (!loaded.exists) {
          if (seedIfEmpty) {
            const seedRes = await seedInitialCloudData(user.uid, userStateRef.current);
            applyCloudWriteResult(seedRes, '已建立個人雲端空間');
          } else {
            setCloudSyncStatus('雲端尚無資料');
          }
          return;
        }

        const profile = loaded.profile!;
        const mergedQuotes: BossQuote[] = [...loaded.customQuotes, ...BUILTIN_BOSS_QUOTES];
        setUserState((prev) => ({
          ...prev,
          theme: profile.theme,
          regime: profile.regime,
          maMode: profile.maMode,
          watchlist: profile.watchlist,
          accountEquity: profile.totalCapital,
          quotes: mergedQuotes,
          discipline: {
            ...prev.discipline,
            totalCapital: profile.totalCapital,
            manualCrashMode: profile.manualCrashMode,
            halfPositionExperiment: profile.halfPositionExperiment,
            experimentTarget: profile.experimentTarget,
            consecutiveLosses: profile.consecutiveLosses,
            pauseUntilDate: profile.pauseUntilDate,
            blueprintCards: loaded.blueprintCards,
            experimentTrades: loaded.experimentTrades,
            reclaimWatchlist: loaded.reclaimWatchlist,
          },
        }));
        setCloudQuotaFallback(false);
        setCloudSyncStatus('雲端已同步');
      } catch {
        setCloudSyncStatus('雲端讀取異常，已保留本機資料');
      }
    },
    [applyCloudWriteResult],
  );

  // 2. 監聽 Firebase Google 登入狀態（不自動替使用者登入）
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFbUser(user);
      setAuthReady(true);
      setAuthError('');
      if (user) {
        void pullUserCloudData(user, true);
      } else {
        setCloudSyncStatus('');
      }
    });
    return () => unsub();
  }, [pullUserCloudData]);

  const handleSignInGoogle = useCallback(async () => {
    setAuthBusy(true);
    setAuthError('');
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.includes('popup-closed-by-user')) {
        setAuthError(`Google 登入失敗：${msg}`);
      }
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const handleSignOutGoogle = useCallback(async () => {
    setAuthBusy(true);
    try {
      await signOutGoogle();
      setCloudSyncStatus('');
      setCloudQuotaFallback(false);
    } finally {
      setAuthBusy(false);
    }
  }, []);

  const updateState = (patch: Partial<UserWarRoomState>) => {
    setUserState((prev) => ({ ...prev, ...patch }));
  };

  const syncPreferencesIfSignedIn = (next: UserWarRoomState) => {
    if (!fbUser || cloudQuotaFallback) return;
    void updateCloudPreferences(fbUser.uid, {
      theme: next.theme,
      regime: next.regime,
      maMode: next.maMode,
      watchlist: next.watchlist,
    }).then((res) => applyCloudWriteResult(res));
  };

  const syncRiskIfSignedIn = (nextDiscipline: DisciplineState) => {
    if (!fbUser || cloudQuotaFallback) return;
    void updateCloudRiskSettings(fbUser.uid, nextDiscipline).then((res) =>
      applyCloudWriteResult(res),
    );
  };

  const handleToggleTheme = () => {
    const nextTheme = userState.theme === 'dark' ? 'light' : 'dark';
    const nextState: UserWarRoomState = { ...userState, theme: nextTheme };
    setUserState(nextState);
    syncPreferencesIfSignedIn(nextState);
  };

  const handleRegimeChange = (regime: UserWarRoomState['regime']) => {
    const nextState: UserWarRoomState = { ...userState, regime };
    setUserState(nextState);
    syncPreferencesIfSignedIn(nextState);
  };

  const handleMaModeChange = (maMode: UserWarRoomState['maMode']) => {
    const nextState: UserWarRoomState = { ...userState, maMode };
    setUserState(nextState);
    syncPreferencesIfSignedIn(nextState);
  };

  const handleWatchlistChange = (watchlist: string[]) => {
    const nextState: UserWarRoomState = { ...userState, watchlist };
    setUserState(nextState);
    syncPreferencesIfSignedIn(nextState);
  };

  const handleUpdateGitHubSync = (githubSync: GitHubSyncConfig) => {
    updateState({ githubSync });
  };

  const handleUpdateCapital = (totalCapital: number) => {
    const nextDiscipline: DisciplineState = {
      ...userState.discipline,
      totalCapital,
    };
    setUserState((prev) => ({
      ...prev,
      accountEquity: totalCapital,
      discipline: nextDiscipline,
    }));
    syncRiskIfSignedIn(nextDiscipline);
  };

  const handleToggleCrashMode = () => {
    const nextDiscipline: DisciplineState = {
      ...userState.discipline,
      manualCrashMode: !userState.discipline.manualCrashMode,
    };
    setUserState((prev) => ({ ...prev, discipline: nextDiscipline }));
    syncRiskIfSignedIn(nextDiscipline);
  };

  const handleToggleHalfExperiment = () => {
    const nextDiscipline: DisciplineState = {
      ...userState.discipline,
      halfPositionExperiment: !userState.discipline.halfPositionExperiment,
    };
    setUserState((prev) => ({ ...prev, discipline: nextDiscipline }));
    syncRiskIfSignedIn(nextDiscipline);
  };

  const handleResetLossStreak = () => {
    const nextDiscipline: DisciplineState = {
      ...userState.discipline,
      consecutiveLosses: 0,
      pauseUntilDate: null,
    };
    setUserState((prev) => ({ ...prev, discipline: nextDiscipline }));
    syncRiskIfSignedIn(nextDiscipline);
  };

  const handleSaveMarketTemp = async (entry: MarketTemperatureEntry): Promise<boolean> => {
    setTempSaving(true);
    setTempFeedback(null);
    const nextList = [entry, ...marketTemps.filter((item) => item.date !== entry.date)].sort(
      (a, b) => b.date.localeCompare(a.date),
    );

    try {
      if (fbUser && !cloudQuotaFallback) {
        const res = await saveMarketTemperatureEntry(fbUser.uid, entry);
        applyCloudWriteResult(res, `已同步 ${entry.date} 市場溫度`);
        if (res.ok) {
          setMarketTemps(nextList);
          saveLocalTemperatures(nextList);
          setTempFeedback({
            type: 'success',
            text: `已儲存 ${entry.date} 市場溫度（台股 ${entry.twTemp}）並同步至 Firebase。`,
          });
          return true;
        }
        if (res.quotaExceeded || res.offline) {
          setMarketTemps(nextList);
          saveLocalTemperatures(nextList);
          setTempFeedback({
            type: 'warning',
            text:
              res.errorMessage ||
              `雲端暫時無法寫入，已改存本機瀏覽器（${entry.date}）。`,
          });
          return true;
        }
        setTempFeedback({
          type: 'error',
          text: res.errorMessage || '寫入 Firebase 失敗（未知錯誤），請重試。',
        });
        return false;
      }

      setMarketTemps(nextList);
      saveLocalTemperatures(nextList);
      setTempFeedback({
        type: 'warning',
        text: `已儲存 ${entry.date} 市場溫度至本機瀏覽器（目前為本機模式）。`,
      });
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTempFeedback({
        type: 'error',
        text: `儲存市場溫度時發生異常：${msg}`,
      });
      return false;
    } finally {
      setTempSaving(false);
    }
  };

  const handleDeleteMarketTemp = async (date: string): Promise<void> => {
    setTempFeedback(null);
    const nextList = marketTemps.filter((item) => item.date !== date);
    try {
      if (fbUser && !cloudQuotaFallback) {
        const res = await deleteMarketTemperatureEntry(date);
        applyCloudWriteResult(res, `已刪除 ${date} 溫度紀錄`);
        if (!res.ok && !res.quotaExceeded && !res.offline) {
          setTempFeedback({
            type: 'error',
            text: res.errorMessage || `刪除 ${date} 紀錄失敗。`,
          });
          return;
        }
        setMarketTemps(nextList);
        saveLocalTemperatures(nextList);
        setTempFeedback({
          type: res.ok ? 'success' : 'warning',
          text: res.ok
            ? `已從 Firebase 刪除 ${date} 市場溫度紀錄。`
            : res.errorMessage || `已從本機移除 ${date} 紀錄。`,
        });
        return;
      }
      setMarketTemps(nextList);
      saveLocalTemperatures(nextList);
      setTempFeedback({
        type: 'success',
        text: `已從本機移除 ${date} 紀錄。`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setTempFeedback({
        type: 'error',
        text: `刪除 ${date} 紀錄失敗：${msg}`,
      });
    }
  };

  // 自動環境燈號（已解耦手動市場溫度，僅依大盤與手動崩盤開關判定）與數據時效檢查
  const trafficLight = useMemo(
    () => evaluateTrafficLight(marketData, userState.discipline.manualCrashMode),
    [marketData, userState.discipline.manualCrashMode],
  );
  const staleness = useMemo(() => evaluateDataStaleness(marketData), [marketData]);

  // 20 筆實驗紀錄稽核（5 大門檻 + 滑價 + 同期 0050 + 影子模擬不停損抱 11 天）
  const experimentAudit = useMemo(
    () =>
      evaluateExperimentAudit(
        userState.discipline.experimentTrades,
        marketData,
        userState.discipline.totalCapital,
        userState.discipline.experimentTarget || 20,
      ),
    [
      userState.discipline.experimentTrades,
      marketData,
      userState.discipline.totalCapital,
      userState.discipline.experimentTarget,
    ],
  );

  // 計算目前有效持股大綱卡的實際曝險金額與水位 %
  const { currentExposureNtd, currentExposurePct } = useMemo(() => {
    const active = userState.discipline.blueprintCards.filter(
      (c) => c.stage === 'bought' || c.stage === 'half_sold',
    );
    const totalNtd = active.reduce((sum, c) => {
      const stockPrice = c.livePriceOverride ?? marketData?.stocks?.[c.code]?.close ?? c.entryPrice;
      const baseShares = c.tranche2Filled ? c.tranche1Shares + c.tranche2Shares : c.tranche1Shares;
      const activeShares = c.stage === 'half_sold' ? Math.floor(baseShares / 2) : baseShares;
      return sum + activeShares * stockPrice;
    }, 0);
    const cap = userState.discipline.totalCapital;
    const pct = cap > 0 ? (totalNtd / cap) * 100 : 0;
    return { currentExposureNtd: totalNtd, currentExposurePct: pct };
  }, [userState.discipline.blueprintCards, userState.discipline.totalCapital, marketData]);

  const handleAddBlueprintCard = (pick: {
    code: string;
    name: string;
    market: 'TWSE' | 'TPEX';
    entryPrice: number;
    hardStopPrice: number;
    tranche1Shares: number;
    tranche2Shares: number;
    chipSource?: ChipSource;
  }) => {
    const chipSource: ChipSource = pick.chipSource ?? 'manual';
    const envSnapshot = buildFrozenEnvSnapshot({
      code: pick.code,
      chipSource,
      data: marketData,
      trafficLight,
    });
    const newCard: BlueprintCard = {
      id: `bp_${Date.now()}_${pick.code}`,
      code: pick.code,
      name: pick.name,
      market: pick.market,
      stage: 'planned',
      createdAt: new Date().toISOString(),
      entryDate: null,
      entryPrice: pick.entryPrice,
      plannedEntryPrice: pick.entryPrice,
      actualEntryPrice: null,
      hardStopPrice: pick.hardStopPrice,
      tranche1Shares: pick.tranche1Shares,
      tranche2Shares: pick.tranche2Shares,
      tranche2Filled: false,
      breakevenPrice: computeBreakevenPrice(pick.entryPrice, trafficLight.regimeRule, pick.hardStopPrice),
      tp1Price: computeRegimeTp1Price(pick.entryPrice, pick.hardStopPrice, trafficLight.regimeRule),
      livePriceOverride: null,
      chipSource,
      envSnapshot,
    };
    setUserState((prev) => ({
      ...prev,
      discipline: {
        ...prev.discipline,
        blueprintCards: [newCard, ...prev.discipline.blueprintCards],
      },
    }));
    if (fbUser && !cloudQuotaFallback) {
      void createCloudBlueprintCard(fbUser.uid, newCard).then((res) =>
        applyCloudWriteResult(res),
      );
    }
  };

  const handleUpdateCardStage = (updatedCard: BlueprintCard) => {
    setUserState((prev) => ({
      ...prev,
      discipline: {
        ...prev.discipline,
        blueprintCards: prev.discipline.blueprintCards.map((c) =>
          c.id === updatedCard.id ? updatedCard : c,
        ),
      },
    }));
    if (fbUser && !cloudQuotaFallback) {
      void updateCloudBlueprintStage(fbUser.uid, updatedCard).then((res) =>
        applyCloudWriteResult(res),
      );
    }
  };

  const handleUpdateCardLevels = (updatedCard: BlueprintCard) => {
    setUserState((prev) => ({
      ...prev,
      discipline: {
        ...prev.discipline,
        blueprintCards: prev.discipline.blueprintCards.map((c) =>
          c.id === updatedCard.id ? updatedCard : c,
        ),
      },
    }));
    if (fbUser && !cloudQuotaFallback) {
      const existingTimer = levelTimersRef.current[updatedCard.id];
      if (existingTimer) window.clearTimeout(existingTimer);
      levelTimersRef.current[updatedCard.id] = window.setTimeout(() => {
        void updateCloudBlueprintLevels(fbUser.uid, updatedCard).then((res) =>
          applyCloudWriteResult(res),
        );
      }, 600);
    }
  };

  const handleDeleteCard = (cardId: string) => {
    setUserState((prev) => ({
      ...prev,
      discipline: {
        ...prev.discipline,
        blueprintCards: prev.discipline.blueprintCards.filter((c) => c.id !== cardId),
      },
    }));
    if (fbUser && !cloudQuotaFallback) {
      void deleteCloudBlueprintCard(fbUser.uid, cardId).then((res) =>
        applyCloudWriteResult(res),
      );
    }
  };

  const handleConfirmFullExit = (payload: FullExitPayload) => {
    const { card, record, nextConsecLosses, nextPauseUntil, reclaimItem, removedReclaimIds } =
      payload;
    let nextReclaim = userState.discipline.reclaimWatchlist.filter(
      (r) => !removedReclaimIds.includes(r.id),
    );
    if (reclaimItem) {
      nextReclaim = [reclaimItem, ...nextReclaim].slice(0, 8);
    }

    const nextDiscipline: DisciplineState = {
      ...userState.discipline,
      blueprintCards: userState.discipline.blueprintCards.filter((c) => c.id !== card.id),
      experimentTrades: [record, ...userState.discipline.experimentTrades],
      consecutiveLosses: nextConsecLosses,
      pauseUntilDate: nextPauseUntil,
      reclaimWatchlist: nextReclaim,
    };

    setUserState((prev) => ({
      ...prev,
      discipline: nextDiscipline,
    }));
    setLedgerOpen(true);

    if (fbUser && !cloudQuotaFallback) {
      void (async () => {
        const resDel = await deleteCloudBlueprintCard(fbUser.uid, card.id);
        if (!resDel.ok) {
          applyCloudWriteResult(resDel);
          return;
        }
        const resTrade = await createCloudExperimentTrade(fbUser.uid, record);
        if (!resTrade.ok) {
          applyCloudWriteResult(resTrade);
          return;
        }
        for (const oldId of removedReclaimIds) {
          await deleteCloudReclaimWatch(fbUser.uid, oldId);
        }
        if (reclaimItem) {
          const resRec = await createCloudReclaimWatch(fbUser.uid, reclaimItem);
          if (!resRec.ok) {
            applyCloudWriteResult(resRec);
            return;
          }
        }
        const resRisk = await updateCloudRiskSettings(fbUser.uid, nextDiscipline);
        applyCloudWriteResult(resRisk, '已結算並同步雲端');
      })();
    }
  };

  const handleDeleteExperimentTrade = (tradeId: string) => {
    setUserState((prev) => ({
      ...prev,
      discipline: {
        ...prev.discipline,
        experimentTrades: prev.discipline.experimentTrades.filter((t) => t.id !== tradeId),
      },
    }));
    if (fbUser && !cloudQuotaFallback) {
      void deleteCloudExperimentTrade(fbUser.uid, tradeId).then((res) =>
        applyCloudWriteResult(res, '已刪除實驗紀錄'),
      );
    }
  };

  const handleRemoveReclaim = (watchId: string) => {
    setUserState((prev) => ({
      ...prev,
      discipline: {
        ...prev.discipline,
        reclaimWatchlist: prev.discipline.reclaimWatchlist.filter((r) => r.id !== watchId),
      },
    }));
    if (fbUser && !cloudQuotaFallback) {
      void deleteCloudReclaimWatch(fbUser.uid, watchId).then((res) =>
        applyCloudWriteResult(res),
      );
    }
  };

  const handleReclaimAddCard = (code: string, name: string, refPrice: number) => {
    const st = marketData?.stocks?.[code];
    const stopPrice =
      st?.structural_stop_price && st.structural_stop_price < refPrice
        ? st.structural_stop_price
        : Number((refPrice * 0.94).toFixed(2));
    const sizing = calculateDisciplineSizing({
      totalCapital: userState.discipline.totalCapital,
      entryPrice: refPrice,
      hardStopPrice: stopPrice,
      exposureCapPct: trafficLight.exposureCapPct,
      singleRiskPct: trafficLight.singleRiskPct,
      consecutiveLosses: userState.discipline.consecutiveLosses,
      halfPositionExperiment: userState.discipline.halfPositionExperiment,
      currentExposureNtd,
    });
    handleAddBlueprintCard({
      code,
      name,
      market: st?.market ?? 'TWSE',
      entryPrice: refPrice,
      hardStopPrice: stopPrice,
      tranche1Shares: sizing.tranche1Shares,
      tranche2Shares: sizing.tranche2Shares,
    });
  };

  const handleAddCustomQuote = (q: BossQuote) => {
    setUserState((prev) => ({ ...prev, quotes: [q, ...prev.quotes] }));
    if (fbUser && !cloudQuotaFallback) {
      void createCloudCustomQuote(fbUser.uid, q).then((res) => applyCloudWriteResult(res));
    }
  };

  const handleManualPushCloud = async () => {
    if (!fbUser) return;
    setCloudSyncStatus('正在同步至雲端...');
    const res = await seedInitialCloudData(fbUser.uid, userStateRef.current);
    if (res.ok) {
      const riskRes = await updateCloudRiskSettings(fbUser.uid, userStateRef.current.discipline);
      if (!riskRes.ok) {
        applyCloudWriteResult(riskRes);
        return;
      }
      const prefRes = await updateCloudPreferences(fbUser.uid, {
        theme: userStateRef.current.theme,
        regime: userStateRef.current.regime,
        maMode: userStateRef.current.maMode,
        watchlist: userStateRef.current.watchlist,
      });
      applyCloudWriteResult(prefRes, '已同步至雲端');
    } else {
      applyCloudWriteResult(res);
    }
  };

  const handleExportFullBackup = useCallback(async (): Promise<FullBackupExportSummary | null> => {
    if (!fbUser) return null;
    setExportBusy(true);
    setCloudSyncStatus('正在讀取雲端資料產生備份 JSON...');
    try {
      let cloudFetchStatus: 'ok' | 'quota_exceeded' | 'offline' | 'fallback_local' = 'ok';
      let cloudProfile: Record<string, unknown> | null = null;
      let cloudBlueprintCards = userStateRef.current.discipline.blueprintCards;
      let cloudExperimentTrades = userStateRef.current.discipline.experimentTrades;
      let cloudReclaimWatchlist = userStateRef.current.discipline.reclaimWatchlist;
      let cloudCustomQuotes = userStateRef.current.quotes.filter((q) => q.isCustom);
      let cloudMarketTemperatures = marketTemps;

      try {
        const loaded = await loadAllUserCloudData(fbUser.uid);
        if (loaded.quotaExceeded) {
          cloudFetchStatus = 'quota_exceeded';
        } else if (loaded.offline) {
          cloudFetchStatus = 'offline';
        } else if (loaded.exists && loaded.profile) {
          cloudProfile = loaded.profile as unknown as Record<string, unknown>;
          cloudBlueprintCards = loaded.blueprintCards;
          cloudExperimentTrades = loaded.experimentTrades;
          cloudReclaimWatchlist = loaded.reclaimWatchlist;
          cloudCustomQuotes = loaded.customQuotes;
        }
      } catch {
        cloudFetchStatus = 'fallback_local';
      }

      try {
        const tempRes = await loadMarketTemperatures();
        if (!tempRes.quotaExceeded && !tempRes.offline && !tempRes.errorMessage) {
          cloudMarketTemperatures = tempRes.entries;
        }
      } catch {
        // fallback to cached marketTemps
      }

      const summary = triggerFullBackupDownload({
        firebaseProjectId: FIRESTORE_PROJECT_ID,
        firestoreDatabaseId: FIRESTORE_DATABASE_ID,
        uid: fbUser.uid,
        email: fbUser.email ?? null,
        cloudFetchStatus,
        cloudProfile,
        cloudBlueprintCards,
        cloudExperimentTrades,
        cloudReclaimWatchlist,
        cloudCustomQuotes,
        cloudMarketTemperatures,
        localState: userStateRef.current,
      });

      setCloudSyncStatus(
        `已下載備份（大綱卡 ${summary.counts.blueprintCards}、實驗 ${summary.counts.experimentTrades}、研究 ${summary.counts.researchNotes}、語錄 ${summary.counts.totalQuotes}、觀察 ${summary.counts.watchlist}）`,
      );
      return summary;
    } finally {
      setExportBusy(false);
    }
  }, [fbUser, marketTemps]);

  const handleSelectStockForTrade = (code: string) => {
    setSelectedTradeCode(code);
    setActiveTab('trading');
  };

  const handleConfirmBuy = (newHolding: HoldingPosition) => {
    updateState({ holdings: [newHolding, ...userState.holdings] });
    setActiveTab(newHolding.ledger === 'momentum' ? 'momentum' : 'discipline');
  };

  const handleCloseHolding = (holdingId: string) => {
    updateState({ holdings: userState.holdings.filter((x) => x.id !== holdingId) });
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 h-14 flex items-center justify-between gap-6">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('discipline');
          }}
          className="text-base font-display font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
        >
          老大紀律・個股戰情室
        </a>

        <nav className="hidden lg:flex items-center gap-6 text-sm font-medium">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                  active
                    ? 'border-slate-900 dark:border-slate-100 text-slate-900 dark:text-slate-100'
                    : 'border-transparent text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          {fbUser ? (
            <>
              <button
                type="button"
                disabled={exportBusy}
                onClick={() => void handleExportFullBackup()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 whitespace-nowrap shrink-0"
                title="匯出持倉、20 筆實驗紀錄、研究筆記、語錄與觀察名單為單一 JSON 備份"
              >
                <Download className="w-3.5 h-3.5" />
                {exportBusy ? '匯出中...' : '匯出備份'}
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                {fbUser.email?.split('@')[0] || '已登入'}
              </button>
              <button
                type="button"
                onClick={() => void handleSignOutGoogle()}
                className="p-2 text-slate-500 hover:text-red-600 dark:hover:text-red-400 rounded-lg"
                aria-label="登出 Google 帳號"
                title="登出"
              >
                <LogOut className="w-4 h-4" />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={!authReady || authBusy}
                onClick={() => void handleSignInGoogle()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Cloud className="w-3.5 h-3.5" />
                {authBusy ? '登入中...' : 'Google 登入'}
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg"
                aria-label="開啟設定與備份"
                title="設定與備份"
              >
                <Settings className="w-4 h-4" />
              </button>
            </>
          )}
        </div>
      </header>

      {/* Mobile / Tablet 精簡導覽列 */}
      <nav className="lg:hidden flex items-center gap-1 overflow-x-auto px-4 py-2 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 text-xs">
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap shrink-0 ${
                active
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 lg:px-6 py-6 space-y-6">
        {dataLoadError && (
          <div className="px-4 py-3 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 font-medium">
            {dataLoadError}
          </div>
        )}

        {/* 主分頁：一頁三層式「老大紀律」個股一站式戰情室（頂部燈號摘要 / 持股大綱卡 / 觀察池內嵌試算） */}
        {activeTab === 'discipline' && (
          <div className="space-y-6">
            {/* 第一層：頂部燈號摘要 + MSBK 市場溫度 + 20 筆實驗進度 */}
            <MarketTrafficLightBar
              trafficLight={trafficLight}
              staleness={staleness}
              discipline={userState.discipline}
              auditSummary={experimentAudit}
              currentExposurePct={currentExposurePct}
              isSignedIn={Boolean(fbUser)}
              cloudQuotaFallback={cloudQuotaFallback}
              tempPanelOpen={tempPanelOpen}
              ledgerOpen={ledgerOpen}
              onToggleTempPanel={() => setTempPanelOpen((v) => !v)}
              onToggleLedger={() => setLedgerOpen((v) => !v)}
              onSignInGoogle={() => void handleSignInGoogle()}
              onToggleCrashMode={handleToggleCrashMode}
              onToggleHalfExperiment={handleToggleHalfExperiment}
              onResetLossStreak={handleResetLossStreak}
            />

            {tempPanelOpen && (
              <MarketTemperaturePanel
                entries={marketTemps}
                defaultDate={marketData?.trade_date || getTodayTaipeiIso()}
                isSignedIn={Boolean(fbUser)}
                currentUid={fbUser?.uid ?? null}
                currentEmail={fbUser?.email ?? null}
                cloudQuotaFallback={cloudQuotaFallback}
                saving={tempSaving}
                feedback={tempFeedback}
                onSignInGoogle={() => void handleSignInGoogle()}
                onSaveEntry={handleSaveMarketTemp}
                onDeleteEntry={handleDeleteMarketTemp}
                onClose={() => setTempPanelOpen(false)}
              />
            )}

            {/* 20 筆實驗紀錄與 5 大判定門檻稽核（展開顯示，含同期 0050 與影子模擬抱 11 天） */}
            {(Boolean(fbUser) || cloudQuotaFallback) && ledgerOpen && (
              <ExperimentLedgerSection
                trades={userState.discipline.experimentTrades}
                audit={experimentAudit}
                data={marketData}
                onDeleteTrade={handleDeleteExperimentTrade}
                onClose={() => setLedgerOpen(false)}
              />
            )}

            {/* 第二層：我的持股大綱卡（登入置頂，依燈號上限 2–3 檔） */}
            <HoldingsBlueprintSection
              data={marketData}
              discipline={userState.discipline}
              trafficLight={trafficLight}
              authReady={authReady}
              fbUser={fbUser}
              authBusy={authBusy}
              authError={authError}
              cloudSyncStatus={cloudSyncStatus}
              cloudQuotaFallback={cloudQuotaFallback}
              onSignInGoogle={() => void handleSignInGoogle()}
              onUpdateCapital={handleUpdateCapital}
              onUpdateCardStage={handleUpdateCardStage}
              onUpdateCardLevels={handleUpdateCardLevels}
              onDeleteCard={handleDeleteCard}
              onConfirmFullExit={handleConfirmFullExit}
              onRemoveReclaim={handleRemoveReclaim}
              onReclaimAddCard={handleReclaimAddCard}
            />

            {/* 第三層：觀察池內嵌試算（主 C 雙共振 / D 三法人遞補 / 紅燈僅 B 純外資 + 內嵌試算器） */}
            <Top3TrustWatchPool
              data={marketData}
              discipline={userState.discipline}
              trafficLight={trafficLight}
              currentExposureNtd={currentExposureNtd}
              isSignedIn={Boolean(fbUser)}
              cloudQuotaFallback={cloudQuotaFallback}
              onSignInGoogle={() => void handleSignInGoogle()}
              onUpdateCapital={handleUpdateCapital}
              onAddBlueprintCard={handleAddBlueprintCard}
            />

            {/* 底部老大防呆語錄（依燈號與統一規則動態顯示） + 隱藏緊急匯入入口 */}
            <DynamicBossQuotesFooter
              trafficLight={trafficLight}
              consecutiveLosses={fbUser || cloudQuotaFallback ? userState.discipline.consecutiveLosses : 0}
              userQuotes={userState.quotes}
              onAddCustomQuote={handleAddCustomQuote}
              onEmergencyImportDataJson={(payload) => {
                setMarketData(payload);
                setDataLoadError('');
              }}
            />
          </div>
        )}

        {/* 保留既有進階次分頁（不弄壞現有功能；已移除盤後 PDF 解析區） */}
        {activeTab === 'sectors' && (
          <MarketAndSectorsTab
            data={marketData}
            regime={userState.regime}
            onRegimeChange={handleRegimeChange}
            accountEquity={userState.discipline.totalCapital || userState.accountEquity}
            holdings={userState.holdings}
            maMode={userState.maMode}
            onSelectStockForTrade={handleSelectStockForTrade}
          />
        )}

        {activeTab === 'research' && (
          <WatchlistAndResearchTab
            data={marketData}
            watchlist={userState.watchlist}
            onWatchlistChange={handleWatchlistChange}
            research={userState.research}
            onResearchChange={(code, item) =>
              updateState({ research: { ...userState.research, [code]: item } })
            }
            githubSync={userState.githubSync}
            onOpenBuyModal={(code) =>
              setBuyModal({ open: true, code, ledger: 'swing_contrarian' })
            }
            onSelectStockForTrade={handleSelectStockForTrade}
          />
        )}

        {activeTab === 'trading' && (
          <TradingTrackTab
            data={marketData}
            maMode={userState.maMode}
            onMaModeChange={handleMaModeChange}
            regime={userState.regime}
            accountEquity={userState.discipline.totalCapital || userState.accountEquity}
            selectedCode={selectedTradeCode}
            onSelectCode={setSelectedTradeCode}
            quotes={userState.quotes}
            onQuotesChange={(q) => updateState({ quotes: q })}
            onOpenBuyModal={(code, stopPrice) =>
              setBuyModal({ open: true, code, ledger: 'swing_contrarian', stopPrice })
            }
          />
        )}

        {activeTab === 'momentum' && (
          <MomentumRadarTab
            data={marketData}
            regime={userState.regime}
            maMode={userState.maMode}
            accountEquity={userState.discipline.totalCapital || userState.accountEquity}
            research={userState.research}
            onResearchChange={(code, item) =>
              updateState({ research: { ...userState.research, [code]: item } })
            }
            holdings={userState.holdings}
            onOpenBuyModal={(code, stopPrice) =>
              setBuyModal({ open: true, code, ledger: 'momentum', stopPrice })
            }
            onSelectStockForTrade={handleSelectStockForTrade}
            onCloseHolding={handleCloseHolding}
          />
        )}

      </main>

      <SettingsBackupModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        state={userState}
        fbUser={fbUser}
        authBusy={authBusy}
        exportBusy={exportBusy}
        cloudSyncStatus={cloudSyncStatus}
        cloudQuotaFallback={cloudQuotaFallback}
        onSignInGoogle={handleSignInGoogle}
        onSignOutGoogle={handleSignOutGoogle}
        onManualPullCloud={async () => {
          if (fbUser) await pullUserCloudData(fbUser, false);
        }}
        onManualPushCloud={handleManualPushCloud}
        onExportFullBackup={handleExportFullBackup}
        onUpdateCapital={handleUpdateCapital}
        onToggleTheme={handleToggleTheme}
        onUpdateGitHubSync={handleUpdateGitHubSync}
        onImportFullState={(imported) =>
          setUserState({
            ...userState,
            ...imported,
            discipline: {
              ...userState.discipline,
              ...(imported.discipline || {}),
            },
          })
        }
      />

      <BuyConfirmModal
        key={`${buyModal.code}_${buyModal.ledger}_${buyModal.open}`}
        open={buyModal.open}
        initialCode={buyModal.code}
        initialLedger={buyModal.ledger}
        initialStopPrice={buyModal.stopPrice}
        data={marketData}
        regime={userState.regime}
        accountEquity={userState.discipline.totalCapital || userState.accountEquity}
        onClose={() => setBuyModal({ ...buyModal, open: false })}
        onConfirm={handleConfirmBuy}
      />
    </div>
  );
}
