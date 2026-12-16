import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { availableParallelism } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { load } from 'cheerio';
import { PDFDocument, PDFHexString, PDFName } from 'pdf-lib';
import TurndownService from 'turndown';
import { gfm } from 'turndown-plugin-gfm';
import { chromium } from '@playwright/test';
import serveHandler from 'serve-handler';

const out = resolve('out');
const downloads = join(out, 'downloads');
const markdown = new TurndownService({ headingStyle: 'atx', codeBlockStyle: 'fenced', bulletListMarker: '-' });
markdown.use(gfm);
markdown.remove(['svg', 'style', 'script']);
markdown.addRule('documentCode', {
  filter: 'pre',
  replacement(_, node) {
    const code = node.textContent;
    const longest = Math.max(2, ...Array.from(code.matchAll(/`+/g), ([match]) => match.length));
    const fence = '`'.repeat(longest + 1);
    return `\n\n${fence}\n${code.trimEnd()}\n${fence}\n\n`;
  },
});
const docsOrigin = 'https://docs.zsvirt.io';
const css = await readFile(new URL('./content/document-pdf.css', import.meta.url), 'utf8');
const locales = {
  zh: { lang: 'zh-CN', title: 'ZSvirt 文档', description: '产品文档与 API 参考' },
  en: { lang: 'en', title: 'ZSvirt Documentation', description: 'Product documentation and API reference' },
};

function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character]);
}

async function* htmlFiles(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* htmlFiles(path);
    if (entry.isFile() && entry.name.endsWith('.html')) yield path;
  }
}

async function readDocument(file, lang) {
  const $ = load(await readFile(file, 'utf8'));
  const source = $('.doc-title-row').attr('data-document-source');
  if (!source) return null; // Compatibility redirects have no article.

  const parts = source.split('/').map(decodeURIComponent);
  if (!['docs', 'api-reference'].includes(parts[0]) || parts[1] !== lang || parts.length < 3 ||
      parts.some((part) => !part || part === '.' || part === '..' || /[/\\]/.test(part))) {
    throw new Error(`Invalid document source in ${file}: ${source}`);
  }
  const markdownPath = join(downloads, 'markdown', `${parts.join('/')}.txt`);
  const pdfPath = join(downloads, 'pdf', `${parts.join('/')}.pdf`);
  await mkdir(dirname(markdownPath), { recursive: true });
  const pagePath = relative(out, file).replace(/(?:\/index)?\.html$/, '');
  const url = new URL(`/${pagePath}`, docsOrigin);
  const page = $('#nd-page');
  const prose = page.children('.prose');
  if (prose.length !== 1) throw new Error(`Missing document body in ${file}`);
  const title = page.find('.doc-title-row h1').text();
  const description = page.children('p').first().text();
  prose.find('script, iframe, style, noscript, button, [role="tablist"], [aria-hidden="true"], [hidden]').remove();
  prose.find('h1 a, h2 a, h3 a, h4 a, h5 a, h6 a').each((_, anchor) => {
    if ($(anchor).attr('href')?.startsWith('#')) $(anchor).replaceWith($(anchor).contents());
  });
  prose.find('pre .line').each((_, line) => {
    // Shiki emits line breaks between line spans. Keep just the span layout in print.
    if (line.next?.type === 'text' && line.next.data === '\n') $(line.next).remove();
  });
  prose.find('a[href]').each((_, anchor) => {
    const href = new URL($(anchor).attr('href'), url);
    if (['http:', 'https:', 'mailto:', 'tel:'].includes(href.protocol)) $(anchor).attr('href', href.href);
    else $(anchor).removeAttr('href');
  });
  prose.find('img').each((_, image) => {
    const node = $(image);
    const src = node.attr('src');
    if (src) {
      const imageUrl = new URL(src, url);
      node.attr('src', imageUrl.origin === docsOrigin ? imageUrl.pathname : imageUrl.href);
    }
    node.removeAttr('loading srcset sizes');
  });

  const body = prose.clone();
  body.find('img[src]').each((_, image) => {
    $(image).attr('src', new URL($(image).attr('src'), url).href);
  });
  body.find('pre .line').each((_, line) => $(line).after('\n'));
  const text = markdown.turndown(`<h1>${escapeHtml(title)}</h1><p>${escapeHtml(description)}</p>${body.html()}`);
  await writeFile(markdownPath, `${text}\n`);

  const html = `<article><h1>${escapeHtml(title)}</h1><p class="source"><a href="${escapeHtml(url.href)}">${escapeHtml(url.href)}</a></p>${description ? `<p class="description">${escapeHtml(description)}</p>` : ''}${prose.html()}</article>`;
  return { parts, pdfPath, html, title };
}

async function runInPool(context, items, task, size) {
  const work = items.values();
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    const page = await context.newPage();
    try {
      for (const item of work) await task(page, item);
    } finally {
      await page.close();
    }
  }));
}

async function print(page, origin, edition, title, html) {
  if (page.url() !== `${origin}/`) await page.goto(origin, { waitUntil: 'domcontentloaded' });
  await page.setContent(`<!doctype html><html lang="${edition.lang}"><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${css}</style><body>${html}</body></html>`, {
    waitUntil: 'domcontentloaded',
    timeout: 60_000,
  });
  const pendingImages = await page.evaluate(async () => {
    const images = Array.from(document.images);
    let deadline;
    await Promise.race([
      Promise.allSettled(images.map((image) => image.decode())),
      new Promise((done) => { deadline = setTimeout(done, 15_000); }),
    ]);
    clearTimeout(deadline);
    return images.filter((image) => !image.complete).map((image) => image.src);
  });
  if (pendingImages.length) throw new Error(`Image load timed out: ${pendingImages[0]}`);
  return page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true, timeout: 60_000 });
}

