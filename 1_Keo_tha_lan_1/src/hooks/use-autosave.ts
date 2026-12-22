"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export type SaveStatus = "idle" | "dirty" | "saving" | "saved" | "offline" | "error";

interface UseAutosaveOptions<T> {
  onSave: (payload: T) => Promise<void>;
  delayMs?: number;
  enabled?: boolean;
  storageKey?: string;
}

export function useAutosave<T>({ onSave, delayMs = 800, enabled = true, storageKey }: UseAutosaveOptions<T>) {
  const [status, setStatus] = useState<SaveStatus>("idle");
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingRef = useRef<T | null>(null);
  const savingRef = useRef(false);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  const flush = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!enabled || pendingRef.current === null || savingRef.current) return;

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setStatus("offline");
      return;
    }

    const payload = pendingRef.current;
    pendingRef.current = null;
    savingRef.current = true;
    setStatus("saving");
    setErrorMessage(null);

    try {
      await onSaveRef.current(payload);
      if (storageKey && typeof window !== "undefined" && pendingRef.current === null) {
        try {
          window.localStorage.removeItem(storageKey);
        } catch {
          // ignore storage quota errors
        }
      }
      setLastSavedAt(new Date());
      setStatus(pendingRef.current !== null ? "dirty" : "saved");
    } catch (err) {
      // Put back only if no newer payload queued
      if (pendingRef.current === null) {
        pendingRef.current = payload;
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setStatus("offline");
      } else {
        setStatus("error");
        setErrorMessage(err instanceof Error ? err.message : "Lưu nháp thất bại");
      }
    } finally {
      savingRef.current = false;
      if (pendingRef.current !== null && (typeof navigator === "undefined" || navigator.onLine)) {
        timerRef.current = setTimeout(() => {
          void flush();
        }, delayMs);
      }
    }
  }, [delayMs, enabled, storageKey]);

  const schedule = useCallback(
    (payload: T) => {
      if (!enabled) return;
      pendingRef.current = payload;
      if (storageKey && typeof window !== "undefined") {
        try {
          window.localStorage.setItem(storageKey, JSON.stringify({ payload, savedAt: Date.now() }));
        } catch {
          // ignore
        }
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setStatus("offline");
        return;
      }
      setStatus("dirty");
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        void flush();
      }, delayMs);
    },
    [delayMs, enabled, flush, storageKey]
  );

  useEffect(() => {
    const handleOnline = () => {
      if (pendingRef.current !== null) {
        void flush();
      }
    };
    const handleOffline = () => {
      if (pendingRef.current !== null || status === "saving") {
        setStatus("offline");
      }
    };
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, [flush, status]);

  useEffect(() => {
    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (pendingRef.current !== null || savingRef.current || status === "dirty" || status === "offline" || status === "saving") {
        e.preventDefault();
        e.returnValue = "Bạn còn thay đổi chưa được lưu. Bạn có chắc muốn rời khỏi trang?";
      }
    };
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [status]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const hasUnsaved = status === "dirty" || status === "saving" || status === "offline" || status === "error";

  const markSaved = useCallback(() => {
    pendingRef.current = null;
    if (timerRef.current) clearTimeout(timerRef.current);
    setLastSavedAt(new Date());
    setStatus("saved");
    setErrorMessage(null);
  }, []);

  return { status, lastSavedAt, errorMessage, hasUnsaved, schedule, flush, markSaved };
}
