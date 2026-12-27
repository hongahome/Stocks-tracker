import { BUILTIN_BOSS_QUOTES } from '../constants/warroomRules';
import {
  DisciplineState,
  GitHubSyncConfig,
  MarketTemperatureEntry,
  UserWarRoomState,
} from '../types/warroom';

const LOCAL_STORAGE_KEY = 'tw_warroom_private_state_v1';
const LOCAL_TEMPS_KEY = 'tw_warroom_market_temps_v1';

export function getDefaultDisciplineState(initialCapital = 0): DisciplineState {
  return {
    totalCapital: initialCapital,
    manualCrashMode: false,
    halfPositionExperiment: true,
    experimentTarget: 20,
    experimentTrades: [],
    consecutiveLosses: 0,
    pauseUntilDate: null,
    blueprintCards: [],
    reclaimWatchlist: [],
    localUnlocked: false,
  };
}

export function getDefaultUserState(): UserWarRoomState {
  return {
    version: 2,
    theme: 'light',
    regime: 'stabilize',
    maMode: 'ma60',
    accountEquity: 0,
    watchlist: [],
    research: {},
    scenarios: [],
    holdings: [],
    journal: [],
    quotes: BUILTIN_BOSS_QUOTES,
    githubSync: {
      owner: '',
      repo: '',
      branch: 'main',
      token: '',
    },
    firebaseConfigJson: '',
    discipline: getDefaultDisciplineState(0),
  };
}

export function loadLocalState(): UserWarRoomState {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return getDefaultUserState();
    const parsed = JSON.parse(raw) as Partial<UserWarRoomState>;
    const defaults = getDefaultUserState();
    const fallbackCap = parsed.discipline?.totalCapital ?? parsed.accountEquity ?? 0;
    return {
      ...defaults,
      ...parsed,
      quotes: parsed.quotes && parsed.quotes.length > 0 ? parsed.quotes : defaults.quotes,
      githubSync: { ...defaults.githubSync, ...(parsed.githubSync || {}) },
      discipline: {
        ...getDefaultDisciplineState(fallbackCap),
        ...(parsed.discipline || {}),
        totalCapital: fallbackCap,
      },
    };
  } catch {
    return getDefaultUserState();
  }
}

