import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
  type ReactNode,
} from 'react';
import { StyleSheet, View } from 'react-native';

type PortalEntry = {
  key: string;
  node: ReactNode;
};

type PortalContextValue = {
  entries: PortalEntry[];
  mount: (key: string, node: ReactNode) => void;
  unmount: (key: string) => void;
};

const PortalContext = createContext<PortalContextValue | null>(null);

export function ForefeltPortalProvider({ children }: PropsWithChildren) {
  const [entries, setEntries] = useState<PortalEntry[]>([]);

  const mount = useCallback((key: string, node: ReactNode) => {
    setEntries((prev) => {
      const idx = prev.findIndex((entry) => entry.key === key);
      if (idx === -1) return [...prev, { key, node }];
      const next = [...prev];
      next[idx] = { key, node };
      return next;
    });
  }, []);

  const unmount = useCallback((key: string) => {
    setEntries((prev) => {
      if (!prev.some((entry) => entry.key === key)) return prev;
      return prev.filter((entry) => entry.key !== key);
    });
  }, []);

  const value = useMemo<PortalContextValue>(
    () => ({ entries, mount, unmount }),
    [entries, mount, unmount],
  );

  return <PortalContext.Provider value={value}>{children}</PortalContext.Provider>;
}

export function ForefeltPortalHost() {
  const ctx = useContext(PortalContext);
  if (!ctx || ctx.entries.length === 0) return null;

  return (
    <View pointerEvents="box-none" style={styles.host}>
      {ctx.entries.map((entry) => (
        <View key={entry.key} pointerEvents="box-none" style={StyleSheet.absoluteFill}>
          {entry.node}
        </View>
      ))}
    </View>
  );
}

export function ForefeltPortal({
  name,
  children,
}: PropsWithChildren<{ name: string }>) {
  const ctx = useContext(PortalContext);

  useEffect(() => {
    if (!ctx) return undefined;
    ctx.mount(name, children);
    return undefined;
  }, [children, ctx, name]);

  useEffect(() => {
    if (!ctx) return undefined;
    return () => {
      ctx.unmount(name);
    };
  }, [ctx, name]);

  if (!ctx) return <>{children}</>;
  return null;
}

const styles = StyleSheet.create({
  host: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 90,
    elevation: 90,
  },
});
