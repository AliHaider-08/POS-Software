import { useEffect } from "react";
import { api, useApp } from "../lib";

export default function SessionGuard() {
  const userId = useApp((s) => s.user?.id);
  const authRevision = useApp((s) => s.authRevision);
  useEffect(() => {
    if (!userId) return;
    let lastTouch = 0;
    const touch = () => {
      if (Date.now() - lastTouch < 30_000) return;
      lastTouch = Date.now();
      api("session.touch").catch(() => {});
    };
    const events = ["pointerdown", "keydown", "wheel"] as const;
    for (const event of events)
      window.addEventListener(event, touch, { passive: true });
    const interval = window.setInterval(async () => {
      try {
        const status = await api("status");
        if (!status.user && useApp.getState().authRevision === authRevision)
          useApp.getState().setUser(null);
      } catch {
        /* Authentication errors return the workspace to sign-in. */
      }
    }, 15_000);
    return () => {
      clearInterval(interval);
      for (const event of events) window.removeEventListener(event, touch);
    };
  }, [userId, authRevision]);
  return null;
}
