import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  GoogleAuthProvider,
  User,
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { Firestore, doc, getDoc, getFirestore, setDoc } from 'firebase/firestore';
import { BUILTIN_BOSS_QUOTES } from '../constants/warroomRules';
import { GitHubSyncConfig, UserWarRoomState } from '../types/warroom';

const LOCAL_STORAGE_KEY = 'tw_warroom_private_state_v1';

export function getDefaultUserState(): UserWarRoomState {
  return {
    version: 1,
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
  };
}

export function loadLocalState(): UserWarRoomState {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return getDefaultUserState();
    const parsed = JSON.parse(raw) as Partial<UserWarRoomState>;
    const defaults = getDefaultUserState();
    return {
      ...defaults,
      ...parsed,
      quotes: parsed.quotes && parsed.quotes.length > 0 ? parsed.quotes : defaults.quotes,
      githubSync: { ...defaults.githubSync, ...(parsed.githubSync || {}) },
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

export function exportStateAsJson(state: UserWarRoomState): void {
  // 匯出備份時保留個人交易資料與自訂語錄，但不強迫含敏感 Token
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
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
      message: '請先於「備份與同步設定」填入 GitHub Owner、Repo 名稱與 Fine-grained PAT Token。',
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
    // 1. 取得現有 watchlist.json 的 SHA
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

// 動態使用者自帶 Firebase Client SDK 管理器 (不將個人 Config 寫死在公開專案中)
let dynamicApp: FirebaseApp | null = null;
let dynamicAuth: Auth | null = null;
let dynamicDb: Firestore | null = null;

export function initDynamicFirebase(configJson: string): {
  ok: boolean;
  auth?: Auth;
  db?: Firestore;
  error?: string;
} {
  if (!configJson.trim()) {
    return { ok: false, error: '尚未輸入個人 Firebase Config JSON' };
  }
  try {
    const parsed = JSON.parse(configJson) as Record<string, string>;
    if (!parsed.apiKey || !parsed.projectId) {
      return { ok: false, error: 'Firebase Config 缺少必要欄位 (apiKey / projectId)' };
    }
    const existing = getApps().find((a) => a.name === 'user-warroom');
    dynamicApp = existing ?? initializeApp(parsed, 'user-warroom');
    dynamicAuth = getAuth(dynamicApp);
    dynamicDb = getFirestore(dynamicApp);
    return { ok: true, auth: dynamicAuth, db: dynamicDb };
  } catch (err) {
    return { ok: false, error: `Firebase Config 格式錯誤：${err instanceof Error ? err.message : String(err)}` };
  }
}

export async function signInWithGoogleFirebase(auth: Auth): Promise<User> {
  const provider = new GoogleAuthProvider();
  const cred = await signInWithPopup(auth, provider);
  return cred.user;
}

export async function signInEmailFirebase(auth: Auth, email: string, password: string, register = false): Promise<User> {
  const cred = register
    ? await createUserWithEmailAndPassword(auth, email, password)
    : await signInWithEmailAndPassword(auth, email, password);
  return cred.user;
}

export async function signOutFirebase(auth: Auth): Promise<void> {
  await signOut(auth);
}

export function subscribeFirebaseAuth(auth: Auth, cb: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, cb);
}

export async function pushStateToFirestore(db: Firestore, uid: string, state: UserWarRoomState): Promise<void> {
  // 雲端同步排除 GitHub PAT 以確保額外安全
  const safeCopy: UserWarRoomState = {
    ...state,
    githubSync: { ...state.githubSync, token: '' },
  };
  await setDoc(doc(db, 'warroom_users', uid), {
    state: safeCopy,
    updatedAt: new Date().toISOString(),
  });
}

export async function pullStateFromFirestore(db: Firestore, uid: string): Promise<UserWarRoomState | null> {
  const snap = await getDoc(doc(db, 'warroom_users', uid));
  if (!snap.exists()) return null;
  const data = snap.data() as { state?: UserWarRoomState };
  return data.state ?? null;
}
