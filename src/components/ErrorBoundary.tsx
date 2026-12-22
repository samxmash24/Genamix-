import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error.message || 'An unexpected rendering error occurred.' };
  }

  componentDidCatch(error: Error): void {
    console.error('Genamix UI Error:', error.message);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center p-6 bg-[#F8FAFC] dark:bg-[#070B14] text-slate-900 dark:text-slate-100">
          <div className="max-w-md w-full border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0C1222] rounded-xl p-8">
            <h1 className="text-xl font-semibold mb-2">Something interrupted this view</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-medium bg-[#1D4ED8] hover:bg-[#1E40AF] text-white rounded-lg transition-colors whitespace-nowrap"
            >
              Reload Genamix
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
