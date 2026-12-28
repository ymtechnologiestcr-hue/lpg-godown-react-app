import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  RefreshControl,
  ScrollView,
  ScrollViewProps,
  StyleSheet,
  View,
  ViewProps,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { DS } from '../../constants/designSystem';

type Props = ViewProps & {
  children: React.ReactNode;
  scrollRef?: React.Ref<ScrollView>;
  refreshControl?: ScrollViewProps['refreshControl'];
  refreshing?: boolean;
  onRefresh?: () => void | Promise<void>;
  keyboardShouldPersistTaps?: ScrollViewProps['keyboardShouldPersistTaps'];
  keyboardDismissMode?: ScrollViewProps['keyboardDismissMode'];
};

const WEB_PULL_THRESHOLD = 64;

export default function ScreenContainer({
  children,
  scrollRef,
  refreshControl,
  refreshing,
  onRefresh,
  keyboardShouldPersistTaps = 'handled',
  keyboardDismissMode,
}: Props) {
  const effectiveRefreshControl =
    refreshControl ??
    (onRefresh ? (
      <RefreshControl
        refreshing={Boolean(refreshing)}
        onRefresh={onRefresh}
        colors={[DS.primary]}
        tintColor={DS.primary}
      />
    ) : undefined);

  const effectiveOnRefresh =
    onRefresh ?? (refreshControl as any)?.props?.onRefresh;
  const effectiveRefreshing =
    refreshing ?? Boolean((refreshControl as any)?.props?.refreshing);

  const scrollYRef = useRef(0);
  const startYRef = useRef<number | null>(null);
  const [webPullDist, setWebPullDist] = useState(0);

  const handleTouchStart = (e: any) => {
    if (Platform.OS !== 'web' || !effectiveOnRefresh) return;
    if (scrollYRef.current <= 1) {
      startYRef.current = e?.nativeEvent?.pageY ?? e?.touches?.[0]?.clientY ?? null;
    } else {
      startYRef.current = null;
    }
  };

  const handleTouchMove = (e: any) => {
    if (Platform.OS !== 'web' || startYRef.current === null || !effectiveOnRefresh) return;
    const currentY = e?.nativeEvent?.pageY ?? e?.touches?.[0]?.clientY;
    if (typeof currentY !== 'number') return;
    const delta = currentY - startYRef.current;
    if (delta > 0 && scrollYRef.current <= 1) {
      setWebPullDist(Math.min(delta * 0.6, WEB_PULL_THRESHOLD + 24));
    } else {
      setWebPullDist(0);
    }
  };

  const handleTouchEnd = () => {
    if (Platform.OS !== 'web' || !effectiveOnRefresh) return;
    if (webPullDist >= WEB_PULL_THRESHOLD && !effectiveRefreshing) {
      effectiveOnRefresh();
    }
    startYRef.current = null;
    setWebPullDist(0);
  };

  const handleTouchCancel = () => {
    startYRef.current = null;
    setWebPullDist(0);
  };

  return (
    <SafeAreaView style={styles.safeArea} edges={['top']}>
      {Platform.OS === 'web' &&
      effectiveOnRefresh &&
      (webPullDist > 12 || effectiveRefreshing) ? (
        <View style={styles.webRefreshIndicator}>
          <ActivityIndicator size="small" color={DS.primary} />
        </View>
      ) : null}

      <ScrollView
        ref={scrollRef}
        style={styles.scroll}
        contentContainerStyle={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps={keyboardShouldPersistTaps}
        keyboardDismissMode={Platform.OS === 'web' ? undefined : keyboardDismissMode}
        alwaysBounceVertical={Boolean(effectiveRefreshControl)}
        overScrollMode={effectiveRefreshControl ? 'always' : 'auto'}
        // Web already handles pull-to-refresh above. Passing RefreshControl
        // also wraps the scroll view in a second element with overflow: auto.
        refreshControl={Platform.OS === 'web' ? undefined : effectiveRefreshControl}
        scrollEventThrottle={16}
        onScroll={(e) => {
          scrollYRef.current = e.nativeEvent.contentOffset.y;
        }}
        onTouchStart={Platform.OS === 'web' ? handleTouchStart : undefined}
        onTouchMove={Platform.OS === 'web' ? handleTouchMove : undefined}
        onTouchEnd={Platform.OS === 'web' ? handleTouchEnd : undefined}
        onTouchCancel={Platform.OS === 'web' ? handleTouchCancel : undefined}
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    minHeight: 0,
    backgroundColor: DS.background,
  },
  scroll: {
    flex: 1,
    minHeight: 0,
    backgroundColor: DS.background,
  },
  content: {
    flexGrow: 1,
    paddingBottom: 24,
  },
  webRefreshIndicator: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    backgroundColor: DS.background,
  },
});
