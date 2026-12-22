import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import clsx from 'clsx';

export type ToastTone = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  title?: string;
  message: string;
}

interface ToastContextValue {
  showToast: (
    message: string,
    tone?: ToastTone,
    options?: { title?: string; durationMs?: number },
  ) => void;
  success: (message: string, title?: string) => void;
  info: (message: string, title?: string) => void;
  warning: (message: string, title?: string) => void;
  error: (message: string, title?: string) => void;
  dismissToast: (id: string) => void;
}

const DEFAULT_NOOP_CONTEXT: ToastContextValue = {
  showToast: () => {},
  success: () => {},
  info: () => {},
  warning: () => {},
  error: () => {},
  dismissToast: () => {},
};

const ToastContext = createContext<ToastContextValue>(DEFAULT_NOOP_CONTEXT);

const MAX_TOASTS = 5;

const TONE_STYLES: Record<
  ToastTone,
  { container: string; iconClass: string; Icon: typeof Info }
> = {
  success: {
    container:
      'border-emerald-200 border-l-emerald-500 bg-white text-emerald-950 shadow-emerald-950/15 dark:border-emerald-800/80 dark:border-l-emerald-400 dark:bg-slate-900 dark:text-emerald-100',
    iconClass: 'text-emerald-600 dark:text-emerald-400',
    Icon: CheckCircle2,
  },
  info: {
    container:
      'border-sky-200 border-l-sky-500 bg-white text-slate-900 shadow-slate-950/15 dark:border-sky-800/80 dark:border-l-sky-400 dark:bg-slate-900 dark:text-slate-100',
    iconClass: 'text-sky-600 dark:text-sky-400',
    Icon: Info,
  },
  warning: {
    container:
      'border-amber-200 border-l-amber-500 bg-white text-amber-950 shadow-amber-950/15 dark:border-amber-800/80 dark:border-l-amber-400 dark:bg-slate-900 dark:text-amber-100',
    iconClass: 'text-amber-600 dark:text-amber-400',
    Icon: AlertTriangle,
  },
  error: {
    container:
      'border-rose-200 border-l-rose-500 bg-white text-rose-950 shadow-rose-950/15 dark:border-rose-800/80 dark:border-l-rose-400 dark:bg-slate-900 dark:text-rose-100',
    iconClass: 'text-rose-600 dark:text-rose-400',
    Icon: XCircle,
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const timersRef = useRef<Map<string, number>>(new Map());
  const counterRef = useRef(0);

  const dismissToast = useCallback((id: string) => {
    const timer = timersRef.current.get(id);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      timersRef.current.delete(id);
    }
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const showToast = useCallback(
    (
      message: string,
      tone: ToastTone = 'info',
      options?: { title?: string; durationMs?: number },
    ) => {
      const trimmed = message.trim();
      if (!trimmed) return;
      counterRef.current += 1;
      const id = `toast-${Date.now()}-${counterRef.current}`;
      const durationMs =
        options?.durationMs ?? (tone === 'error' || tone === 'warning' ? 8000 : 5500);

      setToasts((prev) => {
        const next = [...prev, { id, tone, title: options?.title, message: trimmed }];
        if (next.length > MAX_TOASTS) {
          const removed = next.shift();
          if (removed) {
            const oldTimer = timersRef.current.get(removed.id);
            if (oldTimer !== undefined) {
              window.clearTimeout(oldTimer);
              timersRef.current.delete(removed.id);
            }
          }
        }
        return next;
      });

      const timer = window.setTimeout(() => {
        dismissToast(id);
      }, durationMs);
      timersRef.current.set(id, timer);
    },
    [dismissToast],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const value = useMemo<ToastContextValue>(
    () => ({
      showToast,
      success: (message, title) => showToast(message, 'success', { title }),
      info: (message, title) => showToast(message, 'info', { title }),
      warning: (message, title) => showToast(message, 'warning', { title }),
      error: (message, title) => showToast(message, 'error', { title }),
      dismissToast,
    }),
    [dismissToast, showToast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {toasts.length > 0 && (
        <div
          className="pointer-events-none fixed bottom-5 right-5 z-[80] flex w-[calc(100vw-2.5rem)] max-w-lg flex-col gap-2.5"
          aria-live="polite"
        >
          {toasts.map((item) => {
            const style = TONE_STYLES[item.tone];
            const Icon = style.Icon;
            return (
              <div
                key={item.id}
                role={item.tone === 'error' ? 'alert' : 'status'}
                className={clsx(
                  'pointer-events-auto flex items-start gap-3 rounded-2xl border border-l-4 px-4 py-3.5 text-sm shadow-2xl backdrop-blur-sm transition-all',
                  style.container,
                )}
              >
                <Icon className={clsx('mt-0.5 h-5 w-5 shrink-0', style.iconClass)} />
                <div className="min-w-0 flex-1 space-y-0.5">
                  {item.title && <p className="font-bold leading-snug">{item.title}</p>}
                  <p className="break-words font-medium leading-relaxed">{item.message}</p>
                </div>
                <button
                  type="button"
                  onClick={() => dismissToast(item.id)}
                  aria-label="Hinweis schließen"
                  className="shrink-0 rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  return useContext(ToastContext);
}
