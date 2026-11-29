import { hostedFetch } from "./hosted.js";

export function isHostedMode(): boolean {
  return import.meta.env.VITE_APP_MODE === "hosted";
}

export async function apiFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const url =
    typeof input === "string"
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url;
  if (isHostedMode() && url.startsWith("/api/")) {
    return hostedFetch(url, init);
  }
  return fetch(input, init);
}
