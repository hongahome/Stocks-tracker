import React from 'react';
import { FIRESTORE_UPGRADE_URL } from '../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  isQuotaError: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      isQuotaError: false,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const msg = error?.message || '發生未預期的執行錯誤';
    const lower = msg.toLowerCase();
    const isQuotaError =
      lower.includes('resource-exhausted') ||
      lower.includes('quota exceeded') ||
      lower.includes('quota');
    return {
      hasError: true,
      errorMessage: msg,
      isQuotaError,
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('App ErrorBoundary caught:', error, info.componentStack);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950 p-6">
          <div className="max-w-lg w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h1 className="text-base font-bold text-slate-900 dark:text-slate-100">
              {this.state.isQuotaError
                ? 'Firebase 雲端資料庫額度已達每日上限'
                : '系統發生暫時性錯誤'}
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              {this.state.isQuotaError
                ? '您的 Firestore 免費方案每日讀寫額度已用盡（將於太平洋時間午夜重置），您可以重新整理以本機模式繼續操作，或前往 Firebase Console 升級方案。'
                : '本機儲存的個人紀錄仍安全保留，請重新整理頁面恢復正常運作。'}
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90"
              >
                重新整理頁面
              </button>
              {this.state.isQuotaError && (
                <a
                  href={FIRESTORE_UPGRADE_URL}
                  target="_blank"
                  rel="noreferrer"
                  className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  前往 Firebase Console 查看額度
                </a>
              )}
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
