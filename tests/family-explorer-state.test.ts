import { describe, expect, it } from "vitest";
import {
  explorerReducer,
  initialExplorerState,
  maximumWindowStart,
  type ExplorerState,
} from "../client/src/lib/family/explorerState";

function selectedBranch(): ExplorerState {
  let state = explorerReducer(initialExplorerState, {
    type: "resize",
    size: 3,
  });
  state = explorerReducer(state, { type: "start", id: "william-i" });
  ["henry-i", "matilda", "henry-ii", "richard-i"].forEach((id, i) => {
    state = explorerReducer(state, { type: "select", id, depth: i + 1 });
  });
  return state;
}

describe("selected generation branch", () => {
  it("scrolls without discarding parents, siblings' selection point or descendants", () => {
    const state = selectedBranch();
    expect(state.windowStart).toBe(3);
    const earlier = explorerReducer(state, { type: "back" });
    expect(earlier.windowStart).toBe(2);
    expect(earlier.path).toBe(state.path);
    const later = explorerReducer(earlier, { type: "forward" });
    expect(later.windowStart).toBe(3);
    expect(later.path).toBe(state.path);
  });
  it("inspects a sibling without changing the branch or window", () => {
    const state = selectedBranch();
    const inspected = explorerReducer(state, { type: "inspect", id: "adela" });
    expect(inspected.focusedId).toBe("adela");
    expect(inspected.path).toBe(state.path);
    expect(inspected.windowStart).toBe(state.windowStart);
    expect(inspected.windowSize).toBe(state.windowSize);
  });
  it("selecting a sibling replaces later descendants only", () => {
    const next = explorerReducer(selectedBranch(), {
      type: "select",
      id: "adela",
      depth: 1,
    });
    expect(next.path).toEqual(["william-i", "adela"]);
    expect(next.windowStart).toBe(0);
  });
  it("breadcrumb visits preserve the later selections", () => {
    const state = selectedBranch();
    const next = explorerReducer(state, { type: "visit", depth: 1 });
    expect(next.focusedId).toBe("henry-i");
    expect(next.path).toBe(state.path);
    expect(next.windowStart).toBe(1);
  });
  it("selecting an already selected person keeps deeper descendants", () => {
    const state = selectedBranch();
    const next = explorerReducer(state, {
      type: "select",
      id: "henry-i",
      depth: 1,
    });
    expect(next.path).toBe(state.path);
    expect(next.windowStart).toBe(state.windowStart);
    expect(next.focusedId).toBe("henry-i");
  });
  it("parent re-rooting deliberately starts a new branch", () => {
    const next = explorerReducer(selectedBranch(), {
      type: "start",
      id: "matilda-flanders",
    });
    expect(next.path).toEqual(["matilda-flanders"]);
    expect(next.windowStart).toBe(0);
    expect(next.focusedId).toBe("matilda-flanders");
  });
  it("narrowing columns for the information drawer retains current window start", () => {
    const state = selectedBranch();
    const next = explorerReducer(state, { type: "resize", size: 2 });
    expect(next.path).toBe(state.path);
    expect(next.windowStart).toBe(state.windowStart);
  });
  it("widening the window only clamps its start, never drops the branch", () => {
    const state = selectedBranch();
    const next = explorerReducer(state, { type: "resize", size: 6 });
    expect(next.path).toBe(state.path);
    expect(next.windowStart).toBe(0);
    expect(maximumWindowStart(next)).toBe(0);
  });
  it.each([0, 7, 2.5, NaN])("ignores unsupported window size %s", size => {
    const state = selectedBranch();
    expect(explorerReducer(state, { type: "resize", size })).toBe(state);
  });
  it("protects the selected path from invalid depth or cycles", () => {
    const state = selectedBranch();
    expect(
      explorerReducer(state, { type: "select", id: "william-i", depth: 3 })
    ).toBe(state);
    expect(
      explorerReducer(state, { type: "select", id: "someone", depth: 7 })
    ).toBe(state);
    expect(explorerReducer(state, { type: "visit", depth: -1 })).toBe(state);
  });
  it("scrolling stays within available generations", () => {
    const state = selectedBranch();
    expect(explorerReducer(state, { type: "forward" }).windowStart).toBe(
      maximumWindowStart(state)
    );
    const root = explorerReducer(state, { type: "start", id: "william-i" });
    expect(explorerReducer(root, { type: "back" }).windowStart).toBe(0);
  });
});
