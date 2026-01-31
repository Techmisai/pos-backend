import { AsyncLocalStorage } from "async_hooks";

type RequestContext = {
  userId?: string;
};

export const requestContext = new AsyncLocalStorage<RequestContext>();

export function getCurrentUserId(): string | null {
  const store = requestContext.getStore();
  return store?.userId ?? null;
}