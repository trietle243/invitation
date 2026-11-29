// Optional development tooling only. No website runtime dependency.
// PLAYWRIGHT_MODULE may point to a local playwright-core index.mjs.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, extname } from 'node:path';

const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ reducedMotion: 'reduce' });
const page = await context.newPage();
const root = resolve(new URL('..', import.meta.url).pathname);
const errors = [];
page.on('pageerror', error => errors.push(error.message));

let broken = false;
let hostile = false;
let missing = false;

const mimeTypes = {
    '.html': 'text/html',
    '.css': 'text/css',
    '.js': 'text/javascript',
    '.mjs': 'text/javascript',
    '.json': 'application/json',
    '.wasm': 'application/wasm'
};

await context.route('https://notebook.test/invitation/**', async route => {
    const file = decodeURIComponent(new URL(route.request().url()).pathname.slice('/invitation/'.length)) || 'index.html';
    if (broken && file === 'data/cafes.json') {
        return route.fulfill({ body: '{bad json', contentType: 'application/json' });
    }
    if (hostile && file === 'data/restaurants.json') {
        return route.fulfill({
            body: JSON.stringify([
                { id: 'safe', name: "Cat's <img src=x onerror=alert(1)>", image: missing ? './assets/missing.png' : null },
                { id: 'other', name: 'Other sample' }
            ]),
            contentType: 'application/json'
        });
    }
    const path = resolve(root, file);
    if (!path.startsWith(root + '/')) return route.fulfill({ status: 404 });
    try {
        const body = await readFile(path);
        await route.fulfill({ body, contentType: mimeTypes[extname(file)] || 'application/octet-stream' });
    } catch {
        await route.fulfill({ status: 404, body: 'Missing' });
    }
});

async function fresh() {
    await page.goto('https://notebook.test/invitation/');
    await page.waitForFunction(() => !document.getElementById('start').disabled);
}

async function runSql(i) {
    await page.locator(`#cell-${i} .run`).click();
    await page.locator(`#cell-${i} .output-row`).waitFor();
}

async function finishAllStages() {
    for (let i = 0; i < 3; i++) {
        await runSql(i);
        await page.locator(`#cell-${i} .sql-pick-radio`).first().check();
        await page.locator(`#cell-${i} .confirm-stage-btn`).click();
    }
    const min = await page.locator('#cell-3 .date-input').getAttribute('min');
    await page.locator('#cell-3 .date-input').fill(min);
    await page.locator('#cell-3 .confirm-stage-btn').click();
}

try {
    await fresh();
    assert.equal(await page.locator('#progress').textContent(), '0 / 4 stages confirmed');
    assert.equal(await page.locator('.cell:visible').count(), 0);

    await page.locator('#start').focus();
    await page.keyboard.press('Enter');
    assert.equal(await page.locator('#env-setup').isVisible(), true);
    assert.match(await page.locator('#env-log').textContent(), /tb_hcmc_restaurant\): 86 rows/);
    assert.equal(await page.locator('#cell-0').isVisible(), true);
    assert.equal(await page.locator('#cell-1').isVisible(), false);
    assert.equal(await page.locator('#cell-0 .confirm-stage-btn').isDisabled(), true);

    // CodeMirror 6 editor and read-only enforcement
    await page.locator('#cell-0 .cm-content').waitFor();
    await page.locator('#cell-0 .cm-content').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('DROP TABLE tb_hcmc_restaurant;');
    await page.keyboard.press('ControlOrMeta+Enter');
    await page.locator('#cell-0 .sql-error-box').waitFor();
    assert.match(await page.locator('#cell-0 .sql-error-box').textContent(), /Read-only mode/);

    // Aggregate query is not confirmable
    await page.locator('#cell-0 .cm-content').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('SELECT COUNT(*) AS total FROM tb_hcmc_restaurant;');
    await page.keyboard.press('Shift+Enter');
    await page.locator('#cell-0 .provenance-note').waitFor();
    assert.equal(await page.locator('#cell-0 .confirm-stage-btn').isDisabled(), true);

    // Reset SQL and complete full flow
    await page.locator('#cell-0 .reset-sql-btn').click();
    await finishAllStages();
    assert.equal(await page.locator('#result tbody td').count(), 5);
    assert.equal(await page.locator('#progress').textContent(), '4 / 4 stages confirmed');

    // Confirmation & copy fallback
    await page.getByRole('button', { name: "Let's gooooo", exact: true }).click();
    await page.evaluate(() =>
        Object.defineProperty(navigator, 'clipboard', {
            configurable: true,
            value: { writeText: async () => { throw Error('blocked'); } }
        })
    );
    await page.locator('#copy-plan').click();
    assert.match(await page.locator('#plan-text').inputValue(), /Restaurant: Baby Spoon/);

    // Responsive check + mobile sidebar drawer
    for (const width of [320, 375, 390, 768, 1440]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `Overflow at ${width}`);
    }
    await page.setViewportSize({ width: 375, height: 900 });
    assert.equal(await page.locator('#sidebar').isVisible(), false);
    await page.locator('#toggle-sidebar').click();
    assert.equal(await page.locator('#sidebar').isVisible(), true);
    await page.locator('#close-sidebar').click();
    assert.equal(await page.locator('#sidebar').isVisible(), false);
    await page.setViewportSize({ width: 1280, height: 900 });

    // Kernel restart preserves confirmed choices; Reset Plan clears everything
    page.once('dialog', d => d.accept());
    await page.locator('#restart').click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#progress').textContent(), '4 / 4 stages confirmed');

    page.once('dialog', d => d.accept());
    await page.locator('#reset-plan').click();
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#progress').textContent(), '0 / 4 stages confirmed');

    // Skip buttons & browse table fallback
    await page.locator('#start').click();
    await runSql(0);
    await page.locator('#cell-0 .sql-pick-radio').first().check();
    await page.locator('#cell-0 .confirm-stage-btn').click();
    await page.locator('#skip-cafe').click();
    await page.locator('#skip-activity').click();
    assert.equal(await page.locator('#cell-3').isVisible(), true);

    // Broken JSON + retry
    broken = true;
    await page.reload();
    await page.locator('#load-error').waitFor();
    broken = false;
    await page.locator('#retry').click();
    await page.waitForFunction(() => !document.getElementById('start').disabled);

    // Hostile literal HTML + missing image fallback in browse table
    hostile = true;
    missing = true;
    await fresh();
    await page.locator('#start').click();
    await page.locator('#cell-0 .browse-toggle').click();
    await page.locator('.image-fallback').waitFor();
    await runSql(0);
    assert.equal(await page.locator('#cell-0 .output-row img').count(), 0);

    assert.deepEqual(errors, []);
    console.log('Browser acceptance checks passed: SQLite WASM, CodeMirror 6, read-only, provenance, progression, restart/reset, skips, unsafe strings, responsive widths.');
} finally {
    await browser.close();
}
