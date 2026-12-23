"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("[APP ERROR]", error);
  }, [error]);

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 px-4 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-red-50 text-red-600">
        <AlertTriangle className="h-6 w-6" />
      </div>
      <h2 className="text-lg font-semibold text-slate-900">Có lỗi xảy ra khi tải trang</h2>
      <p className="max-w-md text-sm text-slate-600">Dữ liệu của bạn vẫn an toàn. Vui lòng thử tải lại.</p>
      <Button size="sm" onClick={reset}>
        <RotateCcw className="h-4 w-4" />
        Thử lại
      </Button>
    </div>
  );
}
