import Script from 'next/script';
import { GA_MEASUREMENT_ID } from '@/lib/analytics';

// Google Analytics 4 via next/script (afterInteractive — loads after the page
// is interactive so it never blocks First Contentful Paint).
// In development (NODE_ENV !== 'production'), the script loads but GA
// typically filters dev traffic automatically; uncomment the early return
// below if you want to fully disable in dev.

export function Analytics() {
  if (!GA_MEASUREMENT_ID) return null;
  // Uncomment to disable in development:
  // if (process.env.NODE_ENV !== 'production') return null;

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
        strategy="afterInteractive"
      />
      <Script id="ga4-init" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${GA_MEASUREMENT_ID}', {
            send_page_view: true
          });
        `}
      </Script>
    </>
  );
}
