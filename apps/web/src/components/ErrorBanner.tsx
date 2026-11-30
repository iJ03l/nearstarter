"use client";

import React, { useState } from "react";
import { AlertCircle, Check, ChevronDown, ChevronUp, Copy } from "lucide-react";
import { formatErrorReport, type ParsedAppError } from "@/lib/error-logger";

interface ErrorBannerProps {
  error: ParsedAppError | string | null;
  className?: string;
}

export function ErrorBanner({ error, className = "" }: ErrorBannerProps) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!error) return null;

  if (typeof error === "string") {
    return (
      <div
        role="alert"
        className={`flex items-start gap-2 rounded-xl border border-[#FF4B4B]/40 bg-[#FF4B4B]/12 px-3.5 py-2.5 text-[12px] font-extrabold text-[#FF7B7B] ${className}`}
      >
        <AlertCircle className="mt-0.5 size-4 shrink-0" />
        <span>{error}</span>
      </div>
    );
  }

  const handleCopy = () => {
    if (!navigator.clipboard) return;
    void navigator.clipboard.writeText(formatErrorReport(error));
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const hasDifferentRaw = error.raw && error.raw !== error.message;

  return (
    <div
      role="alert"
      className={`rounded-xl border border-[#FF4B4B]/45 bg-[#FF4B4B]/12 px-3.5 py-3 text-[#FFB4B4] ${className}`}
    >
      <div className="flex items-start gap-2.5">
        <AlertCircle className="mt-0.5 size-4 shrink-0 text-[#FF5E5E]" />
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12.5px] font-black text-[#FF7B7B]">{error.title}</span>
            <span className="rounded bg-[#FF4B4B]/20 px-1.5 py-0.5 font-mono-code text-[9.5px] font-bold uppercase tracking-wider text-[#FF9B9B]">
              {error.code}
            </span>
          </div>
          <p className="text-[12px] font-semibold leading-relaxed text-[#FFD6D6]">{error.message}</p>
          {error.hint && (
            <p className="text-[11.5px] font-semibold text-[#FFC800]/90">{error.hint}</p>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {hasDifferentRaw && (
              <button
                type="button"
                onClick={() => setExpanded((v) => !v)}
                className="inline-flex items-center gap-1 text-[10.5px] font-extrabold uppercase tracking-wider text-[#FF9B9B] hover:text-white"
              >
                {expanded ? <ChevronUp className="size-3" /> : <ChevronDown className="size-3" />}
                <span>{expanded ? "Hide technical details" : "Technical details"}</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1 text-[10.5px] font-extrabold uppercase tracking-wider text-[#9EB3BF] hover:text-white"
            >
              {copied ? <Check className="size-3 text-[#58CC02]" /> : <Copy className="size-3" />}
              <span>{copied ? "Copied report" : "Copy error report"}</span>
            </button>
          </div>

          {expanded && hasDifferentRaw && (
            <pre className="mt-2 max-h-40 overflow-auto rounded-lg border border-[#FF4B4B]/30 bg-[#0E171D]/90 p-2.5 font-mono-code text-[10.5px] leading-relaxed text-[#D7E3EA] whitespace-pre-wrap break-all">
              {error.raw}
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}
