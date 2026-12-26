import { useWorkspaceData } from "@watchx/client";
import { Tabs } from "expo-router";
import { Activity, Layers, Settings } from "lucide-react-native";
import type { ReactNode } from "react";
import { View } from "react-native";
import { color } from "@/components/ui";

export const unstable_settings = { anchor: "index" };

/** A small dot on the icon instead of a count, like the web's nav pips. */
function Pip({ icon, dot }: { icon: ReactNode; dot?: "bg-signal-500" | "bg-warning-dot" }) {
  return (
    <View>
      {icon}
      {dot && <View className={`absolute -right-0.5 -top-0.5 size-2 rounded-full ${dot}`} />}
    </View>
  );
}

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
          tabBarIcon: ({ color: tint }) => <Pip icon={<Activity size={24} color={tint} />} dot={unread > 0 ? "bg-signal-500" : undefined} />,
        }}
      />
      <Tabs.Screen
        name="topics"
        options={{
          title: "主题",
          // Proposals change topics, so a proposal waiting on the user shows here.
          tabBarIcon: ({ color: tint }) => <Pip icon={<Layers size={24} color={tint} />} dot={pendingProposals.length > 0 ? "bg-warning-dot" : undefined} />,
        }}
      />
      <Tabs.Screen name="settings" options={{ title: "设置", tabBarIcon: ({ color: tint }) => <Settings size={24} color={tint} /> }} />
    </Tabs>
  );
}
