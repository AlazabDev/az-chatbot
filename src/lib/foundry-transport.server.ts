/** Cloud transport intentionally disabled. Kept only for legacy admin RPC compatibility. */
export function foundryBase(): string { throw new Error("FOUNDRY_DISABLED"); }
export async function accessToken(): Promise<string> { throw new Error("FOUNDRY_DISABLED"); }
export async function foundryRequest<T>(_path: string, _init: RequestInit = {}): Promise<T> {
  throw new Error("FOUNDRY_DISABLED");
}
export function foundryCredentialsPresent(): boolean { return false; }
