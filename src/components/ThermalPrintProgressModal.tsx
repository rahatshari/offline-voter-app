import React from 'react';
import { Check } from 'lucide-react';

export type ThermalPrintStep = 'idle' | 'ready' | 'rendering' | 'printing' | 'done' | 'error';

interface ThermalPrintProgressModalProps {
  isOpen: boolean;
  step: ThermalPrintStep;
  statusText: string;
  progressPercent?: number;
  slipPreviewDataUrl?: string | null;
  errorText?: string | null;
  onClose?: () => void;
  onOpenBluetoothSetup?: () => void;
}

export const ThermalPrintProgressModal: React.FC<ThermalPrintProgressModalProps> = ({
  isOpen,
  step,
  statusText,
  progressPercent = 0,
  slipPreviewDataUrl,
  errorText,
  onClose,
  onOpenBluetoothSetup,
}) => {
  if (!isOpen) return null;

  const isStep1Done =
    step === 'ready' || step === 'rendering' || step === 'printing' || step === 'done';
  const isStep2Done = step === 'printing' || step === 'done';
  const isStep2Active = step === 'rendering';
  const isStep3Done = step === 'done';
  const isStep3Active = step === 'printing';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="থার্মাল প্রিন্ট প্রগ্রেস"
      className="fixed inset-0 z-[70] bg-slate-950/92 backdrop-blur-xs flex flex-col items-center justify-center p-5 select-none animate-in fade-in duration-150"
    >
      {/* Live Vertical Thermal Roll Slip Card Preview (exact match to YouTube Short printing screen!) */}
      <div className="w-full max-w-[270px] sm:max-w-[300px] flex flex-col items-center">
        <div className="relative bg-white rounded-2xl p-2 shadow-[0_20px_55px_rgba(0,0,0,0.75)] border border-white/80 overflow-hidden transition-transform duration-300">
          {slipPreviewDataUrl ? (
            <img
              src={slipPreviewDataUrl}
              alt="প্রিন্ট স্লিপ প্রিভিউ"
              className="w-full max-h-[54dvh] object-contain block rounded-lg"
            />
          ) : (
            <div className="w-[210px] h-[320px] flex flex-col items-center justify-center gap-2 text-slate-500 text-xs font-bold">
              <div className="w-8 h-8 rounded-full border-3 border-emerald-500 border-t-transparent animate-spin" />
              <span>স্লিপ প্রস্তুত হচ্ছে...</span>
            </div>
          )}

          {step === 'printing' && (
            <div
              className="absolute inset-x-0 top-0 h-1.5 bg-emerald-500 transition-all duration-150"
              style={{ width: `${Math.max(12, Math.min(100, progressPercent))}%` }}
            />
          )}
        </div>

        {/* 3 Glowing Step Dots: প্রস্তুত • ছবি তৈরি • প্রিন্ট */}
        <div className="mt-6 flex items-center justify-center gap-6 sm:gap-8">
          {/* Step 1: প্রস্তুত */}
          <div className="flex flex-col items-center gap-1.5">
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-all ${
                isStep1Done
                  ? 'bg-emerald-500 text-slate-950 shadow-[0_0_16px_rgba(16,185,129,0.75)]'
                  : 'bg-slate-800 text-slate-400 border border-slate-700'
              }`}
            >
              <Check className="w-4 h-4 stroke-[3]" />
            </div>
            <span
              className={`text-xs font-extrabold ${
                isStep1Done ? 'text-emerald-400' : 'text-slate-400'
              }`}
            >
              প্রস্তুত
            </span>
          </div>

          {/* Step 2: ছবি তৈরি */}
          <div className="flex flex-col items-center gap-1.5">
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-all ${
                isStep2Done
                  ? 'bg-emerald-500 text-slate-950 shadow-[0_0_16px_rgba(16,185,129,0.75)]'
                  : isStep2Active
                  ? 'bg-emerald-400/90 text-slate-950 animate-pulse shadow-[0_0_14px_rgba(52,211,153,0.7)]'
                  : 'bg-slate-800 text-slate-500 border border-slate-700'
              }`}
            >
              <Check className="w-4 h-4 stroke-[3]" />
            </div>
            <span
              className={`text-xs font-extrabold ${
                isStep2Done || isStep2Active ? 'text-emerald-400' : 'text-slate-500'
              }`}
            >
              ছবি তৈরি
            </span>
          </div>

          {/* Step 3: প্রিন্ট */}
          <div className="flex flex-col items-center gap-1.5">
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center transition-all ${
                isStep3Done
                  ? 'bg-emerald-500 text-slate-950 shadow-[0_0_18px_rgba(16,185,129,0.85)]'
                  : isStep3Active
                  ? 'bg-sky-500 text-white animate-pulse shadow-[0_0_16px_rgba(14,165,233,0.8)]'
                  : 'bg-slate-800 text-slate-500 border border-slate-700'
              }`}
            >
              {isStep3Done ? (
                <Check className="w-4 h-4 stroke-[3]" />
              ) : (
                <span className="w-2.5 h-2.5 rounded-full bg-current" />
              )}
            </div>
            <span
              className={`text-xs font-extrabold ${
                isStep3Done
                  ? 'text-emerald-400'
                  : isStep3Active
                  ? 'text-sky-400'
                  : 'text-slate-500'
              }`}
            >
              প্রিন্ট
            </span>
          </div>
        </div>

        {/* Status Text */}
        <p
          className={`mt-4 text-sm font-black text-center tracking-wide ${
            step === 'error'
              ? 'text-rose-400'
              : step === 'done'
              ? 'text-emerald-400'
              : 'text-white'
          }`}
        >
          {errorText || statusText}
        </p>

        {/* Action Buttons if error occurred */}
        {step === 'error' && (
          <div className="mt-4 flex items-center gap-2.5 flex-wrap justify-center">
            {onOpenBluetoothSetup && (
              <button
                type="button"
                onClick={onOpenBluetoothSetup}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold cursor-pointer"
              >
                📶 প্রিন্টার কানেক্ট / সেটিংস
              </button>
            )}
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer"
              >
                বন্ধ করুন
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
