import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#F6F9FC] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-[#E2EAF4] rounded-xl p-8">
            <div className="flex items-center gap-3 text-[#0B1F3A] mb-3">
              <AlertTriangle className="w-5 h-5 text-[#DC2626] shrink-0" />
              <h1 className="text-xl font-bold">Something went wrong</h1>
            </div>
            <p className="text-sm text-[#5A7496] leading-relaxed mb-6 break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1D63ED] hover:bg-[#1249BD] text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Application
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
