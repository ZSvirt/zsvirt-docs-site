import { DevConsoleFilter } from '@/components/dev-console-filter';
import { AppProviders } from '@/components/app-providers';
import { GoogleTag } from '@/components/google-tag';
import type { ReactNode } from 'react';
import './global.css';
import './zsphere-foundation.css';
import './zsphere-shell.css';
import './zsphere-content.css';
import './zsphere-api.css';
import './doc-page-actions.css';

const googleAnalyticsId = process.env.NODE_ENV === 'production'
  ? process.env.NEXT_PUBLIC_GOOGLE_ANALYTICS_ID
  : undefined;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body className="flex min-h-screen flex-col">
        <DevConsoleFilter />
        <AppProviders
          theme={{
            attribute: 'class',
            defaultTheme: 'system',
            enableSystem: true,
          }}
        >
          {children}
        </AppProviders>
        {googleAnalyticsId && <GoogleTag measurementId={googleAnalyticsId} />}
      </body>
    </html>
  );
}
