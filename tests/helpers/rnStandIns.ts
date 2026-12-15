import React from "react";

/**
 * React Native's components and modules as small stand-ins, for drawing a
 * screen's own component code in node with React's server renderer. Each
 * view, text, button and list is a component that notes what it was drawn
 * with (its kind, its props and its style, flattened as React Native
 * flattens it) and draws its children, so a test can read back what the
 * screen asked for: the words, the fonts, the colours (the theme's own
 * tokens; on "ios" each is a light and dark pair), the labels and the
 * presses. Nothing is laid out and nothing is drawn on a screen.
 *
 * Used as `vi.mock("react-native", async () => (await import("./helpers/rnStandIns")).rn)`.
 */

export interface Drawn {
  type: string;
  props: Record<string, unknown>;
  style: Record<string, unknown>;
}

/** Everything drawn since the last `clearDrawn()`, in the order React drew it. */
export const drawn: Drawn[] = [];

export function clearDrawn(): void {
  drawn.length = 0;
}

/** A style as React Native flattens it: arrays merged left to right, falsy entries skipped. */
export function flatten(style: unknown): Record<string, unknown> {
  if (Array.isArray(style)) return Object.assign({}, ...style.map(flatten));
  return style && typeof style === "object" ? (style as Record<string, unknown>) : {};
}

/** The words a drawn element holds, its children's included. */
export function textOf(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (React.isValidElement(node)) return textOf((node.props as { children?: unknown }).children);
  return "";
}

/** What was drawn of one kind ("Text", "View", "Pressable", …). */
export function drawnOf(type: string): Drawn[] {
  return drawn.filter((d) => d.type === type);
}

/** The Text drawn with exactly these words. */
export function textNamed(words: string): Drawn | undefined {
  return drawnOf("Text").find((d) => textOf(d.props.children).trim() === words);
}

function host(type: string) {
  const Host = (props: Record<string, unknown>) => {
    const style = typeof props.style === "function" ? (props.style as (s: { pressed: boolean }) => unknown)({ pressed: false }) : props.style;
    drawn.push({ type, props, style: flatten(style) });
    return React.createElement(React.Fragment, null, (props.children as React.ReactNode) ?? null);
  };
  Host.displayName = type;
  return Host;
}

/** A stand-in for any other component (an icon, a picture, a part of the app a test leaves out): noted, and its children drawn. */
export const standIn = host;

/** A stand-in that draws its children only while `visible` (a Modal). */
function modal(props: Record<string, unknown>) {
  drawn.push({ type: "Modal", props, style: {} });
  return props.visible ? React.createElement(React.Fragment, null, props.children as React.ReactNode) : null;
}

/** A list draws its header, then each row (or its empty page), as a FlatList would with everything in view. */
function list(props: Record<string, unknown>) {
  drawn.push({ type: "FlatList", props, style: flatten(props.style) });
  const part = (p: unknown) => (p == null ? null : React.isValidElement(p) ? p : React.createElement(p as React.ComponentType));
  const data = (props.data as unknown[] | undefined) ?? [];
  const render = props.renderItem as (info: { item: unknown; index: number }) => React.ReactNode;
  const key = props.keyExtractor as ((item: unknown, i: number) => string) | undefined;
  return React.createElement(
    React.Fragment,
    null,
    part(props.ListHeaderComponent),
    data.length > 0
      ? data.map((item, index) => React.createElement(React.Fragment, { key: key ? key(item, index) : index }, render({ item, index })))
      : part(props.ListEmptyComponent),
  );
}

class Value {
  private v: number;
  constructor(v: number) {
    this.v = v;
  }
  setValue(v: number) {
    this.v = v;
  }
  stopAnimation(done?: (v: number) => void) {
    done?.(this.v);
  }
  interpolate() {
    return this;
  }
  addListener() {
    return "";
  }
  removeListener() {}
}

const animation = { start: () => undefined, stop: () => undefined };

export const rn = {
  Platform: { OS: "ios", select: (choices: { ios?: unknown; default?: unknown }) => choices.ios ?? choices.default },
  DynamicColorIOS: (pair: { light: string; dark: string }) => ({ dynamic: pair }),
  StyleSheet: {
    create: <T,>(sheet: T) => sheet,
    flatten,
    hairlineWidth: 0.5,
    absoluteFillObject: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
    absoluteFill: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0 },
  },
  View: host("View"),
  Text: host("Text"),
  Pressable: host("Pressable"),
  ScrollView: host("ScrollView"),
  KeyboardAvoidingView: host("KeyboardAvoidingView"),
  TextInput: host("TextInput"),
  Image: host("Image"),
  ActivityIndicator: host("ActivityIndicator"),
  Modal: modal,
  FlatList: list,
  Animated: {
    Value,
    View: host("Animated.View"),
    Text: host("Animated.Text"),
    timing: () => animation,
    spring: () => animation,
    loop: () => animation,
    sequence: () => animation,
  },
  Easing: { linear: (t: number) => t },
  PanResponder: { create: () => ({ panHandlers: {} }) },
  AppState: { currentState: "active", addEventListener: () => ({ remove: () => undefined }) },
  AccessibilityInfo: {
    addEventListener: () => ({ remove: () => undefined }),
    isReduceMotionEnabled: async () => false,
    isScreenReaderEnabled: async () => false,
  },
  Keyboard: { dismiss: () => undefined },
  useWindowDimensions: () => ({ width: 390, height: 844, fontScale: 1, scale: 3 }),
  useColorScheme: () => "light",
};
