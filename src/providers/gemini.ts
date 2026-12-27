// The server's own key, kept as a small shim over ./llm so existing callers and scripts keep working.
import { readImage as read, serverCreds } from "./llm";

export const hasKey = () => !!serverCreds();

export function readImage(base64: string, mimeType: string, instruction: string): Promise<string> {
  const creds = serverCreds();
  if (!creds) return Promise.reject(new Error("No API key is configured on the server."));
  return read(creds, base64, mimeType, instruction);
}
