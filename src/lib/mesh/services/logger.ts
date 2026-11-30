export function logMeshWarn(scope: string, err: unknown): void {
  if (typeof window !== "undefined" && (window as any).__GVND_DEBUG__) {
    console.warn("[GVND:" + scope + "]", err);
  }
}
