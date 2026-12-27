import React, { useEffect, useState } from 'react';
import { Cloud, Download, KeyRound, LogOut, Moon, RefreshCw, Sun, Upload, X } from 'lucide-react';
import { User } from 'firebase/auth';
import { FIRESTORE_PROJECT_ID, FIRESTORE_UPGRADE_URL } from '../firebase';
import { GitHubSyncConfig, UserWarRoomState } from '../types/warroom';
import { FullBackupExportSummary, exportStateAsJson } from '../utils/storageAndSync';

interface SettingsBackupModalProps {
  open: boolean;
  onClose: () => void;
  state: UserWarRoomState;
  fbUser: User | null;
  authBusy: boolean;
  exportBusy?: boolean;
  cloudSyncStatus: string;
  cloudQuotaFallback: boolean;
  onSignInGoogle: () => Promise<void>;
  onSignOutGoogle: () => Promise<void>;
  onManualPullCloud: () => Promise<void>;
  onManualPushCloud: () => Promise<void>;
  onExportFullBackup?: () => Promise<FullBackupExportSummary | null>;
  onUpdateCapital: (totalCapital: number) => void;
  onToggleTheme: () => void;
  onUpdateGitHubSync: (gh: GitHubSyncConfig) => void;
  onImportFullState: (imported: UserWarRoomState) => void;
}

