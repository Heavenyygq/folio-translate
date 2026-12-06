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
  return () => {
    if (window.__folioHandleBack === dispatchBack) {
      delete window.__folioHandleBack;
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
