"use client";

import { useEffect } from "react";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[ROOT ERROR]", error);
  }, [error]);

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-slate-50 px-4 text-center text-slate-900">
      <h2 className="text-lg font-semibold">Có lỗi xảy ra</h2>
      <p className="max-w-md text-sm text-slate-600">Vui lòng thử tải lại trang.</p>
      <button
        type="button"
        onClick={reset}
        className="rounded-md bg-[#122b5e] px-4 py-2 text-sm font-medium text-white hover:bg-[#193875]"
      >
        Tải lại
      </button>
    </div>
  );
}
