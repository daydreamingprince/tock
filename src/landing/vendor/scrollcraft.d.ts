export {};

interface ScrollCraftApi {
  mount(root?: Element | Document | null, opts?: unknown): unknown;
  reduce?: boolean;
  instances?: unknown[];
}

declare global {
  interface Window {
    ScrollCraft?: ScrollCraftApi;
  }
}
