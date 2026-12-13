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
