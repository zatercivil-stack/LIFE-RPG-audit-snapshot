import type { Metadata, Viewport } from "next";
import "./globals.css";
import ServiceWorkerRegistration from "./service-worker-registration";

export const metadata: Metadata = {
  title: "LIFE RPG — Твоя жизнь, твоя история",
  description: "Преврати реальные цели в миссии. Создай собственную историю и развивай персонажа.",
  applicationName: "LIFE RPG",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#10191d",
  colorScheme: "dark",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ru">
      <body><ServiceWorkerRegistration />{children}</body>
    </html>
  );
}
