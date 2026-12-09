import { type PluginSidebarViewProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import { useT } from "../i18n";
import { DisplayMenuButton } from "../display-menu";
import { useLook } from "../look";
import { TextButton } from "../rows";

export function ToolbarRow({
  view,
  allFolded,
  onCreateGroup,
  onFoldAll,
  byRelation,
  setByRelation,
}: {
  view: PluginSidebarViewProps;
  allFolded: boolean;
  onCreateGroup: () => void;
  onFoldAll: () => void;
  byRelation: boolean;
  setByRelation: (value: boolean) => void;
}) {
  const t = useT();
  const look = useLook();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        paddingTop: 4,
        paddingBottom: 4,
        borderBottomWidth: 1,
        borderBottomColor: view.theme.colors.border,
      }}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <TextButton icon="FolderPlus" label={t("sidebar.newGroup")} view={view} onPress={onCreateGroup} />
      </View>
      <View
        style={{
          flexDirection: "row",
          flexShrink: 0,
          gap: 2,
          borderRadius: 6,
          padding: 2,
          borderWidth: 1,
          borderColor: view.theme.colors.border,
          backgroundColor: view.theme.colors.surface1,
        }}
      >
        {([false, true] as const).map((value) => {
          const selected = byRelation === value;
          const label = t(value ? "relation.relationships" : "relation.projects");
          return (
            <Pressable
              key={label}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected }}
              hitSlop={4}
              onPress={() => setByRelation(value)}
              style={{
                justifyContent: "center",
                minHeight: view.layout.compact ? 30 : 22,
                paddingHorizontal: 6,
                borderRadius: 4,
                backgroundColor: selected ? view.theme.colors.surface0 : undefined,
              }}
            >
              <Text
                selectable={false}
                numberOfLines={1}
                style={{
                  color: selected ? view.theme.colors.foreground : view.theme.colors.foregroundMuted,
                  fontSize: look.small,
                  lineHeight: look.smallLine,
                  fontWeight: selected ? "500" : "400",
                }}
              >
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {/* Folds belong to the project view; the relation tree has none. */}
      {byRelation ? null : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={allFolded ? t("sidebar.expandAll") : t("sidebar.collapseAll")}
          hitSlop={4}
          onPress={onFoldAll}
          style={{ padding: 6, borderRadius: 6 }}
        >
          <Icon
            name={allFolded ? "ChevronsUpDown" : "ChevronsDownUp"}
            size={look.icon}
            color={view.theme.colors.foregroundMuted}
          />
        </Pressable>
      )}
      <DisplayMenuButton view={view} />
    </View>
  );
}