async function printWithRetry(page, origin, edition, title, html) {
  try {
    return await print(page, origin, edition, title, html);
  } catch (error) {
    console.warn(`[document-exports] Retrying ${title}: ${error.message}`);
    const freshPage = await page.context().newPage();
    try {
      return await print(freshPage, origin, edition, title, html);
    } finally {
      await freshPage.close();
    }
  }
}

async function writePdf(bytes, path) {
  const pdf = await PDFDocument.load(bytes, { updateMetadata: false });
  const date = new Date(0); // Keep unchanged downloads stable across releases.
  pdf.setCreationDate(date);
  pdf.setModificationDate(date);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, await pdf.save());
}

function appendBookmarks(source, pages, bookmarks) {
  const targets = new Map(source.getPages().map((page, i) => [page.ref, pages[i].ref]));
  const root = source.catalog.lookup(PDFName.of('Outlines'));
  let chapter = root?.lookup(PDFName.of('First'));
  while (chapter) {
    const destination = chapter.lookup(PDFName.of('Dest'));
    const target = targets.get(destination?.get(0));
    if (target) bookmarks.push({ target, title: chapter.lookup(PDFName.of('Title')).decodeText() });
    chapter = chapter.lookup(PDFName.of('Next'));
  }
}

function writeBookmarks(pdf, bookmarks) {
  if (!bookmarks.length) throw new Error('The site PDF has no document bookmarks');
  const { context } = pdf;
  const outline = context.obj({ Type: 'Outlines', Count: bookmarks.length });
  const parent = context.register(outline);
  const refs = bookmarks.map(() => context.nextRef());
  bookmarks.forEach(({ target, title }, i) => {
    context.assign(refs[i], context.obj({
      Title: PDFHexString.fromText(title), Parent: parent,
      Dest: [target, 'Fit'], Prev: refs[i - 1], Next: refs[i + 1],
    }));
  });
  outline.set(PDFName.of('First'), refs[0]);
  outline.set(PDFName.of('Last'), refs.at(-1));
  pdf.catalog.set(PDFName.of('Outlines'), parent);
}

async function printEdition(context, origin, lang, documents) {
  const edition = locales[lang];
  const cover = `<section class="cover"><h1>${edition.title}</h1><p>${edition.description}</p><p><a href="${docsOrigin}">${docsOrigin}</a></p></section>`;
  const big = await PDFDocument.create({ updateMetadata: false });
  big.setTitle(edition.title);
  big.setLanguage(edition.lang);
  const bookmarks = [];
  const page = await context.newPage();
  try {
    const batchSize = 45;
    for (let start = 0; start < documents.length; start += batchSize) {
      const chapters = documents.slice(start, start + batchSize).map(({ html }) => html).join('');
      const source = await PDFDocument.load(await printWithRetry(page, origin, edition, edition.title, (start === 0 ? cover : '') + chapters));
      const pages = await big.copyPages(source, source.getPageIndices());
      for (const chapter of pages) big.addPage(chapter);
      appendBookmarks(source, pages, bookmarks);
    }
    writeBookmarks(big, bookmarks);
    await writeFile(join(downloads, `zsvirt-docs-${lang}.pdf`), await big.save());
    console.info(`[document-exports] ${lang} edition: ${documents.length} documents, ${big.getPageCount()} PDF pages`);
  } finally {
    await page.close();
  }
}

async function main() {
  await mkdir(downloads, { recursive: true });
  const server = createServer((request, response) => {
    if (request.url === '/') {
      response.setHeader('Content-Type', 'text/html');
      response.end('<!doctype html>');
      return;
    }
    void serveHandler(request, response, { public: out, directoryListing: false });
  });
  await new Promise((done, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', done);
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await chromium.launch();
    const context = await browser.newContext();
    // Static export assets are served from the build above. External links stay clickable in the PDF.
    await context.route((url) => url.origin !== origin, (route) => route.abort());
    const documentsByLanguage = new Map();
    for (const lang of Object.keys(locales)) {
      const documents = [];
      const root = join(out, lang === 'en' ? 'en/docs' : 'docs');
      for await (const path of htmlFiles(root)) {
        const document = await readDocument(path, lang);
        if (document) documents.push(document);
      }
      const indexPath = `${root}.html`;
      const index = await readDocument(indexPath, lang).catch((error) => {
        if (error.code === 'ENOENT' && error.path === indexPath) return null;
        throw error;
      });
      if (index) documents.push(index);
      if (!documents.length) throw new Error(`No rendered documents found for ${lang}`);
      documents.sort((a, b) => {
        const key = ({ parts }) => `${parts[0] === 'docs' ? 0 : 1}/${parts.slice(2).join('/').replace(/(^|\/)index\.mdx?$/, '$1')}`;
        return key(a).localeCompare(key(b), 'en', { numeric: true });
      });
      documentsByLanguage.set(lang, documents);
      console.info(`[document-exports] ${lang} Markdown: ${documents.length} documents`);
    }
    const workers = Math.max(1, Math.min(6, availableParallelism() - 2));
    await Promise.all([
      ...Array.from(documentsByLanguage, ([lang, documents]) => printEdition(context, origin, lang, documents)),
      runInPool(context, Array.from(documentsByLanguage, ([lang, documents]) => documents.map((document) => ({ lang, document }))).flat(), async (page, { lang, document }) => {
        const bytes = await printWithRetry(page, origin, locales[lang], document.title, document.html);
        await writePdf(bytes, document.pdfPath);
      }, workers),
    ]);
  } finally {
    try {
      await browser?.close();
    } finally {
      server.close();
    }
  }
}

await main();
