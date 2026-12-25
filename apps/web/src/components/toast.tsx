import { AlertTriangle, Check } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

export function useToast() {
  const [notice, setNotice] = useState<{ message: string; error: boolean } | null>(null);
  const showToast = useCallback((message: string, error = false) => setNotice({ message, error }), []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4_000);
    return () => clearTimeout(timer);
  }, [notice]);

  const Icon = notice?.error ? AlertTriangle : Check;
  const toast = notice && (
    <div
      role={notice.error ? "alert" : "status"}
      className="fixed bottom-[calc(68px+env(safe-area-inset-bottom))] left-1/2 z-50 flex max-w-[min(420px,calc(100vw-32px))] -translate-x-1/2 items-center gap-2.5 rounded-control bg-ink py-2.5 pr-3 pl-3.5 text-body-sm break-all text-white shadow-popover md:bottom-6"
    >
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{notice.message}</span>
    </div>
  );
  return { toast, showToast };
}
