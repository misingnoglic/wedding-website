"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

export interface NotificationNavigateDetail {
  pathname: string;
  search: string;
  href: string;
}

export const SW_NOTIFICATION_NAVIGATE_EVENT = "sw:notification-navigate";

export default function ServiceWorkerRegistrar() {
  const router = useRouter();

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    const isLocalhost =
      window.location.hostname === "localhost" ||
      window.location.hostname === "127.0.0.1";

    if (isLocalhost) {
      navigator.serviceWorker.getRegistrations().then((regs) => {
        for (const reg of regs) reg.unregister();
      });
      if ("caches" in window) {
        caches.keys().then((keys) => {
          for (const key of keys) caches.delete(key);
        });
      }
      return;
    }

    navigator.serviceWorker.register("/sw.js").catch((err) => {
      console.error("Service Worker registration failed:", err);
    });
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;

    const handleMessage = (event: MessageEvent) => {
      if (event.data?.type !== "NOTIFICATION_CLICK" || typeof event.data.url !== "string") {
        return;
      }

      event.ports?.[0]?.postMessage({ handled: true });

      let target: URL;
      try {
        target = new URL(event.data.url, window.location.origin);
      } catch {
        return;
      }
      if (target.origin !== window.location.origin) return;

      const href = `${target.pathname}${target.search}${target.hash}`;
      const navEvent = new CustomEvent<NotificationNavigateDetail>(
        SW_NOTIFICATION_NAVIGATE_EVENT,
        {
          detail: { pathname: target.pathname, search: target.search, href },
          cancelable: true,
        }
      );
      window.dispatchEvent(navEvent);

      if (!navEvent.defaultPrevented) {
        router.push(href);
      }
    };

    navigator.serviceWorker.addEventListener("message", handleMessage);
    return () => {
      navigator.serviceWorker.removeEventListener("message", handleMessage);
    };
  }, [router]);

  return null;
}
