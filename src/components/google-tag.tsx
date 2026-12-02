'use client';

import { docsOrigin } from '@/lib/document-links';
import Script from 'next/script';
import { useEffect, useState } from 'react';

export function GoogleTag({ measurementId }: { measurementId: string }) {
  const [isOfficialOrigin, setIsOfficialOrigin] = useState(false);

  useEffect(() => {
    setIsOfficialOrigin(window.location.origin === docsOrigin);
  }, []);

  if (!isOfficialOrigin) return null;

  return (
    <>
      <Script id="google-tag-init" strategy="afterInteractive">
        {`window.dataLayer = window.dataLayer || [];
window.gtag = function () { window.dataLayer.push(arguments); };
window.gtag('js', new Date());
window.gtag('config', ${JSON.stringify(measurementId)});`}
      </Script>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(measurementId)}`}
        strategy="afterInteractive"
        async
      />
    </>
  );
}
