import { useWorkspaceData } from "@watchx/client";
import * as WebBrowser from "expo-web-browser";
import { LogOut, Plug } from "lucide-react-native";
import { Modal, Pressable, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useSession, useUser, WATCHX_URL } from "@/lib/session";
import { color } from "./ui";

/** The account menu: who is signed in, what they've used, and sign out. */
export function AccountSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const user = useUser();
  const { signOut } = useSession();
  const { usage } = useWorkspaceData(null, "all");
  const insets = useSafeAreaInsets();
  const item = "h-14 flex-row items-center gap-3 px-5 active:bg-subtle";

  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable accessibilityLabel="关闭账户菜单" onPress={onClose} className="flex-1 bg-black/30" />
      <View className="rounded-t-sheet bg-surface pt-2" style={{ paddingBottom: insets.bottom + 8 }}>
        <View className="mb-2 h-1 w-10 self-center rounded-full bg-line-strong" />
        <View className="border-b border-line px-5 pb-4 pt-2">
          <Text className="text-title font-semibold text-fg">{user.displayName}</Text>
          <Text className="text-body-sm text-fg-3">{user.email}</Text>
          <Text className="mt-1 text-caption text-fg-3">估算消耗 {(usage?.totalCredits ?? 0).toFixed(3)} 积分</Text>
        </View>
        <Pressable className={item} onPress={() => { onClose(); void WebBrowser.openBrowserAsync(`${WATCHX_URL}/connections`); }}>
          <Plug size={20} color={color.fg} />
          <Text className="text-body font-medium text-fg">Agent 连接（网页版）</Text>
        </Pressable>
        <Pressable className={item} onPress={() => { onClose(); void signOut(); }}>
          <LogOut size={20} color={color.fg} />
          <Text className="text-body font-medium text-fg">退出登录</Text>
        </Pressable>
      </View>
    </Modal>
  );
}
