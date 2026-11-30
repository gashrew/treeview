export interface ExplorerState {
  path: string[];
  windowStart: number;
  windowSize: number;
  focusedId: string;
}

export type ExplorerAction =
  | { type: "start"; id: string }
  | { type: "select"; id: string; depth: number }
  | { type: "inspect"; id: string }
  | { type: "visit"; depth: number }
  | { type: "resize"; size: number }
  | { type: "back" }
  | { type: "forward" };

export const initialExplorerState: ExplorerState = {
  path: [],
  windowStart: 0,
  windowSize: 4,
  focusedId: "",
};

export function maximumWindowStart(state: ExplorerState): number {
  return Math.max(0, state.path.length + 1 - state.windowSize);
}

export function explorerReducer(
  state: ExplorerState,
  action: ExplorerAction
): ExplorerState {
  switch (action.type) {
    case "start":
      return {
        ...state,
        path: action.id ? [action.id] : [],
        focusedId: action.id,
        windowStart: 0,
      };
    case "inspect":
      // Information-only inspection must never alter the generation branch/window.
      return { ...state, focusedId: action.id };
    case "select": {
      if (
        !Number.isInteger(action.depth) ||
        action.depth < 0 ||
        action.depth > state.path.length ||
        !action.id
      )
        return state;
      if (state.path.slice(0, action.depth).includes(action.id)) return state;
      if (state.path[action.depth] === action.id)
        return { ...state, focusedId: action.id };
      const path = [...state.path.slice(0, action.depth), action.id];
      return {
        ...state,
        path,
        focusedId: action.id,
        windowStart: Math.max(0, path.length + 1 - state.windowSize),
      };
    }
    case "visit":
      if (
        !Number.isInteger(action.depth) ||
        action.depth < 0 ||
        action.depth >= state.path.length
      )
        return state;
      return {
        ...state,
        focusedId: state.path[action.depth],
        windowStart: Math.max(
          0,
          Math.min(action.depth, maximumWindowStart(state))
        ),
      };
    case "resize": {
      if (!Number.isInteger(action.size) || action.size < 1 || action.size > 6)
        return state;
      return {
        ...state,
        windowSize: action.size,
        windowStart: Math.max(
          0,
          Math.min(state.windowStart, state.path.length + 1 - action.size)
        ),
      };
    }
    case "back":
      return { ...state, windowStart: Math.max(0, state.windowStart - 1) };
    case "forward":
      return {
        ...state,
        windowStart: Math.min(maximumWindowStart(state), state.windowStart + 1),
      };
  }
}
