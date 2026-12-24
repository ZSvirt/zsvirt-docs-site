import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

const base = new URL(process.env.DOC_SITE_URL ?? 'http://127.0.0.1:4322');
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(base.hostname), 'Site E2E must target a local server');
const canonicalOrigin = 'https://docs.zsvirt.io';
const measurementId = process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID;
const editPrefix = 'https://github.com/ZSvirt/zsvirt-docs-site/edit/main/';
const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext();
  const analytics = [];
  await context.route('**/*', async (route) => {
    const url = new URL(route.request().url());
    if (/google-analytics|googletagmanager/.test(url.hostname) || url.pathname === '/api/track') {
      analytics.push(url.href);
      await route.abort();
    } else {
      await route.continue();
    }
  });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  for (const path of ['/', '/docs', '/en/docs', '/docs/install-zsphere', '/en/docs/install-zsphere', '/docs/api-reference/compute/vm/create-vm-instance', '/en/docs/api-reference/compute/vm/create-vm-instance']) {
    const response = await page.goto(new URL(path, base).href, { waitUntil: 'networkidle' });
    assert.equal(response.status(), 200, path);
    assert.equal(new URL(page.url()).origin, base.origin, 'Documentation must remain on its own origin');
    await expect(page.locator('h1').first()).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', `${canonicalOrigin}${path === '/' ? '/docs' : path}`);
    for (const language of ['zh-CN', 'en']) {
      const href = await page.locator(`link[rel="alternate"][hreflang="${language}"]`).getAttribute('href');
      assert.equal(new URL(href).origin, canonicalOrigin);
    }
    const edit = page.locator(`a[href^="${editPrefix}"]`);
    await expect(edit).toBeVisible();
    const sourcePath = decodeURIComponent((await edit.getAttribute('href')).slice(editPrefix.length));
    await access(new URL(`../${sourcePath}`, import.meta.url));
    assert.ok(sourcePath.includes(path.startsWith('/en/') ? '/en/' : '/zh/'));
    if (path.includes('install-zsphere')) assert.ok(sourcePath.endsWith('/install-zsvirt/index.mdx'));
  }
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base.origin });
  for (const path of ['/docs/install-zsphere', '/en/docs/api-reference/compute/vm/create-vm-instance']) {
    const locale = path.startsWith('/en/') ? 'en' : 'zh';
    const url = new URL(path, base);
    await page.goto(url.href, { waitUntil: 'networkidle' });
    const actions = page.locator('.doc-page-actions');
    const trigger = actions.locator('.doc-action-split button').last();
    const menu = actions.locator('[popover]');
    await trigger.click();
    await expect(menu).toBeVisible();
    await expect(menu.locator('a, button')).toHaveCount(6);
    const sourcePath = (await page.locator(`a[href^="${editPrefix}"]`).getAttribute('href')).slice(editPrefix.length);
    await expect(menu.locator('a').last()).toHaveAttribute('href', `https://github.com/ZSvirt/zsvirt-docs-site/blob/main/${sourcePath}`);
    const [markdownPage] = await Promise.all([
      page.waitForEvent('popup'),
      menu.locator('a').first().click(),
    ]);
    await expect(markdownPage.locator('body')).toContainText(`# ${await page.locator('h1').first().textContent()}`);
    const markdown = await markdownPage.locator('body').textContent();
    await markdownPage.close();
    await expect(menu).toBeHidden();
    await actions.locator('.doc-action-split button').first().click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(markdown);

    await trigger.click();
    await menu.locator('button').last().click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(url.href);
    await trigger.click();
    const pdfLinks = await menu.locator('a[download]').evaluateAll((links) => links.map((link) => link.href));
    assert.equal(pdfLinks.length, 2);
    assert.equal(pdfLinks[1], new URL(`/downloads/zsvirt-docs-${locale}.pdf`, base).href);
    await expect(page.locator('.doc-site-pdf:visible')).toHaveAttribute('href', `/downloads/zsvirt-docs-${locale}.pdf`);
    const [download] = await Promise.all([page.waitForEvent('download'), menu.locator('a[download]').first().click()]);
    assert.match(download.suggestedFilename(), /\.pdf$/);
    assert.equal(await download.failure(), null);
    for (const href of pdfLinks) {
      const pdf = await fetch(href, { headers: { Range: 'bytes=0-4' } });
      assert.equal(pdf.status, 206);
      assert.match(pdf.headers.get('content-type'), /^application\/pdf/);
      assert.equal(await pdf.text(), '%PDF-');
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await trigger.click();
    const bounds = await menu.boundingBox();
    assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390);
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  assert.deepEqual(analytics, [], 'Local previews must not send analytics');

  // Serve the preview build at the official origin inside the browser.
  await context.route(`${canonicalOrigin}/**`, async (route) => {
    const url = new URL(route.request().url());
    url.protocol = base.protocol;
    url.host = base.host;
    await route.fulfill({ response: await route.fetch({ url: url.href }) });
  });
  const official = await page.goto(`${canonicalOrigin}/docs`, { waitUntil: 'networkidle' });
  assert.equal(official.status(), 200);
  assert.deepEqual(analytics, measurementId
    ? [`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`]
    : []);
  const configuredIds = await page.evaluate(() =>
    window.dataLayer?.filter((entry) => entry[0] === 'config').map((entry) => entry[1]) ?? []);
  assert.deepEqual(configuredIds, measurementId ? [measurementId] : []);
  assert.deepEqual(errors, []);
  const robots = await fetch(new URL('/robots.txt', base));
  assert.equal(robots.status, 200);
  assert.ok((await robots.text()).includes(`Sitemap: ${canonicalOrigin}/sitemap.xml`));
  const sitemap = await fetch(new URL('/sitemap.xml', base));
  assert.equal(sitemap.status, 200);
  const xml = await sitemap.text();
  for (const path of ['/docs/install-zsphere', '/en/docs/install-zsphere', '/docs/api-reference/compute/vm/create-vm-instance']) {
    assert.ok(xml.includes(`<loc>${canonicalOrigin}${path}</loc>`), path);
  }
  console.info('Standalone documentation entry, metadata, source links and privacy checks passed.');
} finally {
  await browser.close();
}
