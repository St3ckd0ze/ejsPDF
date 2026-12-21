import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Bot,
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  KeyRound,
  Loader2,
  PenTool,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Sliders,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import clsx from 'clsx';
import type { AiProvider, AppSettings, SplashStyle } from '../types/accounting';
import type { AppUpdateState } from '../types/updater';
import {
  hasAccountingDesktopApi,
  listAvailableAiModels,
  pickOutputDirRoot,
  pickSignaturePng,
  pickWorkspaceRootDir,
  removeSignaturePng,
  testAiConnection,
  updateAppSettings,
} from '../services/accountingBridge';
import { openFolderInExplorer } from '../services/fileSystemBridge';
import { useToast } from '../components/common/ToastContext';

interface SettingsViewProps {
  settings: AppSettings;
  onSettingsUpdated: (next: AppSettings) => Promise<void>;
  onDirtyChange?: (dirty: boolean) => void;
  updateState: AppUpdateState;
  onCheckUpdates: () => Promise<void>;
  onDownloadUpdate: () => Promise<void>;
  onInstallUpdate: () => Promise<void>;
  onOpenReleasePage: () => Promise<void>;
}

export interface SettingsViewHandle {
  saveSettings: () => Promise<boolean>;
  resetForm: () => void;
}

const SETTINGS_DRAFT_KEY = 'ejspdf-settings-draft';

interface SettingsDraft {
  fullName: string;
  address: string;
  iban: string;
  bic: string;
  rootDir: string;
  outputDirRoot: string;
  outBaab: string;
  outBavo: string;
  outQuittung: string;
  provider: AiProvider;
  model: string;
  stampOnQuittung: boolean;
  autoRenameDoneFiles: boolean;
  splashStyle?: SplashStyle;
}

function readSettingsDraft(): Partial<SettingsDraft> | null {
  try {
    const raw = sessionStorage.getItem(SETTINGS_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Partial<SettingsDraft>) : null;
  } catch {
    return null;
  }
}

