import { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Pressable, Text, TextInput, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Logo } from "@/components/ui";
import { useSession, WATCHX_URL } from "@/lib/session";

export default function LoginScreen() {
  const { signIn } = useSession();
  const insets = useSafeAreaInsets();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    if (!email.trim() || !password) return setError("请输入邮箱和密码");
    setSubmitting(true);
    setError(null);
    try {
      setError(await signIn(email.trim(), password));
    } catch {
      setError("网络错误，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <KeyboardAvoidingView behavior="padding" className="flex-1 bg-surface" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
      <View className="flex-1 justify-center px-6">
        <Logo />
        <Text className="mt-6 text-display font-semibold text-fg">登录 WatchX</Text>
        <Text className="mt-1 text-body text-fg-2">持续追踪你关心的人、公司和事件。</Text>

        <View className="mt-8 gap-3">
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="邮箱"
            placeholderTextColor="#a3a8b0"
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
            textContentType="emailAddress"
            className="h-12 rounded-control border border-line-strong px-4 text-[16px] text-fg"
          />
          <TextInput
            value={password}
            onChangeText={setPassword}
            placeholder="密码"
            placeholderTextColor="#a3a8b0"
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={submit}
            className="h-12 rounded-control border border-line-strong px-4 text-[16px] text-fg"
          />
          {error && <Text className="text-body-sm text-danger-fg">{error}</Text>}
          <Pressable
            onPress={submit}
            disabled={submitting}
            className="mt-2 h-12 items-center justify-center rounded-full bg-ink active:bg-ink-hover"
          >
            {submitting ? <ActivityIndicator color="#ffffff" /> : <Text className="text-title font-semibold text-white">登录</Text>}
          </Pressable>
        </View>
        <Text className="mt-6 text-caption text-fg-3">
          还没有账号？WatchX 目前仅限邀请注册，请在网页版 {WATCHX_URL.replace(/^https?:\/\//, "")} 用邀请链接注册。
        </Text>
      </View>
    </KeyboardAvoidingView>
  );
}
