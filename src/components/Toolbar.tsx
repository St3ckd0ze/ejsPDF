import {
  ArrowDownAZ,
  ArrowUpAZ,
  Bookmark,
  CheckSquare,
  ChevronsDownUp,
  ChevronsUpDown,
  FilePlus2,
  FolderPlus,
  FolderTree,
  Image as ImageIcon,
  RefreshCw,
  Square,
  Trash2,
} from 'lucide-react';
import clsx from 'clsx';
import type { SortDirection, SortField } from '../types/models';

interface ToolbarProps {
  onPickDirectories: () => void;
  onPickFiles: () => void;
  onRescanFolders: () => void;
  canRescanFolders: boolean;
  isScanning: boolean;
  recursive: boolean;
  onToggleRecursive: () => void;
  includeImages: boolean;
  onToggleIncludeImages: () => void;
  createBookmarks: boolean;
  onToggleCreateBookmarks: () => void;
  sortField: SortField;
  sortDirection: SortDirection;
  onSortFieldChange: (field: SortField) => void;
  onToggleSortDirection: () => void;
  totalDocsCount: number;
  anyExpanded: boolean;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onToggleExpandAll: () => void;
  onClearList: () => void;
}

export function Toolbar({
  onPickDirectories,
  onPickFiles,
  onRescanFolders,
  canRescanFolders,
  isScanning,
  recursive,
  onToggleRecursive,
  includeImages,
  onToggleIncludeImages,
  createBookmarks,
  onToggleCreateBookmarks,
  sortField,
  sortDirection,
  onSortFieldChange,
  onToggleSortDirection,
  totalDocsCount,
  anyExpanded,
  onSelectAll,
  onDeselectAll,
  onToggleExpandAll,
  onClearList,
}: ToolbarProps) {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900">
      {/* Zeile 1: Import-Buttons + Scan-Schalter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onPickDirectories}
            disabled={isScanning}
            className="inline-flex items-center gap-2 rounded-xl bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-700 disabled:opacity-50"
          >
            <FolderPlus className="h-4 w-4" />
            <span>Ordner auswählen...</span>
          </button>

          <button
            type="button"
            onClick={onPickFiles}
            disabled={isScanning}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <FilePlus2 className="h-4 w-4" />
            <span>Dateien hinzufügen...</span>
          </button>

          {canRescanFolders && (
            <button
              type="button"
              onClick={onRescanFolders}
              disabled={isScanning}
              title="Bisher ausgewählte Ordner mit den aktuellen Filtern neu durchsuchen"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-700"
            >
              <RefreshCw className={clsx('h-3.5 w-3.5', isScanning && 'animate-spin')} />
              <span>Ordner neu scannen</span>
            </button>
          )}
        </div>

        {/* Schalter */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onToggleRecursive}
            aria-pressed={recursive}
            className={clsx(
              'inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors',
              recursive
                ? 'border-brand-300 bg-brand-50 text-brand-800 dark:border-brand-700 dark:bg-brand-950/60 dark:text-brand-200'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
            )}
          >
            <FolderTree className="h-3.5 w-3.5" />
            <span>Unterordner durchsuchen</span>
            <span
              className={clsx(
                'ml-1 rounded px-1.5 py-0.5 text-[10px] font-bold',
                recursive
                  ? 'bg-brand-600 text-white'
                  : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
              )}
            >
              {recursive ? 'AN' : 'AUS'}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleIncludeImages}
            aria-pressed={includeImages}
            className={clsx(
              'inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors',
              includeImages
                ? 'border-brand-300 bg-brand-50 text-brand-800 dark:border-brand-700 dark:bg-brand-950/60 dark:text-brand-200'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
            )}
          >
            <ImageIcon className="h-3.5 w-3.5" />
            <span>Bilder (JPG/PNG) als A4</span>
            <span
              className={clsx(
                'ml-1 rounded px-1.5 py-0.5 text-[10px] font-bold',
                includeImages
                  ? 'bg-brand-600 text-white'
                  : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
              )}
            >
              {includeImages ? 'AN' : 'AUS'}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleCreateBookmarks}
            aria-pressed={createBookmarks}
            className={clsx(
              'inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors',
              createBookmarks
                ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-200'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
            )}
          >
            <Bookmark className="h-3.5 w-3.5" />
            <span>Lesezeichen im PDF</span>
            <span
              className={clsx(
                'ml-1 rounded px-1.5 py-0.5 text-[10px] font-bold',
                createBookmarks
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300',
              )}
            >
              {createBookmarks ? 'AN' : 'AUS'}
            </span>
          </button>
        </div>
      </div>

      {/* Zeile 2: Sortierung & Massenaktionen (nur wenn Dokumente geladen sind) */}
      {totalDocsCount > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 dark:border-slate-800">
          {/* Sortierung */}
          <div className="flex flex-wrap items-center gap-2">
            <label
              htmlFor="sort-field-select"
              className="text-xs font-medium text-slate-500 dark:text-slate-400"
            >
              Sortierung:
            </label>
            <select
              id="sort-field-select"
              value={sortField}
              onChange={(e) => onSortFieldChange(e.target.value as SortField)}
              className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 focus:border-brand-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="name">Dateiname</option>
              <option value="date">Änderungsdatum</option>
              <option value="path">Ordnerstruktur / Pfad</option>
              <option value="manual">Manuelle Reihenfolge (Drag & Drop)</option>
            </select>

            {sortField !== 'manual' && (
              <button
                type="button"
                onClick={onToggleSortDirection}
                title={sortDirection === 'asc' ? 'Aufsteigend (klicken für absteigend)' : 'Absteigend (klicken für aufsteigend)'}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
              >
                {sortDirection === 'asc' ? (
                  <>
                    <ArrowUpAZ className="h-3.5 w-3.5" />
                    <span>Aufsteigend</span>
                  </>
                ) : (
                  <>
                    <ArrowDownAZ className="h-3.5 w-3.5" />
                    <span>Absteigend</span>
                  </>
                )}
              </button>
            )}
          </div>

          {/* Massenaktionen */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onSelectAll}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <CheckSquare className="h-3.5 w-3.5" />
              <span>Alle auswählen</span>
            </button>
            <button
              type="button"
              onClick={onDeselectAll}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Square className="h-3.5 w-3.5" />
              <span>Alle abwählen</span>
            </button>
            <button
              type="button"
              onClick={onToggleExpandAll}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {anyExpanded ? (
                <>
                  <ChevronsDownUp className="h-3.5 w-3.5" />
                  <span>Alle zuklappen</span>
                </>
              ) : (
                <>
                  <ChevronsUpDown className="h-3.5 w-3.5" />
                  <span>Alle aufklappen</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={onClearList}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Liste leeren</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
