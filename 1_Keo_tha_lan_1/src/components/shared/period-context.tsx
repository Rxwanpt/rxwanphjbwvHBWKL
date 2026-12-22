"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { getCurrentPeriod } from "@/lib/utils";

export type BeforePeriodChange = () => void | Promise<void>;

interface PeriodContextValue {
  year: number;
  month: number;
  locked: boolean | undefined;
  setLocked: (locked: boolean | undefined) => void;
  setPeriod: (year: number, month: number) => Promise<void>;
  registerBeforeChange: (cb: BeforePeriodChange) => () => void;
}

const PeriodContext = createContext<PeriodContextValue | null>(null);

export function PeriodProvider({ children }: { children: React.ReactNode }) {
  const initial = getCurrentPeriod();
  const [year, setYear] = useState(initial.year);
  const [month, setMonth] = useState(initial.month);
  const [locked, setLocked] = useState<boolean | undefined>(undefined);

  const periodRef = useRef({ year, month });
  periodRef.current = { year, month };

  const guardsRef = useRef<Set<BeforePeriodChange>>(new Set());

  const registerBeforeChange = useCallback((cb: BeforePeriodChange) => {
    guardsRef.current.add(cb);
    return () => {
      guardsRef.current.delete(cb);
    };
  }, []);

  const setPeriod = useCallback(async (nextYear: number, nextMonth: number) => {
    if (periodRef.current.year === nextYear && periodRef.current.month === nextMonth) return;
    if (guardsRef.current.size > 0) {
      await Promise.allSettled(Array.from(guardsRef.current).map((fn) => fn()));
    }
    setLocked(undefined);
    setYear(nextYear);
    setMonth(nextMonth);
  }, []);

  return (
    <PeriodContext.Provider value={{ year, month, locked, setLocked, setPeriod, registerBeforeChange }}>
      {children}
    </PeriodContext.Provider>
  );
}

export function usePeriod(): PeriodContextValue {
  const ctx = useContext(PeriodContext);
  if (!ctx) {
    throw new Error("usePeriod must be used within a PeriodProvider");
  }
  return ctx;
}

export function usePeriodGuard(cb: BeforePeriodChange) {
  const { registerBeforeChange } = usePeriod();
  const cbRef = useRef(cb);
  cbRef.current = cb;

  useEffect(() => {
    return registerBeforeChange(() => cbRef.current());
  }, [registerBeforeChange]);
}
