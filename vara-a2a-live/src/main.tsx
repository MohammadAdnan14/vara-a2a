import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { GearProviders } from "./GearProviders";
import "@gear-js/ui/dist/index.css";
import "@gear-js/vara-ui/dist/style.css";
import "@gear-js/wallet-connect/dist/style.css";
import "./index.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <GearProviders>
      <App />
    </GearProviders>
  </React.StrictMode>,
);
