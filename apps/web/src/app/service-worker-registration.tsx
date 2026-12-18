"use client";

import { useEffect } from "react";

export default function ServiceWorkerRegistration() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    let cancelled = false;
    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => {
        if (cancelled) return;
        registration.update().catch(() => undefined);
      })
      .catch(() => {
        // The app remains fully usable when service workers are unavailable.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  return null;
}
