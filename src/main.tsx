import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { applyTheme, loadTheme } from "./lib/theme";
import { applyAppearance, loadAllAppearances } from "./lib/appearance";
import "./index.css";

const initialTheme = loadTheme();
applyTheme(initialTheme);
applyAppearance(loadAllAppearances()[initialTheme], initialTheme);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
