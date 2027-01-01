"use client";

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import type { OddsPick } from "@/components/scl/game-picker";
import { SUPERMAX_UNITS } from "@/lib/constants";
import { clampPredictionUnits } from "@/lib/prediction-units";
import {
  findConflict,
  findInternalParlayConflicts,
  pickKey,
  seedSinglesUnitsFromParlayStake,
  selectedKeysFromSelections,
  selectionsAfterBulkSubmit,
  toSlipSelection,
  type SlipConflict,
  type SlipMode,
  type SlipSelection,
} from "@/lib/slip";

const DEFAULT_UNITS = 1;

type PendingConflict = {
  conflict: SlipConflict;
  pick: OddsPick;
};

type SlipStoreValue = {
  mode: SlipMode;
  selections: SlipSelection[];
  parlayUnits: number;
  parlayIsSupermax: boolean;
  selectedKeys: Set<string>;
  pendingConflict: PendingConflict | null;
  internalConflicts: ReturnType<typeof findInternalParlayConflicts>;
  setMode: (mode: SlipMode) => void;
  setParlayUnits: (units: number) => void;
  setParlaySupermax: (value: boolean) => void;
  setSelectionUnits: (id: string, units: number) => void;
  setSelectionNotes: (id: string, notes: string) => void;
  setSelectionNotesPublic: (id: string, value: boolean) => void;
  setSelectionSupermax: (id: string, value: boolean) => void;
  /** Adds a board line, or removes it when it is already in the slip. */
  togglePick: (pick: OddsPick) => void;
  removeSelection: (id: string) => void;
  clearSlip: () => void;
  /** Drops the logged picks and keeps the rest, stakes and analysis included. */
  keepUnlogged: (
    submittedIds: readonly string[],
    unwrittenIndexes: readonly number[],
  ) => void;
  resolveConflictReplace: () => void;
  resolveConflictCancel: () => void;
};

const SlipStoreContext = createContext<SlipStoreValue | null>(null);

