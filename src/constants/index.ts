export const USER_ROLES = {
  CASHIER_MANAGER: "cashier_manager",
  OWNER: "owner",
  CAPTAIN: "captain",
  KITCHEN_USER: "kitchenUser",
  WAITER: "waiter"
} as const;

export type UserRole =
  typeof USER_ROLES[keyof typeof USER_ROLES];

export const ORDER_TYPES = {
  DINE_IN: "DINE_IN",
  QO: "QO",
  DELIVERY: "DELIVERY",
} as const;

export const ORDER_STATUS = {
  CREATED: "CREATED",
  PREPARING: "PREPARING",
  READY: "READY",
  BILLING: "BILLING",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
  MERGED: "MERGED",
} as const;

export type OrderStatus =
  typeof ORDER_STATUS[keyof typeof ORDER_STATUS];
  
export const SESSIONS = {
  BREAKFAST: "BREAKFAST",
  LUNCH: "LUNCH",
  DINNER: "DINNER",
} as const;