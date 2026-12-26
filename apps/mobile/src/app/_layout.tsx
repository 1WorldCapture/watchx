import "../global.css";

import { CopilotKitProvider } from "@copilotkit/react-native/headless";
import { apiUrl, latestUserMessageFilter } from "@watchx/client";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { HandoffProvider } from "@/lib/handoff";
import { authHeaders, SessionProvider, SessionQueries, useSession } from "@/lib/session";

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <SessionProvider>
          <StatusBar style="dark" />
          <Root />
        </SessionProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

function Root() {
  const { user, failed, retry } = useSession();
  if (user === undefined) {
    return (
      <View className="flex-1 items-center justify-center gap-3 bg-surface">
        {failed ? (
          <>
            <Text className="text-body text-fg-2">无法读取登录状态，请检查网络。</Text>
            <Pressable onPress={retry} className="h-10 justify-center rounded-full bg-ink px-5">
              <Text className="text-body font-semibold text-white">重试</Text>
            </Pressable>
          </>
        ) : (
          <ActivityIndicator color="#6b7079" />
        )}
      </View>
    );
  }
  const stack = (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: "#ffffff" } }}>
      <Stack.Protected guard={Boolean(user)}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="update/[id]" />
        <Stack.Screen name="topic/[id]" />
        <Stack.Screen name="chat" />
      </Stack.Protected>
      <Stack.Protected guard={!user}>
        <Stack.Screen name="login" />
      </Stack.Protected>
    </Stack>
  );
  return (
    <SessionQueries key={user?.id ?? "signed-out"}>
      <HandoffProvider>
        {user ? (
          <CopilotKitProvider runtimeUrl={apiUrl("/api/copilotkit")} headers={authHeaders} messageFilter={latestUserMessageFilter}>
            {stack}
          </CopilotKitProvider>
        ) : stack}
      </HandoffProvider>
    </SessionQueries>
  );
}