export function saveLocalState(state: UserWarRoomState): void {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

export function loadLocalTemperatures(): MarketTemperatureEntry[] {
  try {
    const raw = localStorage.getItem(LOCAL_TEMPS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return (parsed as MarketTemperatureEntry[])
      .filter((item) => item && typeof item.date === 'string' && typeof item.twTemp === 'number')
      .sort((a, b) => b.date.localeCompare(a.date));
  } catch {
    return [];
  }
}

export function saveLocalTemperatures(entries: MarketTemperatureEntry[]): void {
  try {
    localStorage.setItem(LOCAL_TEMPS_KEY, JSON.stringify(entries.slice(0, 90)));
  } catch {
    // ignore storage quota errors
  }
}

export function exportStateAsJson(state: UserWarRoomState): void {
  const safeCopy: UserWarRoomState = {
    ...state,
    githubSync: { ...state.githubSync, token: '' },
    firebaseConfigJson: '',
  };
  const blob = new Blob([JSON.stringify(safeCopy, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const today = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `tw-warroom-backup-${today}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export interface FullBackupExportSummary {
  fileName: string;
  cloudFetchStatus: 'ok' | 'quota_exceeded' | 'offline' | 'fallback_local';
  counts: {
    blueprintCards: number;
    legacyHoldings: number;
    experimentTrades: number;
    reclaimWatchlist: number;
    researchNotes: number;
    journalEntries: number;
    scenarios: number;
    customQuotes: number;
    totalQuotes: number;
    watchlist: number;
    marketTemperatures: number;
  };
}

export function triggerFullBackupDownload(params: {
  firebaseProjectId: string;
  firestoreDatabaseId: string;
  uid: string;
  email: string | null;
  cloudFetchStatus: 'ok' | 'quota_exceeded' | 'offline' | 'fallback_local';
  cloudProfile: Record<string, unknown> | null;
  cloudBlueprintCards: UserWarRoomState['discipline']['blueprintCards'];
  cloudExperimentTrades: UserWarRoomState['discipline']['experimentTrades'];
  cloudReclaimWatchlist: UserWarRoomState['discipline']['reclaimWatchlist'];
  cloudCustomQuotes: UserWarRoomState['quotes'];
  cloudMarketTemperatures: MarketTemperatureEntry[];
  localState: UserWarRoomState;
}): FullBackupExportSummary {
  const {
    firebaseProjectId,
    firestoreDatabaseId,
    uid,
    email,
    cloudFetchStatus,
    cloudProfile,
    cloudBlueprintCards,
    cloudExperimentTrades,
    cloudReclaimWatchlist,
    cloudCustomQuotes,
    cloudMarketTemperatures,
    localState,
  } = params;

  const blueprintCards =
    cloudBlueprintCards.length > 0 ? cloudBlueprintCards : localState.discipline.blueprintCards;
  const experimentTrades =
    cloudExperimentTrades.length > 0
      ? cloudExperimentTrades
      : localState.discipline.experimentTrades;
  const reclaimWatchlist =
    cloudReclaimWatchlist.length > 0
      ? cloudReclaimWatchlist
      : localState.discipline.reclaimWatchlist;
  const cloudWatchlist = Array.isArray(cloudProfile?.watchlist)
    ? (cloudProfile.watchlist as unknown[]).map((x) => String(x))
    : [];
  const mergedWatchlist = Array.from(new Set([...cloudWatchlist, ...localState.watchlist]));

  const safeLocalSnapshot = {
    ...localState,
    githubSync: {
      owner: localState.githubSync.owner,
      repo: localState.githubSync.repo,
      branch: localState.githubSync.branch,
      token: '',
    },
    firebaseConfigJson: '',
  };

  const counts = {
    blueprintCards: blueprintCards.length,
    legacyHoldings: localState.holdings.length,
    experimentTrades: experimentTrades.length,
    reclaimWatchlist: reclaimWatchlist.length,
    researchNotes: Object.keys(localState.research || {}).length,
    journalEntries: localState.journal.length,
    scenarios: localState.scenarios.length,
    customQuotes:
      cloudCustomQuotes.length > 0
        ? cloudCustomQuotes.length
        : localState.quotes.filter((q) => q.isCustom).length,
    totalQuotes: localState.quotes.length,
    watchlist: mergedWatchlist.length,
    marketTemperatures: cloudMarketTemperatures.length,
  };

  const payload = {
    meta: {
      exportedAt: new Date().toISOString(),
      app: 'Stocks-tracker',
      firebaseProjectId,
      firestoreDatabaseId,
      uid,
      email,
      cloudFetchStatus,
      usstockPrivateIncluded: false,
      usstockPrivateNote:
        'Stocks-tracker 程式庫與 firestore.rules 未包含 usstock_private 規則或美股站 databaseId，未盲目讀取；待確認兩站實際 Firestore databaseId 與規則後再行合併匯出。',
    },
    counts,
    holdings: {
      cloudBlueprintCards: blueprintCards,
      legacyLocalHoldings: localState.holdings,
    },
    experimentTrades,
    reclaimWatchlist,
    researchNotes: {
      research: localState.research,
      journal: localState.journal,
      scenarios: localState.scenarios,
    },
    quotes: {
      cloudCustomQuotes,
      allQuotes: localState.quotes,
    },
    watchlist: {
      mergedWatchlist,
      cloudWatchlist,
      localWatchlist: localState.watchlist,
    },
    profileAndSettings: {
      cloudProfile,
      localStateSnapshot: safeLocalSnapshot,
    },
    marketTemperatures: cloudMarketTemperatures,
  };

  const today = new Date().toISOString().slice(0, 10);
  const fileName = `stocks-tracker-backup-${today}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);

  return { fileName, cloudFetchStatus, counts };
}

// 一鍵同步個人觀察名單至 GitHub Repo 的 watchlist.json
export async function syncWatchlistToGitHub(
  tickers: string[],
  cfg: GitHubSyncConfig,
): Promise<{ ok: boolean; message: string }> {
  if (!cfg.owner.trim() || !cfg.repo.trim() || !cfg.token.trim()) {
    return {
      ok: false,
      message: '請先於「帳號同步與設定」填入 GitHub Owner、Repo 名稱與 Fine-grained PAT Token。',
    };
  }

  const branch = cfg.branch.trim() || 'main';
  const apiUrl = `https://api.github.com/repos/${cfg.owner.trim()}/${cfg.repo.trim()}/contents/watchlist.json`;
  const headers = {
    Authorization: `Bearer ${cfg.token.trim()}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
  };

  try {
    const getResp = await fetch(`${apiUrl}?ref=${encodeURIComponent(branch)}`, { headers });
    let sha: string | undefined;
    if (getResp.ok) {
      const existing = (await getResp.json()) as { sha?: string };
      sha = existing.sha;
    } else if (getResp.status !== 404) {
      return { ok: false, message: `讀取 GitHub watchlist.json 失敗（HTTP ${getResp.status}）` };
    }

    const payloadContent = JSON.stringify(
      {
        tickers,
        updatedAt: new Date().toISOString(),
        note: '獨立於 15 個固定族群的個人觀察名單；不影響 15 固定族群廣度分母。',
      },
      null,
      2,
    );

    const encoded = btoa(unescape(encodeURIComponent(payloadContent + '\n')));

    const putResp = await fetch(apiUrl, {
      method: 'PUT',
      headers,
      body: JSON.stringify({
        message: `chore: 更新個人觀察名單 (${tickers.length} 檔)`,
        content: encoded,
        branch,
        ...(sha ? { sha } : {}),
      }),
    });

    if (!putResp.ok) {
      const errText = await putResp.text();
      return { ok: false, message: `同步失敗（HTTP ${putResp.status}）：${errText.slice(0, 120)}` };
    }

    return { ok: true, message: `已成功將 ${tickers.length} 檔觀察股同步至 GitHub watchlist.json！` };
  } catch (err) {
    return { ok: false, message: `網路請求失敗：${err instanceof Error ? err.message : String(err)}` };
  }
}
