import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  FileUp,
  FolderPlus,
  Loader2,
  MapPin,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { Voter } from '../types';
import { convertToBengaliNumbers } from '../lib/bengaliUtils';
import { useLockBodyScroll } from '../lib/useLockBodyScroll';
import {
  buildPreparedVillagesFromImport,
  buildVillageGroupsFromFiles,
  parsePdfFilesOffline,
  PdfImportSummary,
  PdfParseProgress,
  StagedPdfFile,
} from '../lib/pdfImporter/pdfImportService';
import { saveOfflinePdfFile } from '../lib/offlinePdfStore';
import type { VillageGroupConfig } from '../lib/pdfImporter/exporter.js';

interface PdfImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  existingVillageNames: string[];
  onImportComplete: (
    importedVillages: Record<string, Voter[]>,
    summary: PdfImportSummary
  ) => Promise<void> | void;
  showToast?: (msg: string) => void;
}

export const PdfImportModal: React.FC<PdfImportModalProps> = ({
  isOpen,
  onClose,
  existingVillageNames,
  onImportComplete,
  showToast,
}) => {
  useLockBodyScroll(isOpen);

  const [stagedFiles, setStagedFiles] = useState<StagedPdfFile[]>([]);
  const [villageConfigs, setVillageConfigs] = useState<VillageGroupConfig[]>([]);
  const [includeMigrated, setIncludeMigrated] = useState(true);
  const [isParsing, setIsParsing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [progress, setProgress] = useState<PdfParseProgress | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const stagedFilesRef = useRef<StagedPdfFile[]>([]);
  stagedFilesRef.current = stagedFiles;

  const multiInputRef = useRef<HTMLInputElement | null>(null);
  const maleInputRef = useRef<HTMLInputElement | null>(null);
  const femaleInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setErrorText(null);
      setProgress(null);
    }
  }, [isOpen]);

  const rebuildGroups = (nextFiles: StagedPdfFile[], prevConfigs: VillageGroupConfig[]) => {
    const autoGroups = buildVillageGroupsFromFiles(nextFiles);
    const prevById = new Map(prevConfigs.map((g) => [g.id, g]));
    return autoGroups.map((g) => {
      const prev = prevById.get(g.id);
      if (!prev) return g;
      return {
        ...g,
        name: prev.name || g.name,
        wardNo: prev.wardNo || g.wardNo,
        pollingCenter: prev.pollingCenter || g.pollingCenter,
      };
    });
  };

  const handleSelectedFiles = async (
    fileList: FileList | null,
    forcedGender?: 'পুরুষ' | 'মহিলা'
  ) => {
    if (!fileList || fileList.length === 0) return;

    const pdfFiles = Array.from(fileList).filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')
    );

    if (pdfFiles.length === 0) {
      setErrorText('দয়া করে সঠিক PDF ফাইল (.pdf) নির্বাচন করুন।');
      return;
    }

    setErrorText(null);
    setIsParsing(true);

    try {
      const parsed = await parsePdfFilesOffline(pdfFiles, {
        forcedGender,
        onProgress: (p) => setProgress(p),
      });

      const totalFound = parsed.reduce((acc, f) => acc + f.voterCount, 0);
      if (totalFound === 0) {
        setErrorText(
          'নির্বাচিত PDF থেকে কোনো ভোটার তথ্য পাওয়া যায়নি। এটি কি বাংলাদেশ নির্বাচন কমিশনের (EC) ডিজিটাল টেক্সট PDF?'
        );
      }

      const nextFiles = [...stagedFilesRef.current, ...parsed];
      setStagedFiles(nextFiles);
      setVillageConfigs((prevCfg) => rebuildGroups(nextFiles, prevCfg));
    } catch (err: any) {
      console.error('Offline PDF parse error:', err);
      setErrorText(
        `PDF পড়তে সমস্যা হয়েছে: ${err?.message || 'ফাইলটি সঠিক নয় বা ক্ষতিগ্রস্ত হতে পারে।'}`
      );
    } finally {
      setIsParsing(false);
      setProgress(null);
      if (multiInputRef.current) multiInputRef.current.value = '';
      if (maleInputRef.current) maleInputRef.current.value = '';
      if (femaleInputRef.current) femaleInputRef.current.value = '';
    }
  };

  const handleToggleFileGender = (fileId: string) => {
    setStagedFiles((prev) =>
      prev.map((f) =>
        f.fileId === fileId
          ? { ...f, genderOverride: f.genderOverride === 'মহিলা' ? 'পুরুষ' : 'মহিলা' }
          : f
      )
    );
  };

  const handleRemoveFile = (fileId: string) => {
    const nextFiles = stagedFilesRef.current.filter((f) => f.fileId !== fileId);
    setStagedFiles(nextFiles);
    setVillageConfigs((prevCfg) => rebuildGroups(nextFiles, prevCfg));
  };

  const handleUpdateVillageField = (
    groupId: string,
    field: 'name' | 'wardNo' | 'pollingCenter',
    value: string
  ) => {
    setVillageConfigs((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, [field]: value } : g))
    );
  };

  const previewStats = useMemo(() => {
    let male = 0;
    let female = 0;
    let total = 0;
    const fileMap = new Map(stagedFiles.map((f) => [f.fileId, f]));

    const perVillage = villageConfigs.map((cfg) => {
      let vMale = 0;
      let vFemale = 0;
      let vMigrated = 0;
      for (const fid of cfg.fileIds) {
        const f = fileMap.get(fid);
        if (!f) continue;
        const active = f.activeCount;
        const mig = Math.max(0, f.voterCount - f.activeCount);
        vMigrated += mig;
        if (f.genderOverride === 'মহিলা') vFemale += active;
        else vMale += active;
      }
      male += vMale;
      female += vFemale;
      total += vMale + vFemale;
      const alreadyExists = existingVillageNames.includes(cfg.name.trim());
      return {
        id: cfg.id,
        vMale,
        vFemale,
        vMigrated,
        alreadyExists,
      };
    });

    return {
      male,
      female,
      total,
      perVillageMap: new Map(perVillage.map((item) => [item.id, item])),
    };
  }, [stagedFiles, villageConfigs, existingVillageNames]);

  const handleConfirmImport = async () => {
    if (stagedFiles.length === 0 || villageConfigs.length === 0) return;

    setIsSaving(true);
    setErrorText(null);
    try {
      const { villagesMap, summary } = buildPreparedVillagesFromImport(
        villageConfigs,
        stagedFiles,
        includeMigrated
      );

      if (summary.villageCount === 0 || summary.totalCount === 0) {
        setErrorText('যোগ করার মতো কোনো ভোটার পাওয়া যায়নি।');
        setIsSaving(false);
        return;
      }

      // Persist raw PDF binaries offline in IndexedDB so "মূল পৃষ্ঠা" works anytime offline
      await Promise.all(
        stagedFiles
          .filter((f) => f.pdfBlob)
          .map((f) => saveOfflinePdfFile(f.fileId, f.fileName, f.pdfBlob!))
      );

      await onImportComplete(villagesMap, summary);
      setStagedFiles([]);
      setVillageConfigs([]);
      onClose();
    } catch (err: any) {
      console.error('Import save error:', err);
      setErrorText(`ডাটা সংরক্ষণে সমস্যা হয়েছে: ${err?.message || 'পুনরায় চেষ্টা করুন।'}`);
      if (showToast) showToast('গ্রাম যোগ করতে সমস্যা হয়েছে!');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetAndClose = () => {
    if (isParsing || isSaving) return;
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs p-0 sm:p-4 animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label="ভোটার পিডিএফ থেকে গ্রাম যোগ করুন"
    >
      <div className="w-full sm:max-w-2xl max-h-[92vh] bg-[var(--md-surface)] text-[var(--md-on-surface)] rounded-t-[28px] sm:rounded-[28px] shadow-2xl border border-[var(--md-outline-variant)]/60 flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--md-outline-variant)]/50 flex items-center justify-between gap-3 bg-[var(--md-surface-container-low)]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl m3-tonal-container flex items-center justify-center shrink-0">
              <FolderPlus className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black truncate">
                PDF থেকে গ্রাম যোগ করুন
              </h2>
              <p className="text-xs text-[var(--md-on-surface-variant)] truncate">
                ১০০% অফলাইন — পুরুষ ও মহিলা ভোটার তালিকা PDF দিন
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleResetAndClose}
            disabled={isParsing || isSaving}
            className="m3-icon-btn-tonal shrink-0"
            aria-label="বন্ধ করুন"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {/* Hidden File Inputs */}
          <input
            ref={multiInputRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            className="hidden"
            onChange={(e) => handleSelectedFiles(e.target.files)}
          />
          <input
            ref={maleInputRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            className="hidden"
            onChange={(e) => handleSelectedFiles(e.target.files, 'পুরুষ')}
          />
          <input
            ref={femaleInputRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            className="hidden"
            onChange={(e) => handleSelectedFiles(e.target.files, 'মহিলা')}
          />

          {/* Quick Picker Buttons (Separate Male/Female + Combined Multi-Select) */}
          <div className="space-y-2.5">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={isParsing || isSaving}
                onClick={() => maleInputRef.current?.click()}
                className="m3-card-elevated p-3.5 rounded-2xl border-2 border-dashed border-sky-500/40 hover:border-sky-600 hover:bg-sky-500/5 transition flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer active:scale-[0.98] disabled:opacity-50"
              >
                <div className="w-10 h-10 rounded-xl bg-sky-500/12 text-sky-700 flex items-center justify-center">
                  <FileUp className="w-5 h-5" />
                </div>
                <span className="text-xs sm:text-sm font-extrabold text-sky-700">
                  পুরুষ ভোটার PDF দিন
                </span>
                <span className="text-[11px] text-[var(--md-on-surface-variant)]">
                  পুরুষ তালিকা ফাইল বাছুন
                </span>
              </button>

              <button
                type="button"
                disabled={isParsing || isSaving}
                onClick={() => femaleInputRef.current?.click()}
                className="m3-card-elevated p-3.5 rounded-2xl border-2 border-dashed border-rose-500/40 hover:border-rose-600 hover:bg-rose-500/5 transition flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer active:scale-[0.98] disabled:opacity-50"
              >
                <div className="w-10 h-10 rounded-xl bg-rose-500/12 text-rose-600 flex items-center justify-center">
                  <FileUp className="w-5 h-5" />
                </div>
                <span className="text-xs sm:text-sm font-extrabold text-rose-600">
                  মহিলা ভোটার PDF দিন
                </span>
                <span className="text-[11px] text-[var(--md-on-surface-variant)]">
                  মহিলা তালিকা ফাইল বাছুন
                </span>
              </button>
            </div>

            <button
              type="button"
              disabled={isParsing || isSaving}
              onClick={() => multiInputRef.current?.click()}
              className="w-full m3-btn-tonal py-3 px-4 rounded-2xl text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
            >
              <Users className="w-4 h-4" />
              <span>অথবা পুরুষ ও মহিলা PDF একসাথে নির্বাচন করুন (অটো-শনাক্ত)</span>
            </button>
          </div>

          {/* Parsing Progress */}
          {isParsing && progress && (
            <div className="m3-tonal-container rounded-2xl p-4 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs font-bold">
                <span className="inline-flex items-center gap-2 truncate">
                  <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                  <span className="truncate">
                    {progress.totalPages > 0
                      ? `${progress.fileName} — পৃষ্ঠা ${convertToBengaliNumbers(
                          progress.currentPage
                        )}/${convertToBengaliNumbers(progress.totalPages)}`
                      : `পড়া হচ্ছে (${convertToBengaliNumbers(
                          progress.fileIndex + 1
                        )}/${convertToBengaliNumbers(progress.totalFiles)}): ${progress.fileName}`}
                  </span>
                </span>
                <span className="shrink-0 font-black">
                  {convertToBengaliNumbers(progress.percent)}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-black/10 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[var(--md-primary)] transition-all duration-200"
                  style={{ width: `${Math.max(4, progress.percent)}%` }}
                />
              </div>
            </div>
          )}

          {/* Error Alert */}
          {errorText && (
            <div className="rounded-2xl bg-[var(--md-error-container)] text-[var(--md-on-error-container)] p-3.5 text-xs font-semibold flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorText}</span>
            </div>
          )}

          {/* Uploaded PDFs List */}
          {stagedFiles.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center justify-between px-0.5">
                <h3 className="text-xs font-extrabold text-[var(--md-on-surface-variant)] uppercase tracking-wide">
                  নির্বাচিত PDF ফাইলসমূহ ({convertToBengaliNumbers(stagedFiles.length)} টি)
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setStagedFiles([]);
                    setVillageConfigs([]);
                  }}
                  className="text-xs font-bold text-[var(--md-error)] hover:underline cursor-pointer"
                >
                  সব মুছুন
                </button>
              </div>
              <div className="space-y-1.5">
                {stagedFiles.map((f) => (
                  <div
                    key={f.fileId}
                    className="m3-card-outlined px-3 py-2.5 rounded-2xl flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-4 h-4 text-[var(--md-primary)] shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-bold truncate">{f.fileName}</p>
                        <p className="text-[11px] text-[var(--md-on-surface-variant)]">
                          সক্রিয় ভোটার: {convertToBengaliNumbers(f.activeCount)} জন • পৃষ্ঠা:{' '}
                          {convertToBengaliNumbers(f.numPages)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleFileGender(f.fileId)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-extrabold cursor-pointer transition ${
                          f.genderOverride === 'মহিলা'
                            ? 'bg-rose-500/15 text-rose-700'
                            : 'bg-sky-500/15 text-sky-700'
                        }`}
                        title="লিঙ্গ পরিবর্তন করতে ট্যাপ করুন"
                      >
                        {f.genderOverride}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveFile(f.fileId)}
                        className="w-7 h-7 rounded-full flex items-center justify-center hover:bg-[var(--md-error-container)] text-[var(--md-on-surface-variant)] hover:text-[var(--md-on-error-container)] transition cursor-pointer"
                        title="ফাইল বাদ দিন"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Detected Villages Preview & Editable Metadata */}
          {villageConfigs.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between px-0.5">
                <h3 className="text-xs font-extrabold text-[var(--md-on-surface-variant)] flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[var(--md-primary)]" />
                  <span>
                    শনাক্তকৃত গ্রাম ({convertToBengaliNumbers(villageConfigs.length)} টি) — নাম প্রয়োজনে সম্পাদনা করুন
                  </span>
                </h3>
              </div>

              <div className="space-y-2.5">
                {villageConfigs.map((cfg) => {
                  const st = previewStats.perVillageMap.get(cfg.id);
                  return (
                    <div
                      key={cfg.id}
                      className="m3-card-elevated p-3.5 rounded-2xl space-y-2.5 border border-[var(--md-outline-variant)]/50"
                    >
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-black text-sky-700 bg-sky-500/10 px-2.5 py-0.5 rounded-full">
                            পুরুষ: {convertToBengaliNumbers(st?.vMale || 0)}
                          </span>
                          <span className="text-xs font-black text-rose-600 bg-rose-500/10 px-2.5 py-0.5 rounded-full">
                            মহিলা: {convertToBengaliNumbers(st?.vFemale || 0)}
                          </span>
                          {(st?.vMigrated || 0) > 0 && (
                            <span className="text-[11px] font-bold text-[var(--md-on-surface-variant)] bg-[var(--md-surface-container-high)] px-2 py-0.5 rounded-full">
                              কর্তিত: {convertToBengaliNumbers(st?.vMigrated || 0)}
                            </span>
                          )}
                        </div>
                        {st?.alreadyExists && (
                          <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-800">
                            আগে থেকেই আছে — নতুন ভোটার মার্জ হবে
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        <label className="sm:col-span-2 block">
                          <span className="text-[11px] font-bold text-[var(--md-on-surface-variant)] block mb-1">
                            গ্রামের নাম
                          </span>
                          <input
                            type="text"
                            value={cfg.name}
                            onChange={(e) =>
                              handleUpdateVillageField(cfg.id, 'name', e.target.value)
                            }
                            placeholder="গ্রামের নাম লিখুন"
                            className="w-full h-9 px-3 rounded-xl bg-[var(--md-surface-container-high)] border border-[var(--md-outline-variant)]/60 text-xs sm:text-sm font-bold focus:outline-none focus:border-[var(--md-primary)]"
                          />
                        </label>
                        <label className="block">
                          <span className="text-[11px] font-bold text-[var(--md-on-surface-variant)] block mb-1">
                            ওয়ার্ড নং
                          </span>
                          <input
                            type="text"
                            value={cfg.wardNo}
                            onChange={(e) =>
                              handleUpdateVillageField(cfg.id, 'wardNo', e.target.value)
                            }
                            placeholder="যেমন: ০৫"
                            className="w-full h-9 px-3 rounded-xl bg-[var(--md-surface-container-high)] border border-[var(--md-outline-variant)]/60 text-xs sm:text-sm font-bold focus:outline-none focus:border-[var(--md-primary)]"
                          />
                        </label>
                      </div>
                    </div>
                  );
                })}
              </div>

              <label className="flex items-center gap-2 text-xs font-semibold text-[var(--md-on-surface-variant)] pt-1 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeMigrated}
                  onChange={(e) => setIncludeMigrated(e.target.checked)}
                  className="w-4 h-4 accent-[var(--md-primary)] rounded"
                />
                <span>কর্তিত / মাইগ্রেট ভোটারসহ সংরক্ষণ করুন</span>
              </label>
            </div>
          )}

          {/* Helpful Hint when empty */}
          {stagedFiles.length === 0 && !isParsing && (
            <div className="rounded-2xl bg-[var(--md-surface-container-low)] border border-[var(--md-outline-variant)]/40 p-4 text-xs text-[var(--md-on-surface-variant)] space-y-1.5 leading-relaxed">
              <p className="font-extrabold text-[var(--md-on-surface)] flex items-center gap-1.5">
                <UserCheck className="w-4 h-4 text-[var(--md-primary)]" />
                <span>কীভাবে ব্যবহার করবেন?</span>
              </p>
              <p>
                ১. নির্বাচন কমিশনের (EC) পুরুষ ও মহিলা ভোটার তালিকার PDF ফাইল নির্বাচন করুন।
              </p>
              <p>
                ২. অ্যাপটি সম্পূর্ণ অফলাইনে ফাইলগুলো পড়ে গ্রামের নাম, ওয়ার্ড ও সকল ভোটারের তথ্য সাজিয়ে নেবে।
              </p>
              <p>
                ৩. <b>"গ্রাম যোগ করুন"</b> বাটনে চাপলেই গ্রামটি স্থায়ীভাবে সেভ হয়ে যাবে এবং ইন্টারনেট ছাড়াই ব্যবহার করা যাবে।
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--md-outline-variant)]/50 bg-[var(--md-surface-container-low)] flex items-center justify-between gap-3">
          <div className="text-xs font-bold text-[var(--md-on-surface-variant)]">
            {stagedFiles.length > 0 ? (
              <span>
                মোট সক্রিয় ভোটার:{' '}
                <b className="text-[var(--md-primary)]">
                  {convertToBengaliNumbers(previewStats.total)} জন
                </b>
              </span>
            ) : (
              <span>কোনো ফাইল নির্বাচন করা হয়নি</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetAndClose}
              disabled={isParsing || isSaving}
              className="m3-btn-tonal h-10 px-4 text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              বাতিল
            </button>
            <button
              type="button"
              onClick={handleConfirmImport}
              disabled={stagedFiles.length === 0 || isParsing || isSaving}
              className="m3-btn-filled h-10 px-5 text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isSaving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>সংরক্ষণ হচ্ছে...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>গ্রাম যোগ করুন</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