function writeSettingsDraft(draft: SettingsDraft): void {
  try {
    sessionStorage.setItem(SETTINGS_DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Ignore storage quota errors
  }
}

function clearSettingsDraft(): void {
  try {
    sessionStorage.removeItem(SETTINGS_DRAFT_KEY);
  } catch {
    // Ignore storage errors
  }
}

export const SettingsView = forwardRef<SettingsViewHandle, SettingsViewProps>(
  function SettingsView(
    {
      settings,
      onSettingsUpdated,
      onDirtyChange,
      updateState,
      onCheckUpdates,
      onDownloadUpdate,
      onInstallUpdate,
      onOpenReleasePage,
    },
    ref,
  ) {
  const toast = useToast();
  const [initialDraft] = useState<Partial<SettingsDraft> | null>(() => readSettingsDraft());
  const prevSettingsRef = useRef(settings);

  const [fullName, setFullName] = useState(
    () => initialDraft?.fullName ?? settings.profile.fullName,
  );
  const [address, setAddress] = useState(
    () => initialDraft?.address ?? settings.profile.address,
  );
  const [iban, setIban] = useState(() => initialDraft?.iban ?? settings.profile.iban);
  const [bic, setBic] = useState(() => initialDraft?.bic ?? settings.profile.bic);

  const [rootDir, setRootDir] = useState(() => initialDraft?.rootDir ?? settings.rootDir);
  const [outputDirRoot, setOutputDirRoot] = useState(
    () => initialDraft?.outputDirRoot ?? settings.outputDirRoot,
  );
  const [outBaab, setOutBaab] = useState(
    () => initialDraft?.outBaab ?? settings.outputFolders.baab,
  );
  const [outBavo, setOutBavo] = useState(
    () => initialDraft?.outBavo ?? settings.outputFolders.bavo,
  );
  const [outQuittung, setOutQuittung] = useState(
    () => initialDraft?.outQuittung ?? settings.outputFolders.quittung,
  );

  const [provider, setProvider] = useState<AiProvider>(
    () => initialDraft?.provider ?? settings.ai.provider,
  );
  const [model, setModel] = useState(() => initialDraft?.model ?? settings.ai.model);
  const [apiKeyInput, setApiKeyInput] = useState('');

  const [stampOnQuittung, setStampOnQuittung] = useState(
    () => initialDraft?.stampOnQuittung ?? settings.behavior.stampOnQuittung,
  );
  const [autoRenameDoneFiles, setAutoRenameDoneFiles] = useState(
    () => initialDraft?.autoRenameDoneFiles ?? settings.behavior.autoRenameDoneFiles,
  );
  const [splashStyle, setSplashStyle] = useState<SplashStyle>(
    () => initialDraft?.splashStyle ?? settings.behavior.splashStyle ?? 'riot-split',
  );

  const [saving, setSaving] = useState(false);
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);
  const [errorFeedback, setErrorFeedback] = useState<string | null>(null);

  const [testingAi, setTestingAi] = useState(false);
  const [aiTestResult, setAiTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [loadingModels, setLoadingModels] = useState(false);
  const [availableModels, setAvailableModels] = useState<string[]>([]);
  const [modelsMessage, setModelsMessage] = useState<string | null>(null);

  const resetForm = useCallback(() => {
    clearSettingsDraft();
    setFullName(settings.profile.fullName);
    setAddress(settings.profile.address);
    setIban(settings.profile.iban);
    setBic(settings.profile.bic);
    setRootDir(settings.rootDir);
    setOutputDirRoot(settings.outputDirRoot);
    setOutBaab(settings.outputFolders.baab);
    setOutBavo(settings.outputFolders.bavo);
    setOutQuittung(settings.outputFolders.quittung);
    setProvider(settings.ai.provider);
    setModel(settings.ai.model);
    setApiKeyInput('');
    setStampOnQuittung(settings.behavior.stampOnQuittung);
    setAutoRenameDoneFiles(settings.behavior.autoRenameDoneFiles);
    setSplashStyle(settings.behavior.splashStyle ?? 'riot-split');
    setSaveFeedback(null);
    setErrorFeedback(null);
  }, [settings]);

  // Synchronisiere nur unveränderte Felder bei externen Updates (z. B. Unterschrift-Upload),
  // damit ungespeicherte Eingaben (Name, IBAN usw.) niemals gelöscht werden.
  useEffect(() => {
    const prev = prevSettingsRef.current;
    if (prev === settings) return;

    setFullName((cur) => (cur === prev.profile.fullName ? settings.profile.fullName : cur));
    setAddress((cur) => (cur === prev.profile.address ? settings.profile.address : cur));
    setIban((cur) => (cur === prev.profile.iban ? settings.profile.iban : cur));
    setBic((cur) => (cur === prev.profile.bic ? settings.profile.bic : cur));
    setRootDir((cur) => (cur === prev.rootDir ? settings.rootDir : cur));
    setOutputDirRoot((cur) => (cur === prev.outputDirRoot ? settings.outputDirRoot : cur));
    setOutBaab((cur) => (cur === prev.outputFolders.baab ? settings.outputFolders.baab : cur));
    setOutBavo((cur) => (cur === prev.outputFolders.bavo ? settings.outputFolders.bavo : cur));
    setOutQuittung((cur) =>
      cur === prev.outputFolders.quittung ? settings.outputFolders.quittung : cur,
    );
    setProvider((cur) => (cur === prev.ai.provider ? settings.ai.provider : cur));
    setModel((cur) => (cur === prev.ai.model ? settings.ai.model : cur));
    setStampOnQuittung((cur) =>
      cur === prev.behavior.stampOnQuittung ? settings.behavior.stampOnQuittung : cur,
    );
    setAutoRenameDoneFiles((cur) =>
      cur === prev.behavior.autoRenameDoneFiles ? settings.behavior.autoRenameDoneFiles : cur,
    );
    const prevSplash = prev.behavior.splashStyle ?? 'riot-split';
    const nextSplash = settings.behavior.splashStyle ?? 'riot-split';
    setSplashStyle((cur) => (cur === prevSplash ? nextSplash : cur));

    prevSettingsRef.current = settings;
  }, [settings]);

  const isDirty = useMemo(
    () =>
      fullName !== settings.profile.fullName ||
      address !== settings.profile.address ||
      iban !== settings.profile.iban ||
      bic !== settings.profile.bic ||
      rootDir !== settings.rootDir ||
      outputDirRoot !== settings.outputDirRoot ||
      outBaab !== settings.outputFolders.baab ||
      outBavo !== settings.outputFolders.bavo ||
      outQuittung !== settings.outputFolders.quittung ||
      provider !== settings.ai.provider ||
      model !== settings.ai.model ||
      apiKeyInput.trim().length > 0 ||
      stampOnQuittung !== settings.behavior.stampOnQuittung ||
      autoRenameDoneFiles !== settings.behavior.autoRenameDoneFiles ||
      splashStyle !== (settings.behavior.splashStyle ?? 'riot-split'),
    [
      address,
      apiKeyInput,
      autoRenameDoneFiles,
      bic,
      fullName,
      iban,
      model,
      outBaab,
      outBavo,
      outQuittung,
      outputDirRoot,
      provider,
      rootDir,
      settings,
      splashStyle,
      stampOnQuittung,
    ],
  );

  useEffect(() => {
    onDirtyChange?.(isDirty);
    return () => {
      onDirtyChange?.(false);
    };
  }, [isDirty, onDirtyChange]);

  useEffect(() => {
    if (isDirty) {
      writeSettingsDraft({
        fullName,
        address,
        iban,
        bic,
        rootDir,
        outputDirRoot,
        outBaab,
        outBavo,
        outQuittung,
        provider,
        model,
        stampOnQuittung,
        autoRenameDoneFiles,
        splashStyle,
      });
    } else {
      clearSettingsDraft();
    }
  }, [
    address,
    autoRenameDoneFiles,
    bic,
    fullName,
    iban,
    isDirty,
    model,
    outBaab,
    outBavo,
    outQuittung,
    outputDirRoot,
    provider,
    rootDir,
    splashStyle,
    stampOnQuittung,
    toast,
  ]);

  const isDesktop = hasAccountingDesktopApi();

  const saveSettings = useCallback(async (): Promise<boolean> => {
    if (!isDesktop) return false;
    setSaving(true);
    setSaveFeedback(null);
    setErrorFeedback(null);

    try {
      const updated = await updateAppSettings({
        rootDir,
        outputDirRoot,
        outputFolders: {
          baab: outBaab,
          bavo: outBavo,
          quittung: outQuittung,
        },
        profile: {
          fullName,
          address,
          iban,
          bic,
        },
        ai: {
          provider,
          model,
          ...(apiKeyInput.trim() ? { apiKey: apiKeyInput.trim() } : {}),
        },
        behavior: {
          stampOnQuittung,
          autoRenameDoneFiles,
          splashStyle,
        },
      });
      clearSettingsDraft();
      prevSettingsRef.current = updated;
      setApiKeyInput('');
      await onSettingsUpdated(updated);
      setSaveFeedback('Einstellungen wurden lokal gespeichert.');
      toast.success('Einstellungen wurden lokal gespeichert.');
      return true;
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Einstellungen konnten nicht gespeichert werden.';
      setErrorFeedback(msg);
      toast.error(msg);
      return false;
    } finally {
      setSaving(false);
    }
  }, [
    address,
    apiKeyInput,
    autoRenameDoneFiles,
    bic,
    fullName,
    iban,
    isDesktop,
    model,
    onSettingsUpdated,
    outBaab,
    outBavo,
    outQuittung,
    outputDirRoot,
    provider,
    rootDir,
    splashStyle,
    stampOnQuittung,
    toast,
  ]);

  useImperativeHandle(
    ref,
    () => ({
      saveSettings,
      resetForm,
    }),
    [resetForm, saveSettings],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (isDirty && isDesktop && !saving) {
          void saveSettings();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDesktop, isDirty, saveSettings, saving]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveSettings();
  };

  const handlePickRoot = async () => {
    const picked = await pickWorkspaceRootDir();
    if (picked) setRootDir(picked);
  };

  const handlePickOutputRoot = async () => {
    const picked = await pickOutputDirRoot();
    if (picked) setOutputDirRoot(picked);
  };

  const handlePickSignature = async () => {
    setErrorFeedback(null);
    try {
      const updated = await pickSignaturePng();
      if (updated) {
        await onSettingsUpdated(updated);
        setSaveFeedback('Unterschrift-PNG gespeichert.');
        toast.success('Unterschrift-PNG gespeichert.');
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unterschrift konnte nicht geladen werden.';
      setErrorFeedback(msg);
      toast.error(msg);
    }
  };

  const handleRemoveSignature = async () => {
    const updated = await removeSignaturePng();
    await onSettingsUpdated(updated);
    setSaveFeedback('Unterschrift wurde entfernt.');
    toast.info('Unterschrift wurde entfernt.');
  };

  const handleClearApiKey = async () => {
    const updated = await updateAppSettings({ ai: { clearApiKey: true } });
    await onSettingsUpdated(updated);
    setApiKeyInput('');
    setAiTestResult(null);
    setSaveFeedback('Gespeicherter API-Key wurde entfernt.');
    toast.info('Gespeicherter API-Key wurde entfernt.');
  };

  const handleTestAi = async () => {
    setTestingAi(true);
    setAiTestResult(null);
    try {
      const res = await testAiConnection(provider, model, apiKeyInput.trim() || undefined);
      setAiTestResult(res);
    } catch (err) {
      setAiTestResult({
        ok: false,
        message: err instanceof Error ? err.message : 'Test fehlgeschlagen.',
      });
    } finally {
      setTestingAi(false);
    }
  };

  const handleLoadModels = async () => {
    setLoadingModels(true);
    setModelsMessage(null);
    try {
      const res = await listAvailableAiModels(provider, apiKeyInput.trim() || undefined);
      setAvailableModels(res.models);
      setModelsMessage(res.message ?? null);
      if (res.ok && res.models.length > 0 && !res.models.includes(model.trim())) {
        setModel(res.models[0]);
      }
    } catch (err) {
      setModelsMessage(err instanceof Error ? err.message : 'Modelle konnten nicht geladen werden.');
    } finally {
      setLoadingModels(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="mx-auto max-w-4xl space-y-6 pb-8">
      <div className="sticky top-0 z-20 -mx-6 -mt-6 flex flex-wrap items-center justify-between gap-4 border-b border-slate-200/80 bg-slate-50/95 px-6 py-4 backdrop-blur-sm dark:border-slate-800/80 dark:bg-slate-950/95">
        <div>
          <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Einstellungen
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Werden lokal pro Gerät & Mitarbeiter gespeichert (keine Konflikte in Nextcloud).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isDirty && (
            <>
              <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                Ungespeicherte Änderungen
              </span>
              <button
                type="button"
                onClick={resetForm}
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Verwerfen</span>
              </button>
            </>
          )}
          <button
            type="submit"
            disabled={!isDesktop || saving}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-brand-700 disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
            <span>Einstellungen speichern</span>
          </button>
        </div>
      </div>

      {!isDesktop && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-200">
          Im Browser-Vorschaumodus können Einstellungen nicht dauerhaft auf die Festplatte
          geschrieben werden. Bitte nutze die Electron Desktop-App.
        </div>
      )}

      {saveFeedback && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{saveFeedback}</span>
        </div>
      )}

      {errorFeedback && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200">
          {errorFeedback}
        </div>
      )}

      {/* 1. Nutzerprofil & Unterschrift */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center gap-2.5 border-b border-slate-100 pb-3 dark:border-slate-800">
          <PenTool className="h-5 w-5 text-brand-600" />
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Nutzerprofil & Unterschrift
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Für BAAB- & BAVO-Deckblätter (Kirchengemeinde: {settings.profile.parishName} · Ort:{' '}
              {settings.profile.city})
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Vor- und Nachname (Empfänger/in)
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="z. B. Florian Korb"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Anschrift
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="Straße Nr., PLZ Ort"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              IBAN
            </label>
            <input
              type="text"
              value={iban}
              onChange={(e) => setIban(e.target.value)}
              placeholder="DE..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              BIC
            </label>
            <input
              type="text"
              value={bic}
              onChange={(e) => setBic(e.target.value)}
              placeholder="z. B. GENODED1DKD"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>
        </div>

        {/* Unterschrift PNG */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
          <div className="flex items-center gap-4">
            <div className="flex h-16 w-36 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-1.5">
              {settings.profile.signatureDataUrl ? (
                <img
                  src={settings.profile.signatureDataUrl}
                  alt="Hochgeladene Unterschrift"
                  className="max-h-full max-w-full object-contain"
                />
              ) : (
                <span className="text-[11px] text-slate-400">Kein PNG gewählt</span>
              )}
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Unterschrift (PNG mit transparentem Hintergrund)
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Wird auf dem Deckblatt und im Kostenstellen-Stempel auf Seite 1 jedes Belegs
                verwendet.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={!isDesktop}
              onClick={handlePickSignature}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Upload className="h-3.5 w-3.5" />
              <span>PNG hochladen...</span>
            </button>
            {settings.profile.signatureDataUrl && (
              <button
                type="button"
                onClick={handleRemoveSignature}
                className="rounded-xl p-2 text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
                title="Unterschrift entfernen"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </section>

      {/* 2. Ordner & Ausgabepfade */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center gap-2.5 border-b border-slate-100 pb-3 dark:border-slate-800">
          <FolderOpen className="h-5 w-5 text-brand-600" />
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Nextcloud-Ordner & Ausgabepfade
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Der Ausgabeordner wird beim Beleg-Scan automatisch ignoriert.
            </p>
          </div>
        </div>

        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Hauptordner (enthält Freizeiten/, Projekte/, Seminare/)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={rootDir}
                onChange={(e) => setRootDir(e.target.value)}
                placeholder="/Pfad/zu/Nextcloud/Abrechnung"
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <button
                type="button"
                disabled={!isDesktop || !rootDir.trim()}
                onClick={() => void openFolderInExplorer(rootDir.trim())}
                title="Hauptordner öffnen"
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <FolderOpen className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={!isDesktop}
                onClick={handlePickRoot}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Ordner wählen...
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Ausgabe-Basisordner (relativ zum Hauptordner oder absoluter Pfad)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={outputDirRoot}
                onChange={(e) => setOutputDirRoot(e.target.value)}
                className="flex-1 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <button
                type="button"
                disabled={!isDesktop || (!outputDirRoot.trim() && !rootDir.trim())}
                onClick={() => {
                  const trimmedOut = outputDirRoot.trim();
                  const isAbs = trimmedOut.startsWith('/') || /^[A-Za-z]:[\\/]/.test(trimmedOut);
                  const target = isAbs
                    ? trimmedOut
                    : rootDir.trim()
                      ? `${rootDir.trim().replace(/[\\/]+$/, '')}/${trimmedOut}`
                      : trimmedOut;
                  void openFolderInExplorer(target);
                }}
                title="Ausgabe-Ordner öffnen"
                className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                <FolderOpen className="h-4 w-4" />
              </button>
              <button
                type="button"
                disabled={!isDesktop}
                onClick={handlePickOutputRoot}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Ordner wählen...
              </button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Unterordner BAAB
              </label>
              <input
                type="text"
                value={outBaab}
                onChange={(e) => setOutBaab(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Unterordner BAVO
              </label>
              <input
                type="text"
                value={outBavo}
                onChange={(e) => setOutBavo(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Unterordner Quittungen
              </label>
              <input
                type="text"
                value={outQuittung}
                onChange={(e) => setOutQuittung(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 3. KI-Einstellungen */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center gap-2.5 border-b border-slate-100 pb-3 dark:border-slate-800">
          <Bot className="h-5 w-5 text-brand-600" />
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Cloud-KI Beleg-Auslesung
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              API-Key wird lokal über den System-Schlüsselbund verschlüsselt gespeichert. Ohne Key
              funktioniert der manuelle Review-Modus jederzeit offline.
            </p>
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
              KI-Anbieter
            </label>
            <select
              value={provider}
              onChange={(e) => {
                const next = e.target.value as AiProvider;
                setProvider(next);
                setAvailableModels([]);
                setModelsMessage(null);
                if (next === 'gemini' && model.startsWith('gpt')) setModel('gemini-3.5-flash-lite');
                if (next === 'openai' && model.startsWith('gemini')) setModel('gpt-4o-mini');
              }}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="gemini">Google Gemini (Vision + PDF nativ)</option>
              <option value="openai">OpenAI (GPT-4o / Vision)</option>
              <option value="disabled">Deaktiviert (nur manuell ausfüllen)</option>
            </select>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Modellname
              </label>
              <button
                type="button"
                disabled={!isDesktop || loadingModels || provider === 'disabled'}
                onClick={handleLoadModels}
                className="text-[11px] font-semibold text-brand-600 hover:underline disabled:opacity-40 dark:text-brand-400"
              >
                {loadingModels ? 'Lade Modelle...' : 'Verfügbare Modelle laden'}
              </button>
            </div>
            <input
              type="text"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              placeholder={provider === 'gemini' ? 'gemini-3.5-flash-lite' : 'gpt-4o-mini'}
              className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
            {availableModels.length > 0 && (
              <select
                value={availableModels.includes(model) ? model : ''}
                onChange={(e) => {
                  if (e.target.value) setModel(e.target.value);
                }}
                className="mt-1.5 w-full rounded-lg border border-brand-200 bg-brand-50/60 px-2.5 py-1.5 text-xs text-slate-800 dark:border-brand-900/60 dark:bg-brand-950/30 dark:text-slate-200"
              >
                <option value="">– Gefundenes Modell auswählen –</option>
                {availableModels.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            )}
            {modelsMessage && (
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{modelsMessage}</p>
            )}
            {provider === 'gemini' && (
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                Empfehlung: <code>gemini-3.5-flash-lite</code> (direkt in unter 1,5 s ohne 503-Stau
                wie bei <code>gemini-flash-latest</code>).
              </p>
            )}
          </div>
        </div>

        <div className="mt-4">
          <div className="mb-1 flex items-center justify-between">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
              API-Key
            </label>
            {settings.ai.hasApiKey && (
              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Key sicher hinterlegt (leer lassen zum Behalten)</span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                value={apiKeyInput}
                onChange={(e) => setApiKeyInput(e.target.value)}
                placeholder={
                  settings.ai.hasApiKey
                    ? '•••••••••••••••••••• (neuen Key zum Überschreiben eingeben)'
                    : 'API-Key eingeben...'
                }
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3.5 text-sm text-slate-900 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <button
              type="button"
              disabled={!isDesktop || testingAi}
              onClick={handleTestAi}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {testingAi && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>Verbindung testen</span>
            </button>

            {settings.ai.hasApiKey && (
              <button
                type="button"
                onClick={handleClearApiKey}
                className="rounded-xl border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-600 hover:bg-rose-50 dark:border-rose-900/60 dark:text-rose-400"
              >
                Key löschen
              </button>
            )}
          </div>

          {aiTestResult && (
            <div
              className={clsx(
                'mt-3 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-medium',
                aiTestResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                  : 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200',
              )}
            >
              {aiTestResult.ok ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <XCircle className="h-4 w-4 shrink-0" />
              )}
              <span>{aiTestResult.message}</span>
            </div>
          )}
        </div>
      </section>

      {/* 4. Verhalten */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex items-center gap-2.5 border-b border-slate-100 pb-3 dark:border-slate-800">
          <Sliders className="h-5 w-5 text-brand-600" />
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            Stempel- & Export-Verhalten
          </h3>
        </div>

        <div className="space-y-3">
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
            <input
              type="checkbox"
              checked={stampOnQuittung}
              onChange={(e) => setStampOnQuittung(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Kostenstelle & Unterschrift auch bei Quittungen drucken
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Wenn aktiv, erhalten auch die Einzelbelege in der Gesamt-Quittung auf Seite 1
                jeweils den Stempelkasten (Kostenstelle + Unterschrift).
              </p>
            </div>
          </label>

          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
            <input
              type="checkbox"
              checked={autoRenameDoneFiles}
              onChange={(e) => setAutoRenameDoneFiles(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
            />
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                Originaldateien nach Abrechnung automatisch umbenennen
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Abgerechnete Belege erhalten beim Export das Präfix{' '}
                <code>erledigt_&lt;Datum&gt;_&lt;Originalname&gt;</code> (die PDF-Inhalte bleiben
                unberührt).
              </p>
            </div>
          </label>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-slate-950/50">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Start-Animation (Transparenter Desktop-Launch)
            </p>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Wähle den Launch-Effekt beim Öffnen der App – beide schweben rahmenlos direkt über
              dem Desktop.
            </p>
            <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
              {(
                [
                  {
                    id: 'riot-split' as const,
                    title: 'Idee 1: Riot-Style Split',
                    desc: 'Logo ploppt auf, gleitet nach links und enthüllt „ejsPDF“ mit Leuchtlinie.',
                  },
                  {
                    id: 'kinetic-ring' as const,
                    title: 'Idee 2: Kinetic Ring',
                    desc: 'Schwebendes Emblem mit animiertem SVG-Leuchtring & Buchstaben-Reveal.',
                  },
                ] as const
              ).map((option) => {
                const selected = splashStyle === option.id;
                return (
                  <div
                    key={option.id}
                    className={clsx(
                      'flex flex-col justify-between gap-2.5 rounded-xl border p-3 transition-colors',
                      selected
                        ? 'border-brand-500 bg-brand-50/70 dark:border-brand-500 dark:bg-brand-950/40'
                        : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900',
                    )}
                  >
                    <label className="flex cursor-pointer items-start gap-2.5">
                      <input
                        type="radio"
                        name="splash-style"
                        value={option.id}
                        checked={selected}
                        onChange={() => setSplashStyle(option.id)}
                        className="mt-0.5 h-4 w-4 border-slate-300 text-brand-600 focus:ring-brand-500"
                      />
                      <div>
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          {option.title}
                        </p>
                        <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
                          {option.desc}
                        </p>
                      </div>
                    </label>
                    {window.ejsApi?.isElectron && (
                      <button
                        type="button"
                        onClick={() => void window.ejsApi?.previewSplash(option.id)}
                        className="self-start rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        Live testen
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 5. App-Version & Updates */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Download className="h-5 w-5 text-brand-600" />
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                App-Version &amp; Updates
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Installierte Version: <strong>ejsPDF v{updateState.currentVersion}</strong> · Modus:{' '}
                {updateState.canAutoUpdate
                  ? updateState.platform === 'darwin'
                    ? 'macOS (1-Klick-Auto-Update aktiv)'
                    : 'Windows Setup (1-Klick-Auto-Update aktiv)'
                  : updateState.isPortable
                    ? 'Windows Portable (ohne Auto-Installer)'
                    : updateState.platform === 'darwin'
                      ? 'macOS (GitHub Release-Check)'
                      : 'Entwicklungsmodus'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={!isDesktop || updateState.phase === 'checking' || updateState.phase === 'downloading'}
              onClick={() => void onCheckUpdates()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              {updateState.phase === 'checking' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>Nach Updates suchen</span>
            </button>

            {updateState.phase === 'available' && updateState.canAutoUpdate && (
              <button
                type="button"
                onClick={() => void onDownloadUpdate()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Update v{updateState.availableVersion} herunterladen</span>
              </button>
            )}

            {updateState.phase === 'available' && !updateState.canAutoUpdate && (
              <button
                type="button"
                onClick={() => void onOpenReleasePage()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-brand-700"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Release auf GitHub öffnen</span>
              </button>
            )}

            {updateState.phase === 'downloaded' && (
              <button
                type="button"
                onClick={() => void onInstallUpdate()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Jetzt neu starten &amp; installieren</span>
              </button>
            )}
          </div>
        </div>

        <div className="space-y-2 text-xs">
          {updateState.message && (
            <p
              className={clsx(
                'rounded-xl border px-3.5 py-2 font-medium',
                updateState.phase === 'error'
                  ? 'border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
                  : updateState.phase === 'available' || updateState.phase === 'downloaded'
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
                    : 'border-slate-200 bg-slate-50 text-slate-700 dark:border-slate-800 dark:bg-slate-950/50 dark:text-slate-300',
              )}
            >
              {updateState.message}
            </p>
          )}

          {updateState.phase === 'downloading' && (
            <div className="space-y-1">
              <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full bg-emerald-600 transition-all"
                  style={{ width: `${updateState.downloadProgress ?? 0}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Fortschritt: {updateState.downloadProgress ?? 0} %
              </p>
            </div>
          )}

          {!updateState.canAutoUpdate && updateState.isPackaged && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Hinweis: Vollautomatische In-App-Installation unter Windows nutzt das installierte
              Setup (<code>ejsPDF-Setup.exe</code>). Bei der portablen <code>.exe</code> oder auf
              macOS wird stattdessen das neue GitHub Release direkt geöffnet.
            </p>
          )}
        </div>
      </section>
    </form>
  );
});
