import { useWorkspaceData } from "@watchx/client";
import * as WebBrowser from "expo-web-browser";
import { ChevronRight, LogOut, Plug } from "lucide-react-native";
import { Alert, Pressable, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { color } from "@/components/ui";
import { useSession, useUser, WATCHX_URL } from "@/lib/session";

export default function SettingsScreen() {
  const user = useUser();
  const { signOut } = useSession();
  const { usage } = useWorkspaceData(null, "all");
  const insets = useSafeAreaInsets();
  const row = "min-h-14 flex-row items-center gap-3 px-gutter active:bg-subtle";

  function confirmSignOut() {
    Alert.alert("退出登录？", "退出后需要重新输入邮箱和密码。", [
      { text: "取消", style: "cancel" },
      { text: "退出登录", style: "destructive", onPress: () => void signOut() },
    ]);
  }

  return (
    <View className="flex-1 bg-canvas" style={{ paddingTop: insets.top }}>
      <View className="h-[52px] flex-row items-center border-b border-line bg-surface px-gutter">
        <Text className="text-title-lg font-semibold text-fg">设置</Text>
      </View>
      <ScrollView contentContainerClassName="gap-3 py-3">
        <View className="flex-row items-center gap-3 bg-surface px-gutter py-4">
          <View className="size-12 items-center justify-center rounded-full bg-signal-600">
            <Text className="text-title font-semibold text-white">{user.displayName.trim().slice(0, 1).toUpperCase() || "?"}</Text>
          </View>
          <View className="flex-1">
            <Text className="text-title font-semibold text-fg">{user.displayName}</Text>
            <Text className="text-body-sm text-fg-3">{user.email}</Text>
          </View>
        </View>

        <View className="bg-surface px-gutter py-4">
          <Text className="text-body-sm font-semibold text-fg">用量（估算）</Text>
          <View className="mt-2 flex-row gap-2">
            {[
              ["估算消耗", (usage?.totalCredits ?? 0).toFixed(3), "积分"],
              ["累计运行", ((usage?.totalDurationMs ?? 0) / 1000).toFixed(1), "秒"],
              ["工具调用", `${usage?.totalToolUnits ?? 0}`, "次"],
            ].map(([label, value, unit]) => (
              <View key={label} className="flex-1 rounded-card border border-line px-3 py-2.5">
                <Text className="text-caption text-fg-3">{label}</Text>
                <Text className="mt-0.5 text-title font-semibold text-fg">
                  {value}<Text className="text-caption font-normal text-fg-3"> {unit}</Text>
                </Text>
              </View>
            ))}
          </View>
        </View>

        <View className="bg-surface">
          <Pressable className={row} onPress={() => void WebBrowser.openBrowserAsync(`${WATCHX_URL}/connections`)}>
            <Plug size={20} color={color.fg} />
            <View className="flex-1">
              <Text className="text-body font-medium text-fg">Agent 连接</Text>
              <Text className="text-caption text-fg-3">在网页版管理已连接的 Agent</Text>
            </View>
            <ChevronRight size={18} color={color.fg3} />
          </Pressable>
        </View>

        <View className="bg-surface">
          <Pressable className={row} onPress={confirmSignOut}>
            <LogOut size={20} color="#bf2f2a" />
            <Text className="text-body font-medium text-danger-fg">退出登录</Text>
          </Pressable>
        </View>
      </ScrollView>
    </View>
  );
}
