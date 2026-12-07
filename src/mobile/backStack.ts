import { useEffect } from "react";

type BackHandler = () => boolean;

const stack: Array<{ id: number; handler: BackHandler }> = [];
let nextId = 1;

declare global {
  interface Window {
    __folioHandleBack?: () => boolean;
  }
}

function dispatchBack(): boolean {
  for (let i = stack.length - 1; i >= 0; i -= 1) {
    if (stack[i].handler()) {
      return true;
    }
  }
  return false;
}

export function installMobileBackBridge(): () => void {
  if (typeof window === "undefined") return () => {};
  window.__folioHandleBack = dispatchBack;

  // Apple HIG iOS left-edge swipe-to-go-back gesture (passive listeners for zero scroll jank)
  const isIos =
    /iPhone|iPad|iPod/i.test(navigator.userAgent || "") ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  let startX = -1;
  let startY = -1;
  let startTime = 0;

  const onTouchStart = (e: TouchEvent) => {
    if (!isIos || e.touches.length !== 1 || stack.length === 0) {
      startX = -1;
      return;
    }
    const t = e.touches[0];
    if (t.clientX <= 28) {
      startX = t.clientX;
      startY = t.clientY;
      startTime = Date.now();
    } else {
      startX = -1;
    }
  };

  const onTouchEnd = (e: TouchEvent) => {
    if (startX < 0 || e.changedTouches.length === 0) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - startX;
    const dy = Math.abs(t.clientY - startY);
    const dt = Date.now() - startTime;
    startX = -1;
    if (dx >= 64 && dy < 48 && dt < 650) {
      dispatchBack();
    }
  };

  if (isIos) {
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
  }

  return () => {
    if (window.__folioHandleBack === dispatchBack) {
      delete window.__folioHandleBack;
    }
    if (isIos) {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
    }
  };
}

/**
 * Registers a LIFO back handler whenever `active` is true.
 * Most recently opened sheet/screen sits at the top of the stack and handles Android edge-swipe back first.
 */
export function useMobileBackHandler(active: boolean, onBack: () => void): void {
  useEffect(() => {
    if (!active) return;
    const id = nextId++;
    stack.push({
      id,
      handler: () => {
        onBack();
        return true;
      },
    });
    return () => {
      const idx = stack.findIndex((item) => item.id === id);
      if (idx !== -1) stack.splice(idx, 1);
    };
  }, [active, onBack]);
}
