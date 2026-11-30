import { describe, expect, it, vi } from "vitest";
import {
  exitMapFullscreen,
  requestMapFullscreen,
} from "../client/src/lib/family/fullscreen";

type FakeDocument = {
  fullscreenEnabled?: boolean;
  fullscreenElement: HTMLElement | null;
  exitFullscreen?: () => Promise<void> | void;
};

type FakeElement = {
  ownerDocument: FakeDocument;
  requestFullscreen?: () => Promise<void> | void;
};

function target(
  document: FakeDocument,
  requestFullscreen?: FakeElement["requestFullscreen"]
): HTMLElement {
  return {
    ownerDocument: document,
    requestFullscreen,
  } as unknown as HTMLElement;
}

describe("family map fullscreen helpers", () => {
  it("returns true when requestFullscreen resolves", async () => {
    const doc: FakeDocument = { fullscreenElement: null };
    const request = vi.fn(() => {
      doc.fullscreenElement = element;
      return Promise.resolve();
    });
    const element = target(doc, request);

    const pending = requestMapFullscreen(element);
    // Native user activation must be consumed synchronously, before awaiting.
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith();
    await expect(pending).resolves.toBe(true);
  });

  it("falls back if a resolved request has not entered fullscreen", async () => {
    const doc: FakeDocument = { fullscreenElement: null };
    const request = vi.fn(() => Promise.resolve());
    const element = target(doc, request);

    await expect(requestMapFullscreen(element)).resolves.toBe(false);
  });

  it("returns false when the request API is missing", async () => {
    const doc: FakeDocument = { fullscreenElement: null };

    await expect(requestMapFullscreen(target(doc))).resolves.toBe(false);
  });

  it("returns false when fullscreen is explicitly disabled", async () => {
    const doc: FakeDocument = {
      fullscreenEnabled: false,
      fullscreenElement: null,
    };
    const request = vi.fn(() => Promise.resolve());

    await expect(requestMapFullscreen(target(doc, request))).resolves.toBe(
      false
    );
    expect(request).not.toHaveBeenCalled();
  });

  it("returns false when the request promise rejects", async () => {
    const doc: FakeDocument = { fullscreenElement: null };
    const request = vi.fn(() => Promise.reject(new Error("denied")));

    await expect(requestMapFullscreen(target(doc, request))).resolves.toBe(
      false
    );
  });

  it("returns false when requestFullscreen throws synchronously", async () => {
    const doc: FakeDocument = { fullscreenElement: null };
    const request = vi.fn(() => {
      throw new Error("not allowed");
    });

    await expect(requestMapFullscreen(target(doc, request))).resolves.toBe(
      false
    );
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("returns false if a resolved request reports another fullscreen element", async () => {
    const other = {} as HTMLElement;
    const doc: FakeDocument = { fullscreenElement: other };
    const request = vi.fn(() => Promise.resolve());

    await expect(requestMapFullscreen(target(doc, request))).resolves.toBe(
      false
    );
  });

  it("exits fullscreen when the target owns it", async () => {
    const doc: FakeDocument = { fullscreenElement: null };
    const element = target(doc);
    const exit = vi.fn(() => Promise.resolve());
    doc.fullscreenElement = element;
    doc.exitFullscreen = exit;

    await expect(exitMapFullscreen(element)).resolves.toBeUndefined();
    expect(exit).toHaveBeenCalledTimes(1);
    expect(exit).toHaveBeenCalledWith();
  });

  it("does not exit an unrelated fullscreen target", async () => {
    const doc: FakeDocument = { fullscreenElement: {} as HTMLElement };
    const exit = vi.fn(() => Promise.resolve());
    doc.exitFullscreen = exit;

    await exitMapFullscreen(target(doc));
    expect(exit).not.toHaveBeenCalled();
  });

  it("gracefully handles an unavailable exit API", async () => {
    const doc: FakeDocument = { fullscreenElement: null };
    const element = target(doc);
    doc.fullscreenElement = element;

    await expect(exitMapFullscreen(element)).resolves.toBeUndefined();
  });

  it("gracefully handles a rejected exit promise", async () => {
    const doc: FakeDocument = { fullscreenElement: null };
    const element = target(doc);
    const exit = vi.fn(() => Promise.reject(new Error("exit failed")));
    doc.fullscreenElement = element;
    doc.exitFullscreen = exit;

    await expect(exitMapFullscreen(element)).resolves.toBeUndefined();
  });
});
