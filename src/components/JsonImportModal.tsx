import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileJson,
  Loader2,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { Voter } from '../types';
import { convertToBengaliNumbers } from '../lib/bengaliUtils';
import { useLockBodyScroll } from '../lib/useLockBodyScroll';
import { PdfImportSummary } from '../lib/pdfImporter/pdfImportService';
import {
  buildPreparedVillagesFromJsonGroups,
  ParsedJsonVillageGroup,
  parseVillageJsonFiles,
} from '../lib/villageJsonImport';

interface JsonImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingVillageNames: string[];
  onImportComplete: (
    villagesMap: Record<string, Voter[]>,
    summary: PdfImportSummary
  ) => Promise<void> | void;
  showToast?: (msg: string) => void;
}

export const JsonImportModal: React.FC<JsonImportModalProps> = ({
  isOpen,
  onClose,
  existingVillageNames,
  onImportComplete,
  showToast,
}) => {
  useLockBodyScroll(isOpen);

  const [groups, setGroups] = useState<ParsedJsonVillageGroup[]>([]);
  const [isReading, setIsReading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorText, setErrorText] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const handleFilesSelected = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorText(null);
    setIsReading(true);

    try {
      const files = Array.from(fileList);
      const payloads: Array<{ fileName: string; text: string }> = [];

      for (const file of files) {
        const text = await file.text();
        payloads.push({ fileName: file.name, text });
      }

      const parsed = parseVillageJsonFiles(payloads);
      if (parsed.length === 0) {
        setErrorText('নির্বাচিত JSON ফাইল থেকে কোনো ভোটার তথ্য পাওয়া যায়নি।');
        return;
      }

      setGroups((prev) => {
        const merged = [...prev];
        for (const nextGrp of parsed) {
          const idx = merged.findIndex((g) => g.name === nextGrp.name);
          if (idx >= 0) {
            const combined = parseVillageJsonFiles([
              {
                fileName: `${merged[idx].name}.json`,
                text: JSON.stringify([...merged[idx].voters, ...nextGrp.voters]),
              },
            ])[0];
            if (combined) {
              merged[idx] = {
                ...combined,
                id: merged[idx].id,
                wardNo: merged[idx].wardNo || nextGrp.wardNo,
                sourceFiles: Array.from(
                  new Set([...merged[idx].sourceFiles, ...nextGrp.sourceFiles])
                ),
              };
            }
          } else {
            merged.push(nextGrp);
          }
        }
        return merged;
      });
    } catch (err: any) {
      setErrorText(err?.message || 'JSON ফাইল পড়তে সমস্যা হয়েছে।');
    } finally {
      setIsReading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleUpdateGroup = (
    id: string,
    field: 'name' | 'wardNo',
    value: string
  ) => {
    setGroups((prev) =>
      prev.map((g) => (g.id === id ? { ...g, [field]: value } : g))
    );
  };

  const handleRemoveGroup = (id: string) => {
    setGroups((prev) => prev.filter((g) => g.id !== id));
  };

  const handleConfirm = async () => {
    if (groups.length === 0) return;
    setIsSaving(true);
    setErrorText(null);
    try {
      const { villagesMap, summary } = buildPreparedVillagesFromJsonGroups(groups);
      if (summary.villageCount === 0 || summary.totalCount === 0) {
        setErrorText('যোগ করার মতো কোনো ভোটার পাওয়া যায়নি।');
        setIsSaving(false);
        return;
      }
      await onImportComplete(villagesMap, summary);
      setGroups([]);
      onClose();
    } catch (err: any) {
      setErrorText(err?.message || 'ডাটা সংরক্ষণে সমস্যা হয়েছে।');
      if (showToast) showToast('JSON থেকে গ্রাম যোগ করতে সমস্যা হয়েছে!');
    } finally {
      setIsSaving(false);
    }
  };

  const handleClose = () => {
    if (isReading || isSaving) return;
    setGroups([]);
    setErrorText(null);
    onClose();
  };

  const totalActive = groups.reduce(
    (sum, g) => sum + g.activeMaleCount + g.activeFemaleCount,
    0
  );

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="JSON থেকে গ্রাম যোগ করুন"
      className="fixed inset-0 z-[240] bg-slate-950/75 flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div className="m3-card-elevated w-full max-w-lg max-h-[90vh] rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3.5 sm:px-5 sm:py-4 border-b border-[var(--md-outline-variant)]/60 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl m3-tonal-container flex items-center justify-center shrink-0">
              <FileJson className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-black tracking-tight truncate">
                JSON থেকে গ্রাম যোগ করুন
              </h2>
              <p className="text-[11px] text-[var(--md-on-surface-variant)] truncate">
                এক বা একাধিক গ্রামের JSON ফাইল নির্বাচন করুন (১০০% অফলাইন)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="w-9 h-9 rounded-full bg-[var(--md-surface-container-high)] flex items-center justify-center cursor-pointer shrink-0"
            aria-label="বন্ধ করুন"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            multiple
            onChange={(e) => handleFilesSelected(e.target.files)}
            className="hidden"
          />

          <button
            type="button"
            disabled={isReading || isSaving}
            onClick={() => fileInputRef.current?.click()}
            className="w-full p-5 rounded-2xl border-2 border-dashed border-[var(--md-primary)]/45 bg-[var(--md-primary-container)]/20 hover:bg-[var(--md-primary-container)]/35 transition flex flex-col items-center justify-center gap-2 cursor-pointer"
          >
            {isReading ? (
              <Loader2 className="w-7 h-7 animate-spin text-[var(--md-primary)]" />
            ) : (
              <Upload className="w-7 h-7 text-[var(--md-primary)]" />
            )}
            <span className="text-sm font-black">
              {isReading ? 'JSON ফাইল পড়া হচ্ছে...' : 'JSON ফাইল নির্বাচন করুন (.json)'}
            </span>
            <span className="text-[11px] text-[var(--md-on-surface-variant)] text-center">
              এই অ্যাপ থেকে ডাউনলোড করা JSON অথবা male.json / female.json সাপোর্ট করে
            </span>
          </button>

          {errorText && (
            <div className="p-3 rounded-2xl bg-[var(--md-error-container)] text-[var(--md-on-error-container)] text-xs font-bold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorText}</span>
            </div>
          )}

          {groups.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-extrabold px-0.5">
                <span>
                  সনাক্তকৃত গ্রাম ({convertToBengaliNumbers(groups.length)} টি)
                </span>
                <span className="text-[var(--md-primary)]">
                  মোট সক্রিয়: {convertToBengaliNumbers(totalActive)} জন
                </span>
              </div>

              {groups.map((grp) => {
                const exists = existingVillageNames.includes(grp.name.trim());
                return (
                  <div
                    key={grp.id}
                    className="p-3 rounded-2xl bg-[var(--md-surface-container)] border border-[var(--md-outline-variant)]/50 space-y-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={grp.name}
                        onChange={(e) => handleUpdateGroup(grp.id, 'name', e.target.value)}
                        placeholder="গ্রামের নাম"
                        className="flex-1 h-9 px-3 rounded-xl bg-[var(--md-surface-container-lowest)] border border-[var(--md-outline-variant)]/60 text-xs font-bold focus:outline-none focus:border-[var(--md-primary)]"
                      />
                      <input
                        type="text"
                        value={grp.wardNo}
                        onChange={(e) => handleUpdateGroup(grp.id, 'wardNo', e.target.value)}
                        placeholder="ওয়ার্ড"
                        className="w-20 h-9 px-2.5 rounded-xl bg-[var(--md-surface-container-lowest)] border border-[var(--md-outline-variant)]/60 text-xs font-bold text-center focus:outline-none focus:border-[var(--md-primary)]"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveGroup(grp.id)}
                        className="w-9 h-9 rounded-xl bg-[var(--md-error-container)]/60 text-[var(--md-on-error-container)] flex items-center justify-center cursor-pointer shrink-0"
                        title="বাদ দিন"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] flex-wrap">
                      <div className="flex items-center gap-2 font-bold">
                        <span className="text-sky-700">
                          পুরুষ: {convertToBengaliNumbers(grp.activeMaleCount)}
                        </span>
                        <span>•</span>
                        <span className="text-rose-600">
                          মহিলা: {convertToBengaliNumbers(grp.activeFemaleCount)}
                        </span>
                        {grp.migratedCount > 0 && (
                          <>
                            <span>•</span>
                            <span className="text-[var(--md-on-surface-variant)]">
                              কর্তিত: {convertToBengaliNumbers(grp.migratedCount)}
                            </span>
                          </>
                        )}
                      </div>
                      {exists && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700">
                          আগের গ্রামের সাথে যুক্ত হবে
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 sm:px-5 border-t border-[var(--md-outline-variant)]/60 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            disabled={isReading || isSaving}
            onClick={handleClose}
            className="m3-btn-tonal h-10 px-4 text-xs font-bold cursor-pointer"
          >
            বাতিল
          </button>
          <button
            type="button"
            disabled={groups.length === 0 || isReading || isSaving}
            onClick={handleConfirm}
            className="m3-btn-filled h-10 px-5 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            {isSaving ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <CheckCircle2 className="w-4 h-4" />
            )}
            <span>
              {isSaving ? 'সংরক্ষণ হচ্ছে...' : 'গ্রাম যোগ করুন'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
