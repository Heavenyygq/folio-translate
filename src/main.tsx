import React, { lazy, Suspense, useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { applyTheme, loadTheme } from "./lib/theme";
import { applyAppearance, loadAllAppearances } from "./lib/appearance";
import { isMobileRuntime } from "./lib/ipc";
import "./index.css";

const DesktopApp = lazy(() => import("./App"));
const MobileApp = lazy(() => import("./mobile/MobileApp"));

const initialTheme = loadTheme();
applyTheme(initialTheme);
applyAppearance(loadAllAppearances()[initialTheme], initialTheme);

function RootShell() {
  const [useMobile, setUseMobile] = useState<boolean>(
    () => isMobileRuntime() || (typeof window !== "undefined" && window.innerWidth < 768)
  );

  useEffect(() => {
    if (isMobileRuntime()) return;
    function onResize() {
      setUseMobile(window.innerWidth < 768);
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return (
    <Suspense
      fallback={
        <div className="flex h-[100dvh] w-screen items-center justify-center bg-vellum text-ink">
          <span className="font-editorial text-[20px] font-bold">Folio Translate</span>
        </div>
      }
    >
      {useMobile ? <MobileApp /> : <DesktopApp />}
    </Suspense>
  );
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <RootShell />
  </React.StrictMode>
);
