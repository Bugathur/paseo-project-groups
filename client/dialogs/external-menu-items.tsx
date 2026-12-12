import { createContext, useContext, useSyncExternalStore } from "react";
import { useToast } from "@getpaseo/plugin/client/ui";
import { createMenuStore, menuItems, type MenuContext } from "../menu-registry";
import { LUCIDE_NAMES } from "../lucide-names";
import { useT } from "../i18n";
import { MenuRow, type Theme } from "./common";

export const MenuStoreContext = createContext(createMenuStore());
const icons = new Set(LUCIDE_NAMES);

export function ExternalMenuItems({ context, theme, onClose }: {
  context: MenuContext; theme: Theme; onClose(): void;
}) {
  const store = useContext(MenuStoreContext);
  useSyncExternalStore(store.subscribe, store.snapshot, store.snapshot);
  const toast = useToast();
  const t = useT();
  const ctx = Object.freeze(context);
  return <>{menuItems(store.registry, ctx).map(({ key, item, label, icon, run }) => (
    <MenuRow key={key} theme={theme} label={label} icon={icon && icons.has(icon) ? icon : "Puzzle"}
      onPress={async () => {
        if (store.registry?.items.get(key) !== item) return;
        onClose();
        try { await run(ctx); }
        catch { toast.error(t("toast.extensionFailed", { name: label })); }
      }} />
  ))}</>;
}