export function SlipStoreProvider({
  initialMode = "singles",
  children,
}: {
  initialMode?: SlipMode;
  children: ReactNode;
}) {
  const [mode, setModeState] = useState<SlipMode>(initialMode);
  const [selections, setSelections] = useState<SlipSelection[]>([]);
  const [parlayUnits, setParlayUnitsState] = useState(DEFAULT_UNITS);
  const [parlayIsSupermax, setParlayIsSupermax] = useState(false);
  const [pendingConflict, setPendingConflict] =
    useState<PendingConflict | null>(null);
  const [unitsDropWarned, setUnitsDropWarned] = useState(false);

  const selectedKeys = useMemo(
    () => selectedKeysFromSelections(selections),
    [selections],
  );

  const setParlayUnits = useCallback((units: number) => {
    setParlayUnitsState(clampPredictionUnits(units));
  }, []);

  const internalConflicts = useMemo(
    () => (mode === "parlay" ? findInternalParlayConflicts(selections) : []),
    [mode, selections],
  );

  const setMode = useCallback(
    (next: SlipMode) => {
      if (next === mode) return;

      if (mode === "singles" && next === "parlay") {
        // Per-line units dropped in favor of the single parlay stake (§2.4).
        if (
          !unitsDropWarned &&
          selections.some((s) => s.units !== parlayUnits)
        ) {
          toast.message("Per-line stakes reset", {
            description:
              "Parlay uses one stake for all legs. Your per-line units were cleared.",
          });
          setUnitsDropWarned(true);
        }
        const conflicts = findInternalParlayConflicts(selections);
        if (conflicts.length) {
          toast.message("Parlay conflict", {
            description:
              "Some selections share the same market — remove or replace a leg before submitting.",
          });
        }
      }

      if (mode === "parlay" && next === "singles") {
        setSelections((curr) =>
          seedSinglesUnitsFromParlayStake(
            curr,
            parlayIsSupermax ? DEFAULT_UNITS : parlayUnits,
          ),
        );
      }

      setPendingConflict(null);
      setModeState(next);
    },
    [mode, parlayIsSupermax, parlayUnits, selections, unitsDropWarned],
  );

  const removeSelection = useCallback((id: string) => {
    setSelections((curr) => curr.filter((s) => s.id !== id));
    setPendingConflict(null);
  }, []);

  const togglePick = useCallback(
    (pick: OddsPick) => {
      const id = pickKey(pick);
      if (selectedKeys.has(id)) {
        removeSelection(id);
        return;
      }

      if (mode === "singles") {
        const next = toSlipSelection(pick, DEFAULT_UNITS);
        setSelections((curr) => {
          if (curr.some((s) => s.id === next.id)) return curr;
          return [...curr, next];
        });
        setPendingConflict(null);
        return;
      }

      // Parlay: enforce findConflict.
      setSelections((curr) => {
        const conflict = findConflict(curr, pick);
        if (!conflict) {
          setPendingConflict(null);
          return [...curr, toSlipSelection(pick, parlayUnits)];
        }
        if (conflict.kind === "duplicate") {
          setPendingConflict(null);
          return curr;
        }
        setPendingConflict({ conflict, pick });
        return curr;
      });
    },
    [mode, parlayUnits, removeSelection, selectedKeys],
  );

  const resolveConflictReplace = useCallback(() => {
    setPendingConflict((pending) => {
      if (!pending) return null;
      const { conflict, pick } = pending;
      setSelections((curr) => {
        const next = [...curr];
        next[conflict.index] = toSlipSelection(pick, parlayUnits);
        return next;
      });
      return null;
    });
  }, [parlayUnits]);

  const resolveConflictCancel = useCallback(() => {
    setPendingConflict(null);
  }, []);

  const keepUnlogged = useCallback(
    (submittedIds: readonly string[], unwrittenIndexes: readonly number[]) => {
      setSelections((curr) =>
        selectionsAfterBulkSubmit(curr, submittedIds, unwrittenIndexes),
      );
      setPendingConflict(null);
    },
    [],
  );

  const clearSlip = useCallback(() => {
    setSelections([]);
    setParlayUnitsState(DEFAULT_UNITS);
    setParlayIsSupermax(false);
    setPendingConflict(null);
  }, []);

  const setParlaySupermax = useCallback((isSupermax: boolean) => {
    setParlayIsSupermax(isSupermax);
    setParlayUnitsState(isSupermax ? SUPERMAX_UNITS : DEFAULT_UNITS);
  }, []);

  const setSelectionUnits = useCallback((id: string, units: number) => {
    const nextUnits = clampPredictionUnits(units);
    setSelections((curr) =>
      curr.map((s) => (s.id === id ? { ...s, units: nextUnits } : s)),
    );
  }, []);

  const setSelectionNotes = useCallback((id: string, notes: string) => {
    setSelections((curr) =>
      curr.map((selection) =>
        selection.id === id ? { ...selection, notes } : selection,
      ),
    );
  }, []);

  const setSelectionNotesPublic = useCallback(
    (id: string, notesPublic: boolean) => {
      setSelections((curr) =>
        curr.map((selection) =>
          selection.id === id ? { ...selection, notesPublic } : selection,
        ),
      );
    },
    [],
  );

  const setSelectionSupermax = useCallback(
    (id: string, isSupermax: boolean) => {
      setSelections((curr) =>
        curr.map((selection) =>
          selection.id === id
            ? {
                ...selection,
                isSupermax,
                units: isSupermax ? SUPERMAX_UNITS : DEFAULT_UNITS,
              }
            : selection.isSupermax
              ? {
                  ...selection,
                  isSupermax: false,
                  units: DEFAULT_UNITS,
                }
              : selection,
        ),
      );
    },
    [],
  );

  const value = useMemo<SlipStoreValue>(
    () => ({
      mode,
      selections,
      parlayUnits,
      parlayIsSupermax,
      selectedKeys,
      pendingConflict,
      internalConflicts,
      setMode,
      setParlayUnits,
      setParlaySupermax,
      setSelectionUnits,
      setSelectionNotes,
      setSelectionNotesPublic,
      setSelectionSupermax,
      togglePick,
      removeSelection,
      clearSlip,
      keepUnlogged,
      resolveConflictReplace,
      resolveConflictCancel,
    }),
    [
      mode,
      selections,
      parlayUnits,
      parlayIsSupermax,
      selectedKeys,
      pendingConflict,
      internalConflicts,
      setMode,
      setParlayUnits,
      setParlaySupermax,
      setSelectionUnits,
      setSelectionNotes,
      setSelectionNotesPublic,
      setSelectionSupermax,
      togglePick,
      removeSelection,
      clearSlip,
      keepUnlogged,
      resolveConflictReplace,
      resolveConflictCancel,
    ],
  );

  return (
    <SlipStoreContext.Provider value={value}>
      {children}
    </SlipStoreContext.Provider>
  );
}

export function useSlipStore(): SlipStoreValue {
  const ctx = useContext(SlipStoreContext);
  if (!ctx) {
    throw new Error("useSlipStore must be used within SlipStoreProvider");
  }
  return ctx;
}
