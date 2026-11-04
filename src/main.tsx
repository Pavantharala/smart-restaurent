
// =========================================================
// SMART CAFE - APPLICATION ENTRY
// =========================================================

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "./index.css";
import App from "./App";

// =========================================================
// CONTEXT PROVIDERS
// =========================================================

import { AuthProvider } from "./context/AuthContext";
import { TableProvider } from "./context/TableContext";
import { SettingsProvider } from "./context/SettingsContext";
import { MenuProvider } from "./context/MenuContext";
import { CartProvider } from "./context/CartContext";
import { GamingProvider } from "./context/GamingContext";
import { ReservationProvider } from "./context/ReservationContext";
import { OrderProvider } from "./context/OrderContext";
import { QueueProvider } from "./context/QueueContext";
import { LuckyDrawProvider } from "./context/LuckyDrawContext";
import { CustomerProvider } from "./context/CustomerContext";

// =========================================================
// APPLICATION ENTRY
// =========================================================

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <AuthProvider>
      <CustomerProvider>
      <SettingsProvider>
        <TableProvider>
          <MenuProvider>
            <CartProvider>
              <GamingProvider>
                <ReservationProvider>
                  <OrderProvider>
                    <QueueProvider>
                      <LuckyDrawProvider>
                        <App />
                      </LuckyDrawProvider>
                    </QueueProvider>
                  </OrderProvider>
                </ReservationProvider>
              </GamingProvider>
            </CartProvider>
          </MenuProvider>
        </TableProvider>
      </SettingsProvider>
      </CustomerProvider>
    </AuthProvider>
  </StrictMode>,
);
