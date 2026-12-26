import { ArrowUp, Quote, Square } from "lucide-react-native";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import { BackHandler, Pressable, ScrollView, Text, TextInput, useWindowDimensions, View } from "react-native";
import { color } from "./ui";

const MENU_WIDTH = 144;

/**
 * The prompt composer: suggested prompts as chips above a rounded input box. Tapping a chip sends it;
 * long-pressing opens a menu above the chip to send it or edit it first, like the Web composer.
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
  const root = useRef<ComponentRef<typeof View>>(null);
  const chips = useRef(new Map<string, ComponentRef<typeof View>>());
  /** Where the long-pressed chip's menu sits, in this composer's coordinates. */
  const [menu, setMenu] = useState<{ message: string; left: number; bottom: number } | null>(null);
  const screen = useWindowDimensions();
  const canSend = Boolean(value.trim()) && !disabled;

  useEffect(() => {
    if (!menu) return;
    const back = BackHandler.addEventListener("hardwareBackPress", () => { setMenu(null); return true; });
    return () => back.remove();
  }, [menu]);

  function edit(text: string) {
    onChange(text);
    input.current?.focus();
  }

  function openMenu(label: string, message: string) {
    const chip = chips.current.get(label);
    root.current?.measureInWindow((rootX, rootY, rootWidth, rootHeight) => {
      chip?.measureInWindow((chipX, chipY) => setMenu({
        message,
        left: Math.max(12, Math.min(chipX - rootX + 8, rootWidth - MENU_WIDTH - 12)),
        bottom: rootY + rootHeight - chipY + 6,
      }));
    });
  }

  return (
    <View ref={root} className="bg-surface pt-2">
      {suggestions.length > 0 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerClassName="gap-2 px-3 pb-2">
          {suggestions.map(({ label, message }) => (
            <Pressable
              key={label}
              ref={(chip) => { if (chip) chips.current.set(label, chip); else chips.current.delete(label); }}
              disabled={disabled}
              onPress={() => onSend(message)}
              onLongPress={() => openMenu(label, message)}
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
      {/*
        The menu overflows this composer instead of opening a Modal: a Modal holds window focus while it
        closes, so "编辑后发送" could not raise the keyboard. The backdrop covers the screen so any tap
        outside the menu closes it, and the menu sits outside the scrolling chip row, which would clip it.
      */}
      {menu && (
        <>
          <Pressable
            onPress={() => setMenu(null)}
            accessibilityLabel="关闭菜单"
            style={{ position: "absolute", top: -screen.height, bottom: -screen.height, left: 0, right: 0 }}
          />
          <View
            accessibilityRole="menu"
            style={{ left: menu.left, bottom: menu.bottom, width: MENU_WIDTH }}
            className="absolute overflow-hidden rounded-control border border-line bg-surface py-1 shadow-popover"
          >
            <Pressable
              accessibilityRole="menuitem"
              onPress={() => { setMenu(null); onSend(menu.message); }}
              className="h-11 justify-center px-3.5 active:bg-subtle"
            >
              <Text className="text-body text-fg">发送</Text>
            </Pressable>
            <Pressable
              accessibilityRole="menuitem"
              onPress={() => { setMenu(null); edit(menu.message); }}
              className="h-11 justify-center px-3.5 active:bg-subtle"
            >
              <Text className="text-body text-fg">编辑后发送</Text>
            </Pressable>
          </View>
        </>
      )}
    </View>
  );
}
