import { CopilotKitProvider } from "@copilotkit/react-native/headless";
import { apiUrl, latestUserMessageFilter, MASTER_AGENT_ID, useWorkspaceData } from "@watchx/client";
import { Tabs } from "expo-router";
import { Activity, Layers, MessageSquare } from "lucide-react-native";
import { authHeaders } from "@/lib/session";
import { color } from "@/components/ui";

// The app is mostly for reading updates, so it opens on 动态; the tabs keep the web's order.
export const unstable_settings = { anchor: "index" };

// A small dot instead of a count, like the web's nav pips.
const dot = (backgroundColor: string) => ({ backgroundColor, minWidth: 8, maxHeight: 8, borderRadius: 4, fontSize: 1, top: 2 });

export default function TabsLayout() {
  const { pendingProposals, topics } = useWorkspaceData(null, "all");
  const unread = topics.reduce((sum, topic) => sum + topic.unreadCount, 0);
  return (
    <CopilotKitProvider
      runtimeUrl={apiUrl("/api/copilotkit")}
      headers={authHeaders}
      messageFilter={latestUserMessageFilter}
    >
      <Tabs
        backBehavior="initialRoute"
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: color.fg,
          tabBarInactiveTintColor: color.fg3,
          tabBarStyle: { borderTopColor: color.line },
          tabBarBadgeStyle: dot(color.signal),
        }}
      >
        <Tabs.Screen
          name="chat"
          options={{
            title: "对话",
            tabBarIcon: ({ color: tint }) => <MessageSquare size={24} color={tint} />,
            tabBarBadge: pendingProposals.length > 0 ? "" : undefined,
            tabBarBadgeStyle: dot(color.warning),
          }}
        />
        <Tabs.Screen name="topics" options={{ title: "主题", tabBarIcon: ({ color: tint }) => <Layers size={24} color={tint} /> }} />
        <Tabs.Screen
          name="index"
          options={{
            title: "动态",
            tabBarIcon: ({ color: tint }) => <Activity size={24} color={tint} />,
            tabBarBadge: unread > 0 ? "" : undefined,
          }}
        />
      </Tabs>
    </CopilotKitProvider>
  );
}
