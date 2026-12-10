import { defineConfig } from '@playwright/test'
import os from 'node:os'
import path from 'node:path'

// Runs against the RELEASE binary (web files are embedded in it), so `cargo build --release` first.
// cwd is a temp folder on purpose: the server then cannot read the real .env, so the PIN and title below are the only settings.
const PORT = Number(process.env.XG_PORT ?? 8201) // a second run on the same port would share one room and corrupt both
const OUT = path.join(os.tmpdir(), `xg-e2e-${PORT}`)
export default defineConfig({
  testDir: './e2e',
  workers: 1, // one shared server, so tests run one after another
  retries: 0, // a flaky test is a finding, not something to hide
  timeout: 90_000,
  expect: { timeout: 8_000 },
  reporter: [['list'], ['json', { outputFile: path.join(OUT, 'results.json') }], ['html', { outputFolder: path.join(OUT, 'report'), open: 'never' }]],
  outputDir: path.join(OUT, 'artifacts'),
  use: { baseURL: `http://127.0.0.1:${PORT}`, trace: 'retain-on-failure', screenshot: 'only-on-failure', video: 'retain-on-failure' },
  webServer: {
    command: path.resolve('../target/release/xmas-games'), // relative to web/, where the tests run
    cwd: os.tmpdir(),
    url: `http://127.0.0.1:${PORT}/api/info`,
    reuseExistingServer: false,
    env: { XMAS_PORT: String(PORT), XMAS_HOST: '127.0.0.1', XMAS_PIN: '424242', XMAS_MAX_PLAYERS: '4', XMAS_TITLE: 'QA Games', XMAS_SSID: 'QA Wi-Fi', XMAS_WIFI_PASS: 'qa-pass' },
  },
})
