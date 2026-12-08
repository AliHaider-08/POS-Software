import React from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import ErrorBoundary from "./ErrorBoundary";
import "./styles.css";
import "./auth.css";
import "./dashboard.css";
import "./products.css";
import "./categories.css";
import "./udhar.css";
import "./purchases.css";
import "./sales-history.css";
import "./inventory.css";
import "./suppliers.css";
import "./customers.css";
import "./expenses-cash.css";
import "./backups.css";
import "./settings.css";
import "./reports.css";
import "./pos.css";
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
