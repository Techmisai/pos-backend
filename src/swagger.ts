export const swaggerSpec = {
  openapi: "3.0.0",
  info: {
    title: "POS Backend API",
    version: "1.0.0",
    description: "Local-first Restaurant POS Backend (V1.0)",
  },
  servers: [
    {
      url: "http://localhost:3000",
    },
  ],
  paths: {
    // ───── HEALTH & SYNC ─────
    "/health": {
      get: {
        summary: "Health check",
        responses: {
          200: { description: "Server & DB healthy" },
        },
      },
    },
    "/sync/health": {
      get: {
        summary: "POS sync health",
        responses: {
          200: { description: "Sync status" },
        },
      },
    },

    // ───── ORDERS ─────
    "/orders": {
      post: {
        summary: "Create order",
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  orderType: { type: "string", example: "DINE_IN" },
                  tableNo: { type: "string", example: "T1" },
                },
              },
            },
          },
        },
        responses: { 200: { description: "Order created" } },
      },
    },

    "/orders/{orderId}/items": {
      post: {
        summary: "Add item to order",
        parameters: [
          { name: "orderId", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  menuItemId: { type: "string" },
                  qty: { type: "number" },
                  price: { type: "number" },
                },
              },
            },
          },
        },
        responses: { 200: { description: "Item added" } },
      },
    },

    "/orders/{orderId}/status": {
      patch: {
        summary: "Update order status",
        parameters: [
          { name: "orderId", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  status: { type: "string", example: "READY" },
                },
              },
            },
          },
        },
        responses: { 200: { description: "Status updated" } },
      },
    },

    "/orders/{orderId}/override-complete": {
      post: {
        summary: "POS override complete order",
        parameters: [
          { name: "orderId", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  reason: { type: "string" },
                },
              },
            },
          },
        },
        responses: { 200: { description: "Order completed by override" } },
      },
    },

    "/orders/{orderId}/cancel": {
      post: {
        summary: "Cancel order",
        parameters: [
          { name: "orderId", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  reason: { type: "string" },
                },
              },
            },
          },
        },
        responses: { 200: { description: "Order cancelled" } },
      },
    },

    // ───── BILLING ─────
    "/orders/{orderId}/bill": {
      post: {
        summary: "Create bill from order",
        parameters: [
          { name: "orderId", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Bill created" } },
      },
    },

    "/bills/{billId}/payments": {
      post: {
        summary: "Add payment",
        parameters: [
          { name: "billId", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  amount: { type: "number" },
                  mode: { type: "string", example: "CASH" },
                },
              },
            },
          },
        },
        responses: { 200: { description: "Payment added" } },
      },
    },

    "/bills/{billId}/cancel": {
      post: {
        summary: "Cancel bill (refund)",
        parameters: [
          { name: "billId", in: "path", required: true, schema: { type: "string" } },
        ],
        requestBody: {
          required: true,
          content: {
            "application/json": {
              schema: {
                type: "object",
                properties: {
                  reason: { type: "string" },
                },
              },
            },
          },
        },
        responses: { 200: { description: "Bill cancelled" } },
      },
    },

    "/bills/{billId}/print": {
      post: {
        summary: "Print bill (non-blocking)",
        parameters: [
          { name: "billId", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Print requested" } },
      },
    },

    // ───── MENU ─────
    "/menu/items": {
      get: {
        summary: "List menu items",
        parameters: [
          { name: "session", in: "query", schema: { type: "string" } },
        ],
        responses: { 200: { description: "Menu list" } },
      },
      post: {
        summary: "Create menu item",
        responses: { 200: { description: "Menu item created" } },
      },
    },

    "/menu/items/{id}": {
      patch: {
        summary: "Edit menu item",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Menu item updated" } },
      },
    },

    "/menu/items/{id}/enable": {
      patch: {
        summary: "Enable / Disable menu item (POS)",
        parameters: [
          { name: "id", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Menu item toggled" } },
      },
    },

    // ───── SESSIONS ─────
    "/sessions/current": {
      get: {
        summary: "Get current session",
        responses: { 200: { description: "Current session" } },
      },
    },

    "/sessions/switch": {
      post: {
        summary: "Switch session",
        responses: { 200: { description: "Session switched" } },
      },
    },

    // ───── REPORTS ─────
    "/reports/day-closes": {
      get: {
        summary: "List day closes",
        responses: { 200: { description: "Day close list" } },
      },
    },

    "/reports/sales": {
      get: {
        summary: "Sales summary",
        parameters: [
          { name: "from", in: "query", schema: { type: "string" } },
          { name: "to", in: "query", schema: { type: "string" } },
        ],
        responses: { 200: { description: "Sales summary" } },
      },
    },

    "/reports/audit": {
      get: {
        summary: "Audit logs",
        responses: { 200: { description: "Audit list" } },
      },
    },

    // ───── KDS ─────
    "/kds/items/{menuItemId}": {
      patch: {
        summary: "KDS enable / disable item",
        parameters: [
          { name: "menuItemId", in: "path", required: true, schema: { type: "string" } },
        ],
        responses: { 200: { description: "Item availability changed" } },
      },
    },
  },
};