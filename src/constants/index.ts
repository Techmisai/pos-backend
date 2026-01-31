export const USER_ROLES = {
  CASHIER_MANAGER: "cashier_manager",
  OWNER: "owner",
  CAPTAIN: "captain",
  KITCHEN_USER: "kitchenUser",
} as const;

export type UserRole =
  typeof USER_ROLES[keyof typeof USER_ROLES];

export const ORDER_TYPES = {
  DINE_IN: "DINE_IN",
  PARCEL: "PARCEL",
  DELIVERY: "DELIVERY",
} as const;

export const ORDER_STATUS = {
  CREATED: "CREATED",
  PREPARING: "PREPARING",
  READY: "READY",
  BILLING: "BILLING",
  COMPLETED: "COMPLETED",
  CANCELLED: "CANCELLED",
} as const;

export const SESSIONS = {
  MORNING: "MORNING",
  AFTERNOON: "AFTERNOON",
  EVENING: "EVENING",
} as const;