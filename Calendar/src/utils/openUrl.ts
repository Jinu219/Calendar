import { invoke } from "@tauri-apps/api/core";

/**
 * Open a web address in the default browser. Never let the WebView follow a
 * link itself — it would replace the app. Rust accepts http(s) only.
 */
export const openExternalUrl = (url: string): Promise<void> => invoke("open_url", { url });
