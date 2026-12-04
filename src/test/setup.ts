import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// Keep test defaults independent from a developer's ignored .env.local.
// Individual mock-mode tests can still override this with vi.stubEnv.
vi.stubEnv("VITE_DATA_SOURCE", "api");

// The DOM implementation does not implement scrolling; the public pages scroll
// to a section or to the top on navigation, so give them a harmless no-op.
window.scrollTo = () => undefined;
Element.prototype.scrollIntoView = () => undefined;
// happy-dom omits `window.confirm`; tests spy on it to assert the in-app dialogs
// never fall back to the native prompt. jsdom ships the same "decline" default.
if (typeof window.confirm !== "function") window.confirm = () => false;

// MSW is opt-in: a test file that talks to the network imports `./server`,
// which starts it. Files that have not opted in must still never reach the real
// network, so every request fails the same way MSW's `onUnhandledRequest:
// "error"` fails it. MSW's own interceptors wrap these when a file opts in.
const unmockedNetwork = (target: string): Error =>
  new Error(
    `Unmocked network request to ${target}. Import "src/test/server" in this test file to opt into MSW.`,
  );
globalThis.fetch = (input: RequestInfo | URL) =>
  Promise.reject(unmockedNetwork(String(input instanceof Request ? input.url : input)));
XMLHttpRequest.prototype.send = function send(this: XMLHttpRequest) {
  queueMicrotask(() => {
    this.dispatchEvent(new ProgressEvent("error"));
  });
};

afterEach(() => {
  cleanup();
  // Dashboard controls (scope, map layer) and the auth hint persist in local
  // storage, so one test's choice must never leak into the next.
  window.localStorage.clear();
});
