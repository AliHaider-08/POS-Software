export type Row = Record<string, any>;
export type User = {
  id: number;
  username: string;
  name: string;
  role: "admin" | "cashier";
};
export type Result<T = any> =
  { ok: true; data: T } | { ok: false; error: string };
export type API = {
  call: <T = any>(action: string, payload?: unknown) => Promise<T>;
};
declare global {
  interface Window {
    store: API;
  }
}
