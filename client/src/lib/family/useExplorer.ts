import { useCallback, useReducer } from "react";
import {
  explorerReducer,
  initialExplorerState,
  maximumWindowStart,
} from "./explorerState";

export function useExplorer() {
  const [state, dispatch] = useReducer(explorerReducer, initialExplorerState);
  const startFrom = useCallback(
    (id: string) => dispatch({ type: "start", id }),
    []
  );
  const select = useCallback(
    (id: string, depth: number) => dispatch({ type: "select", id, depth }),
    []
  );
  const visit = useCallback(
    (depth: number) => dispatch({ type: "visit", depth }),
    []
  );
  const resize = useCallback(
    (size: number) => dispatch({ type: "resize", size }),
    []
  );
  const setFocusedId = useCallback(
    (id: string) => dispatch({ type: "inspect", id }),
    []
  );
  const back = useCallback(() => dispatch({ type: "back" }), []);
  const forward = useCallback(() => dispatch({ type: "forward" }), []);
  return {
    ...state,
    maxStart: maximumWindowStart(state),
    startFrom,
    select,
    visit,
    resize,
    setFocusedId,
    back,
    forward,
  };
}
