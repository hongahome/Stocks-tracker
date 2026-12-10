import React, { useEffect, useState } from 'react';
import { Cloud, Download, KeyRound, Moon, Sun, Upload, X } from 'lucide-react';
import { User } from 'firebase/auth';
import { GitHubSyncConfig, UserWarRoomState } from '../types/warroom';
import {
  exportStateAsJson,
  initDynamicFirebase,
  pullStateFromFirestore,
  pushStateToFirestore,
  signInEmailFirebase,
  signInWithGoogleFirebase,
  signOutFirebase,
  subscribeFirebaseAuth,
} from '../utils/storageAndSync';

interface SettingsBackupModalProps {
  open: boolean;
  onClose: () => void;
  state: UserWarRoomState;
  onUpdateState: (patch: Partial<UserWarRoomState>) => void;
  onImportFullState: (imported: UserWarRoomState) => void;
}

export const SettingsBackupModal: React.FC<SettingsBackupModalProps> = ({
  open,
  onClose,
  state,
  onUpdateState,
  onImportFullState,
}) => {
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [fbEmail, setFbEmail] = useState('');
  const [fbPassword, setFbPassword] = useState('');
  const [fbStatus, setFbStatus] = useState('');
  const [importError, setImportError] = useState('');
  const [ghForm, setGhForm] = useState<GitHubSyncConfig>(state.githubSync);
  const [fbConfigText, setFbConfigText] = useState(state.firebaseConfigJson);

  useEffect(() => {
    if (!state.firebaseConfigJson.trim()) return;
    const init = initDynamicFirebase(state.firebaseConfigJson);
    if (!init.ok || !init.auth) return;
    const unsub = subscribeFirebaseAuth(init.auth, (user) => setFbUser(user));
    return () => unsub();
  }, [state.firebaseConfigJson]);

  if (!open) return null;

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportError('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as UserWarRoomState;
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.holdings)) {
        setImportError('備份檔格式不符，請確認是否為本系統匯出的 JSON 檔。');
        return;
      }
      onImportFullState(parsed);
      setImportError('已成功還原個人備份資料！');
    } catch (err) {
      setImportError(`匯入失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleSaveGitHub = () => {
    onUpdateState({ githubSync: ghForm });
    setFbStatus('已儲存 GitHub 同步設定於本機瀏覽器。');
  };

  const handleConnectFirebase = () => {
    const res = initDynamicFirebase(fbConfigText);
    if (!res.ok) {
      setFbStatus(res.error || '初始化失敗');
      return;
    }
    onUpdateState({ firebaseConfigJson: fbConfigText });
    setFbStatus('Firebase Config 驗證成功！請選擇 Google 或 Email 登入。');
  };

  const handleGoogleLogin = async () => {
    const res = initDynamicFirebase(fbConfigText);
    if (!res.ok || !res.auth) {
      setFbStatus(res.error || '請先貼上有效的 Firebase Config');
      return;
    }
    try {
      const u = await signInWithGoogleFirebase(res.auth);
      setFbUser(u);
      setFbStatus(`已登入：${u.email || u.uid}`);
    } catch (err) {
      setFbStatus(`Google 登入失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleEmailAuth = async (register: boolean) => {
    const res = initDynamicFirebase(fbConfigText);
    if (!res.ok || !res.auth) {
      setFbStatus(res.error || '請先貼上有效的 Firebase Config');
      return;
    }
    try {
      const u = await signInEmailFirebase(res.auth, fbEmail, fbPassword, register);
      setFbUser(u);
      setFbStatus(`已登入：${u.email || u.uid}`);
    } catch (err) {
      setFbStatus(`Email 認證失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handlePushCloud = async () => {
    const res = initDynamicFirebase(fbConfigText);
    if (!res.ok || !res.db || !fbUser) return;
    try {
      await pushStateToFirestore(res.db, fbUser.uid, state);
      setFbStatus('已將個人持股、研究與復盤資料安全上傳至您的 Firestore！');
    } catch (err) {
      setFbStatus(`上傳失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handlePullCloud = async () => {
    const res = initDynamicFirebase(fbConfigText);
    if (!res.ok || !res.db || !fbUser) return;
    try {
      const remote = await pullStateFromFirestore(res.db, fbUser.uid);
      if (!remote) {
        setFbStatus('雲端尚無您的備份資料。');
        return;
      }
      onImportFullState({ ...remote, githubSync: state.githubSync, firebaseConfigJson: fbConfigText });
      setFbStatus('已從您的 Firestore 還原最新個人狀態！');
    } catch (err) {
      setFbStatus(`拉取失敗：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            個人資料隱私保護、備份與跨裝置同步設定
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 rounded-lg"
            aria-label="關閉設定視窗"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-6 max-h-[82vh] overflow-y-auto text-xs">
          {/* 1. 外觀主題與帳戶淨值 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-lg border border-slate-200 dark:border-slate-800">
            <div>
              <div className="font-semibold text-slate-800 dark:text-slate-200 mb-2">介面主題切換</div>
              <button
                type="button"
                onClick={() => onUpdateState({ theme: state.theme === 'dark' ? 'light' : 'dark' })}
                className="inline-flex items-center gap-2 px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {state.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                {state.theme === 'dark' ? '切換為淺色模式' : '切換為深色戰情室'}
              </button>
            </div>
            <div>
              <div className="font-semibold text-slate-800 dark:text-slate-200 mb-2">
                交易總淨值 E（僅存本機與個人雲端）
              </div>
              <input
                type="number"
                value={state.accountEquity || ''}
                onChange={(e) => onUpdateState({ accountEquity: Number(e.target.value) || 0 })}
                placeholder="輸入帳戶淨值 (NT$)"
                className="w-full px-3 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
            </div>
          </div>

          {/* 2. 本機 JSON 備份還原 */}
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
              本機 localStorage 備份／還原（個人資料絕不寫死在公開專案）
            </div>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => exportStateAsJson(state)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg font-medium"
              >
                <Download className="w-3.5 h-3.5" /> 匯出 JSON 備份
              </button>
              <label className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800 font-medium">
                <Upload className="w-3.5 h-3.5" /> 匯入 JSON 還原
                <input type="file" accept="application/json" onChange={handleImportFile} className="hidden" />
              </label>
            </div>
            {importError && <p className="text-slate-700 dark:text-slate-300 font-medium">{importError}</p>}
          </div>

          {/* 3. GitHub watchlist.json 一鍵同步設定 */}
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-1.5 font-semibold text-sm text-slate-900 dark:text-slate-100">
              <KeyRound className="w-4 h-4" /> GitHub Repo 觀察名單同步設定（選填）
            </div>
            <p className="text-slate-500">
              填入個人 Fine-grained PAT（僅需單一 Repo 的 Contents 讀寫權限，只存於此瀏覽器本機），即可在觀察名單頁一鍵更新 watchlist.json。
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input
                type="text"
                placeholder="GitHub Owner (帳號)"
                value={ghForm.owner}
                onChange={(e) => setGhForm({ ...ghForm, owner: e.target.value })}
                className="px-2.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
              <input
                type="text"
                placeholder="Repository 名稱"
                value={ghForm.repo}
                onChange={(e) => setGhForm({ ...ghForm, repo: e.target.value })}
                className="px-2.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
              <input
                type="text"
                placeholder="分支 (預設 main)"
                value={ghForm.branch}
                onChange={(e) => setGhForm({ ...ghForm, branch: e.target.value })}
                className="px-2.5 py-2 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="password"
                placeholder="GitHub Fine-grained PAT Token"
                value={ghForm.token}
                onChange={(e) => setGhForm({ ...ghForm, token: e.target.value })}
                className="flex-1 px-2.5 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
              <button
                type="button"
                onClick={handleSaveGitHub}
                className="px-3.5 py-2 border border-slate-200 dark:border-slate-700 rounded-lg font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                儲存設定
              </button>
            </div>
          </div>

          {/* 4. 個人 Firebase 跨裝置同步 */}
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-1.5 font-semibold text-sm text-slate-900 dark:text-slate-100">
              <Cloud className="w-4 h-4" /> 個人 Firebase 跨裝置同步與登入保護（選填）
            </div>
            <textarea
              rows={4}
              value={fbConfigText}
              onChange={(e) => setFbConfigText(e.target.value)}
              placeholder='貼上您的 Firebase Config JSON，例如：{"apiKey":"...","authDomain":"...","projectId":"..."}'
              className="w-full px-3 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
            />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleConnectFirebase}
                className="px-3 py-1.5 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg font-medium"
              >
                載入 Firebase 設定
              </button>
              <button
                type="button"
                onClick={handleGoogleLogin}
                className="px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg font-medium"
              >
                Google 登入
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <input
                type="email"
                placeholder="Email"
                value={fbEmail}
                onChange={(e) => setFbEmail(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
              />
              <input
                type="password"
                placeholder="密碼"
                value={fbPassword}
                onChange={(e) => setFbPassword(e.target.value)}
                className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded"
              />
              <button
                type="button"
                onClick={() => handleEmailAuth(false)}
                className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded"
              >
                Email 登入
              </button>
              <button
                type="button"
                onClick={() => handleEmailAuth(true)}
                className="px-2.5 py-1.5 border border-slate-200 dark:border-slate-700 rounded"
              >
                註冊新帳號
              </button>
            </div>

            {fbUser && (
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                <span>已登入：{fbUser.email || fbUser.uid}</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handlePushCloud}
                    className="px-2.5 py-1 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded"
                  >
                    上傳同步至雲端
                  </button>
                  <button
                    type="button"
                    onClick={handlePullCloud}
                    className="px-2.5 py-1 border border-slate-300 dark:border-slate-700 rounded"
                  >
                    從雲端還原
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = initDynamicFirebase(fbConfigText);
                      if (res.auth) await signOutFirebase(res.auth);
                      setFbUser(null);
                    }}
                    className="px-2.5 py-1 text-red-600"
                  >
                    登出
                  </button>
                </div>
              </div>
            )}

            {fbStatus && <p className="text-slate-700 dark:text-slate-300 font-medium">{fbStatus}</p>}
          </div>
        </div>
      </div>
    </div>
  );
};
