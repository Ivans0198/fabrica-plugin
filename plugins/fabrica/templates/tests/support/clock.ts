/**
 * The instant every test pretends it is. Change the value if you like, never
 * make it the real clock.
 *
 * A screenshot that shows "today", "in 12 days" or "2 min ago" changes every
 * day (admin #128), and a unit test that formats the current minute fails when
 * the minute turns (admin #130). Read this one instant everywhere:
 * - the browser: `await page.clock.setFixedTime(E2E_NOW)` before `page.goto`;
 * - unit tests: `vi.useFakeTimers({ toFake: ["Date"] })` and
 *   `vi.setSystemTime(E2E_NOW)`;
 * - a mock backend that runs in the dev server, out of the browser's reach:
 *   pass it in `webServer.env` of playwright.config.ts
 *   (`MOCK_TODAY: E2E_NOW.toISOString()`) and read that variable.
 */
export const E2E_NOW = new Date("2026-03-10T13:30:00Z");
