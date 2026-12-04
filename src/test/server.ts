import { setupServer } from "msw/node";
import { afterAll, afterEach, beforeAll } from "vitest";

export const server = setupServer();

// MSW is opt-in per test file: importing this module is the opt-in, so the pure
// unit tier and DOM tests that never touch the network skip the MSW boot.
// Unhandled requests still fail loudly (see `src/test/setup.ts` for the guard
// that covers files that have not opted in).
beforeAll(() => server.listen({ onUnhandledRequest: "error" }));
afterEach(() => server.resetHandlers());
afterAll(() => server.close());
