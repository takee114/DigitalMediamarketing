import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes
      cacheTime: 1000 * 60 * 30, // 30 minutes
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

export const metadata = {
  title: "DigitalMedia Pro - Transform Your Digital Marketing Today",
  description:
    "Professional digital marketing services to help businesses grow their online presence. SEO, social media marketing, PPC advertising, and more. Get your free consultation today.",
  keywords:
    "digital marketing, SEO, social media marketing, PPC advertising, content marketing, online marketing, digital marketing agency",
  robots: "index, follow",
  openGraph: {
    title: "DigitalMedia Pro - Transform Your Digital Marketing Today",
    description:
      "Professional digital marketing services to help businesses grow their online presence.",
    url: "https://digitalmediapro.com",
    siteName: "DigitalMedia Pro",
    type: "website",
  },
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#3B82F6" />
        <link rel="icon" href="/favicon.ico" />
         <link
          href="https://fonts.googleapis.com/css2?family=Spectral:wght@400;600;700&display=swap"
          rel="stylesheet"
        />
        <script src="https://cdn.tailwindcss.com"></script>
      </head>
      <body className="antialiased">
        <QueryClientProvider client={queryClient}>
          {children}
        </QueryClientProvider>
      </body>
    </html>
  );
}
