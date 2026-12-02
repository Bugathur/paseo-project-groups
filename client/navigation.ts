import { Platform } from "react-native";

/** Project settings navigation only. Chat tabs use the native action in workspace-chat.ts. */
export function navigateTo(path: string): void {
  if (Platform.OS !== "web") return;
  const browser = globalThis as unknown as {
    history: { pushState(state: null, unused: string, url: string): void };
    dispatchEvent(event: unknown): void;
    PopStateEvent: new (type: string) => unknown;
  };
  browser.history.pushState(null, "", path);
  browser.dispatchEvent(new browser.PopStateEvent("popstate"));
}
