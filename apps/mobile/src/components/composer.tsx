import { ArrowUp, Quote, Square } from "lucide-react-native";
import { type ComponentRef, useRef } from "react";
import { Alert, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { color } from "./ui";

/**
 * The prompt composer: suggested prompts as chips above a rounded input box. Tapping a chip sends it;
 * long-pressing offers to edit it first.
 */
export function Composer({ value, onChange, onSend, placeholder, suggestions = [], context, running, onStop, disabled }: {
  value: string;
  onChange: (text: string) => void;
  onSend: (text: string) => void;
  placeholder: string;
  /** A chip shows its label and sends its message. */
  suggestions?: { label: string; message: string }[];
  /** What the message will carry along, such as the update being asked about. */
  context?: string;
  running?: boolean;
  onStop?: () => void;
  disabled?: boolean;
}) {
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const canSend = Boolean(value.trim()) && !disabled;

  function edit(text: string) {
    onChange(text);
    input.current?.focus();
  }

  return (
    <View className="bg-surface pt-2">
      {suggestions.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerClassName="gap-2 px-3 pb-2">
          {suggestions.map(({ label, message }) => (
            <Pressable
              key={label}
              disabled={disabled}
              onPress={() => onSend(message)}
              onLongPress={() => Alert.alert(message, undefined, [
                { text: "取消", style: "cancel" },
                { text: "编辑后发送", onPress: () => edit(message) },
                { text: "发送", onPress: () => onSend(message) },
              ])}
              accessibilityRole="button"
              accessibilityHint="长按可以先编辑再发送"
              className="h-10 flex-row items-center gap-2 rounded-full border border-line bg-surface pl-1.5 pr-3.5 active:bg-subtle"
            >
              <View className="size-7 items-center justify-center rounded-full bg-ink">
                <ArrowUp size={15} color={color.white} />
              </View>
              <Text className="text-body font-medium text-fg">{label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      )}
      <View className="mx-3 rounded-[20px] border border-line-strong bg-surface px-3.5 pb-2 pt-2.5">
        <TextInput
          ref={input}
          value={value}
          onChangeText={onChange}
          multiline
          placeholder={placeholder}
          placeholderTextColor={color.disabled}
          accessibilityLabel={placeholder}
          className="max-h-32 min-h-11 text-[15px] leading-6 text-fg"
        />
        <View className="mt-1 flex-row items-center gap-2">
          {context ? (
            <View className="min-w-0 flex-1 flex-row items-center gap-1.5">
              <Quote size={14} color={color.fg3} />
              <Text numberOfLines={1} className="flex-1 text-caption text-fg-3">{context}</Text>
            </View>
          ) : <View className="flex-1" />}
          {running ? (
            <Pressable onPress={onStop} accessibilityLabel="停止生成" className="size-9 items-center justify-center rounded-full bg-ink">
              <Square size={14} color={color.white} fill={color.white} />
            </Pressable>
          ) : (
            <Pressable
              onPress={() => onSend(value)}
              disabled={!canSend}
              accessibilityLabel="发送"
              className={`size-9 items-center justify-center rounded-full ${canSend ? "bg-ink" : "bg-fg-disabled"}`}
            >
              <ArrowUp size={18} color={color.white} />
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}
