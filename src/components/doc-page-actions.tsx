'use client';

import { BookOpen, Check, ChevronDown, Copy, ExternalLink, FileDown, FileText, Link2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { Locale } from '@/lib/i18n';
import type { documentExports } from '@/lib/document-links';

const labels = {
  zh: {
    copyPage: '复制页面', copyPageHint: '复制此页的 Markdown',
    markdown: '查看 Markdown', markdownHint: '打开纯文本版本',
    pagePdf: '下载本页 PDF', pagePdfHint: '当前文档 · 简体中文',
    sitePdf: '下载整站 PDF', sitePdfHint: '简体中文文档与 API 参考',
    copyLink: '复制链接', copyLinkHint: '分享当前页面',
    github: '在 GitHub 查看原文', githubHint: '查看此页的源文件',
    menu: '更多页面操作', copied: '已复制', failed: '复制失败，请重试',
  },
  en: {
    copyPage: 'Copy page', copyPageHint: 'Copy this page as Markdown',
    markdown: 'View Markdown', markdownHint: 'Open the plain-text version',
    pagePdf: 'Download page PDF', pagePdfHint: 'Current document · English',
    sitePdf: 'Download site PDF', sitePdfHint: 'English docs and API reference',
    copyLink: 'Copy link', copyLinkHint: 'Share the current page',
    github: 'View source on GitHub', githubHint: 'Open this page’s source file',
    menu: 'More page actions', copied: 'Copied', failed: 'Copy failed. Try again.',
  },
};

export function sitePdfUrl(locale: Locale) {
  return `/downloads/zsvirt-docs-${locale}.pdf`;
}

export function DocPageActions({ locale, exports }: {
  locale: Locale;
  exports: ReturnType<typeof documentExports>;
}) {
  const copy = labels[locale];
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popover = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<'page' | 'link' | 'error' | null>(null);

  useEffect(() => {
    if (!status) return;
    const timer = window.setTimeout(() => setStatus(null), 2500);
    return () => window.clearTimeout(timer);
  }, [status]);

  async function copyToClipboard(kind: 'page' | 'link') {
    setStatus(null);
    try {
      if (kind === 'link') {
        await navigator.clipboard.writeText(window.location.href);
      } else {
        const markdownUrl = new URL(exports.markdownUrl, window.location.origin);
        if (markdownUrl.origin !== window.location.origin || !markdownUrl.pathname.startsWith('/downloads/markdown/')) {
          throw new Error('Invalid document Markdown URL');
        }
        const markdown = fetch(new Request(markdownUrl, { mode: 'same-origin' })).then((response) => {
          if (!response.ok) throw new Error(`Markdown HTTP ${response.status}`);
          return response.text();
        });
        if (typeof ClipboardItem === 'function' && typeof navigator.clipboard.write === 'function') {
          await navigator.clipboard.write([
            new ClipboardItem({ 'text/plain': markdown.then((text) => new Blob([text], { type: 'text/plain' })) }),
          ]);
        } else {
          await navigator.clipboard.writeText(await markdown);
        }
      }
      setStatus(kind);
    } catch {
      setStatus('error');
    }
  }

  function closePopover() {
    popover.current?.hidePopover();
    trigger.current?.focus();
  }

  function positionPopover() {
    const rect = trigger.current?.getBoundingClientRect();
    if (!rect) return;
    popover.current?.style.setProperty('--doc-actions-right', `${window.innerWidth - rect.right}px`);
    popover.current?.style.setProperty('--doc-actions-top', `${rect.bottom + 5}px`);
  }

  return (
    <div className="doc-page-actions">
      <div className="doc-action-split">
        <button type="button" onClick={() => void copyToClipboard('page')}>
          {status === 'page' ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {status === 'page' ? copy.copied : copy.copyPage}
        </button>
        <button type="button" ref={trigger} popoverTarget={id} aria-label={copy.menu} onClick={positionPopover}>
          <ChevronDown aria-hidden="true" />
        </button>
      </div>
      <div ref={popover} id={id} popover="auto" className="doc-action-popover" aria-label={copy.menu}>
        <button type="button" onClick={() => { closePopover(); void copyToClipboard('page'); }}>
          <Copy aria-hidden="true" />
          <span>{copy.copyPage}<small>{copy.copyPageHint}</small></span>
        </button>
        <a href={exports.markdownUrl} target="_blank" rel="noreferrer" onClick={closePopover}>
          <FileText aria-hidden="true" />
          <span>{copy.markdown}<small>{copy.markdownHint}</small></span>
        </a>
        <div className="doc-action-divider" />
        <a href={exports.pdfUrl} download onClick={closePopover}>
          <FileDown aria-hidden="true" />
          <span>{copy.pagePdf}<small>{copy.pagePdfHint}</small></span>
        </a>
        <a href={sitePdfUrl(locale)} download onClick={closePopover}>
          <BookOpen aria-hidden="true" />
          <span>{copy.sitePdf}<small>{copy.sitePdfHint}</small></span>
        </a>
        <div className="doc-action-divider" />
        <button type="button" onClick={() => { closePopover(); void copyToClipboard('link'); }}>
          <Link2 aria-hidden="true" />
          <span>{copy.copyLink}<small>{copy.copyLinkHint}</small></span>
        </button>
        <a href={exports.githubUrl} target="_blank" rel="noreferrer" onClick={closePopover}>
          <ExternalLink aria-hidden="true" />
          <span>{copy.github}<small>{copy.githubHint}</small></span>
        </a>
      </div>
      <span role="status" className="doc-action-status">
        {status === 'error' ? copy.failed : status ? copy.copied : ''}
      </span>
    </div>
  );
}

export function SitePdfLink({ locale }: { locale: Locale }) {
  return (
    <a className="doc-site-pdf" href={sitePdfUrl(locale)} download title={labels[locale].sitePdf} aria-label={labels[locale].sitePdf}>
      <FileDown aria-hidden="true" />
    </a>
  );
}
