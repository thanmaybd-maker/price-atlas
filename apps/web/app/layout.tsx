import type { Metadata } from 'next';
import './fonts.css';
import './globals.css';
import './atlas-v2.css';
import './home-sketch.css';
import './categories-sketch.css';
import './theme.css';
import './showdown.css';
import './look.css';
export const metadata: Metadata = {
  title: 'PRICE ATLAS — Find your better price',
  description:
    'Search products across Indian and international retailers, compare exact variants, explore recorded prices, and set price targets.',
  robots: { index: false, follow: false },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-IN" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var s=localStorage.getItem('atlas-theme'),t=s==='dark'||s==='light'?s:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t}catch{}",
          }}
        />
      </head>
      <body>
        <a className="skip-link" href="#main-content">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
