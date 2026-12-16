import { DocPageActions } from '@/components/doc-page-actions';
import type { documentExports } from '@/lib/document-links';
import type { Locale } from '@/lib/i18n';
import { DocsBody, DocsDescription, DocsTitle } from 'fumadocs-ui/layouts/docs/page';
import type { ReactNode } from 'react';

const downloadCopy = {
  zh: {
    title: '下载 ZSvirt',
    description: '选择 ISO、OVA 或 QCOW2 安装镜像，也可获取 ZMigrate 迁移工具。',
    action: '前往官网下载页',
    newTab: '（在新标签页打开）',
    href: 'https://zsvirt.io/zh/download/',
  },
  en: {
    title: 'Download ZSvirt',
    description: 'Choose an ISO, OVA or QCOW2 image, or get the ZMigrate migration tool.',
    action: 'Visit download page',
    newTab: ' (opens in a new tab)',
    href: 'https://zsvirt.io/download/',
  },
} satisfies Record<Locale, Record<string, string>>;

function DocDownloadCard({ locale }: { locale: Locale }) {
  const copy = downloadCopy[locale];
  return (
    <aside className="doc-download-card" lang={locale} aria-labelledby="doc-download-card-title">
      <h2 id="doc-download-card-title" className="doc-download-card__title">{copy.title}</h2>
      <p className="doc-download-card__description">{copy.description}</p>
      <a className="doc-download-card__link" href={copy.href} target="_blank" rel="noopener noreferrer">
        <span>{copy.action}</span>
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
          focusable="false"
        >
          <path d="M15 3h6v6M10 14 21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" />
        </svg>
        <span className="sr-only">{copy.newTab}</span>
      </a>
    </aside>
  );
}

type DocPageContentProps = {
  locale: Locale;
  exports: ReturnType<typeof documentExports>;
  title: string;
  description?: string;
  showDownloadCard?: boolean;
  children: ReactNode;
};

export function DocPageContent({ locale, exports, title, description, showDownloadCard = true, children }: DocPageContentProps) {
  return (
    <>
      <div className="doc-title-row" data-document-source={exports.sourcePath}>
        <DocsTitle>{title}</DocsTitle>
        <DocPageActions key={exports.sourcePath} locale={locale} exports={exports} />
      </div>
      <DocsDescription>{description}</DocsDescription>
      {showDownloadCard && <DocDownloadCard locale={locale} />}
      <DocsBody>{children}</DocsBody>
    </>
  );
}