export const SettingsBackupModal: React.FC<SettingsBackupModalProps> = ({
  open,
  onClose,
  state,
  fbUser,
  authBusy,
  exportBusy = false,
  cloudSyncStatus,
  cloudQuotaFallback,
  onSignInGoogle,
  onSignOutGoogle,
  onManualPullCloud,
  onManualPushCloud,
  onExportFullBackup,
  onUpdateCapital,
  onToggleTheme,
  onUpdateGitHubSync,
  onImportFullState,
}) => {
  const [statusMsg, setStatusMsg] = useState('');
  const [importError, setImportError] = useState('');
  const [ghForm, setGhForm] = useState<GitHubSyncConfig>(state.githubSync);
  const [capitalDraft, setCapitalDraft] = useState<string>(
    String(state.discipline.totalCapital || state.accountEquity || ''),
  );

  useEffect(() => {
    setGhForm(state.githubSync);
  }, [state.githubSync]);

  useEffect(() => {
    const val = state.discipline.totalCapital || state.accountEquity || 0;
    setCapitalDraft(val > 0 ? String(val) : '');
  }, [state.discipline.totalCapital, state.accountEquity]);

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
    onUpdateGitHubSync(ghForm);
    setStatusMsg('已儲存 GitHub 同步設定於本機瀏覽器。');
  };

  const handleCapitalCommit = () => {
    const val = Math.max(0, Number(capitalDraft) || 0);
    if (val !== state.discipline.totalCapital) {
      onUpdateCapital(val);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
      <div className="w-full max-w-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            帳號同步、隱私與備份設定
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
          {/* 1. Firebase Google 登入與跨裝置同步 */}
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-sm text-slate-900 dark:text-slate-100">
                <Cloud className="w-4 h-4" /> Firebase Google 登入與 Firestore 跨裝置同步
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                {FIRESTORE_PROJECT_ID}
              </span>
            </div>
            <p className="text-slate-500 leading-relaxed">
              總資金、持股大綱卡、進場日與 Day X/11 天數、20 筆實驗紀錄僅儲存在您的個人 Firestore 空間（安全規則嚴格限制本人 Google uid 讀寫）。若 Firestore 額度超限，系統會自動退回本機儲存。
            </p>

            {cloudQuotaFallback && (
              <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 space-y-1">
                <div>Firestore 免費方案每日額度已達上限（太平洋時間午夜重置），目前已切換為本機儲存。</div>
                <a
                  href={FIRESTORE_UPGRADE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block font-semibold underline underline-offset-2"
                >
                  前往 Firebase Console 查看額度與方案
                </a>
              </div>
            )}

            {fbUser ? (
              <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    已登入：{fbUser.email || fbUser.uid}
                  </div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {cloudSyncStatus || '已啟用跨裝置同步'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onExportFullBackup && (
                    <button
                      type="button"
                      disabled={exportBusy}
                      onClick={async () => {
                        setStatusMsg('');
                        const summary = await onExportFullBackup();
                        if (summary) {
                          setStatusMsg(
                            `已下載 ${summary.fileName}（來源狀態：${summary.cloudFetchStatus}｜持倉大綱卡 ${summary.counts.blueprintCards} 筆、舊持倉 ${summary.counts.legacyHoldings} 筆、實驗紀錄 ${summary.counts.experimentTrades} 筆、研究筆記 ${summary.counts.researchNotes} 筆、日誌 ${summary.counts.journalEntries} 筆、劇本 ${summary.counts.scenarios} 筆、語錄 ${summary.counts.totalQuotes} 筆、觀察名單 ${summary.counts.watchlist} 檔）。`,
                          );
                        }
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-emerald-600 text-white rounded-lg font-medium hover:bg-emerald-700 disabled:opacity-50"
                    >
                      <Download className="w-3 h-3" /> {exportBusy ? '匯出中...' : '匯出備份'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={async () => {
                      setStatusMsg('');
                      await onManualPullCloud();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 rounded-lg font-medium hover:bg-slate-50 dark:hover:bg-slate-800"
                  >
                    <RefreshCw className="w-3 h-3" /> 重新從雲端載入
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      setStatusMsg('');
                      await onManualPushCloud();
                    }}
                    className="px-2.5 py-1.5 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg font-medium"
                  >
                    立即同步至雲端
                  </button>
                  <button
                    type="button"
                    onClick={onSignOutGoogle}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg font-medium"
                  >
                    <LogOut className="w-3 h-3" /> 登出
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={authBusy}
                onClick={onSignInGoogle}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded-lg font-semibold hover:opacity-90 disabled:opacity-50"
              >
                <Cloud className="w-3.5 h-3.5" />
                {authBusy ? '登入中...' : '使用 Google 帳號登入'}
              </button>
            )}

            {statusMsg && <p className="text-slate-700 dark:text-slate-300 font-medium">{statusMsg}</p>}
          </div>

          {/* 2. 外觀主題與帳戶淨值 */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-lg border border-slate-200 dark:border-slate-800">
            <div>
              <div className="font-semibold text-slate-800 dark:text-slate-200 mb-2">介面主題切換</div>
              <button
                type="button"
                onClick={onToggleTheme}
                className="inline-flex items-center gap-2 px-3 py-2 border border-slate-200 dark:border-slate-700 rounded-lg"
              >
                {state.theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
                {state.theme === 'dark' ? '切換為淺色模式' : '切換為深色戰情室'}
              </button>
            </div>
            <div>
              <div className="font-semibold text-slate-800 dark:text-slate-200 mb-2">
                交易總資金 (NT$，離焦即自動同步)
              </div>
              <input
                type="number"
                value={capitalDraft}
                onChange={(e) => setCapitalDraft(e.target.value)}
                onBlur={handleCapitalCommit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCapitalCommit();
                }}
                placeholder="輸入帳戶總資金 (NT$)"
                className="w-full px-3 py-2 font-mono border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 rounded-lg"
              />
            </div>
          </div>

          {/* 3. 本機 JSON 備份還原 */}
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
              本機 JSON 備份／還原（個人資料絕不寫入公開 GitHub）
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

          {/* 4. GitHub watchlist.json 一鍵同步設定 */}
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center gap-1.5 font-semibold text-sm text-slate-900 dark:text-slate-100">
              <KeyRound className="w-4 h-4" /> GitHub Repo 觀察名單同步設定（選填）
            </div>
            <p className="text-slate-500">
              填入個人 Fine-grained PAT（僅需單一 Repo 的 Contents 讀寫權限，只存於此瀏覽器本機，不寫入 Firestore），即可在自選研究頁一鍵更新 watchlist.json。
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
        </div>
      </div>
    </div>
  );
};
