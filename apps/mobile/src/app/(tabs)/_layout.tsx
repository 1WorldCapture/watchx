import { useWorkspaceData } from "@watchx/client";
import { Tabs } from "expo-router";
import { Activity, Layers, Settings } from "lucide-react-native";
import { color } from "@/components/ui";

export const unstable_settings = { anchor: "index" };

// A small dot instead of a count, like the web's nav pips.
const dot = (backgroundColor: string) => ({ backgroundColor, minWidth: 8, maxHeight: 8, borderRadius: 4, fontSize: 1, top: 2 });

export default function TabsLayout() {
  const { pendingProposals, topics } = useWorkspaceData(null, "all");
  const unread = topics.reduce((sum, topic) => sum + topic.unreadCount, 0);
  return (
    <Tabs
      backBehavior="initialRoute"
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: color.fg,
        tabBarInactiveTintColor: color.fg3,
        tabBarStyle: { borderTopColor: color.line },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: "动态",
          tabBarIcon: ({ color: tint }) => <Activity size={24} color={tint} />,
          tabBarBadge: unread > 0 ? "" : undefined,
          tabBarBadgeStyle: dot(color.signal),
        }}
      />
      <Tabs.Screen
        name="topics"
        options={{
          title: "主题",
          tabBarIcon: ({ color: tint }) => <Layers size={24} color={tint} />,
          // Proposals change topics, so a proposal waiting on the user shows here.
          tabBarBadge: pendingProposals.length > 0 ? "" : undefined,
          tabBarBadgeStyle: dot(color.warning),
        }}
      />
      <Tabs.Screen name="settings" options={{ title: "设置", tabBarIcon: ({ color: tint }) => <Settings size={24} color={tint} /> }} />
    </Tabs>
  );
}
