import { FlashList } from '@shopify/flash-list';
import { useEffect, useRef, type ReactElement } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';

export interface VirtualListProps<T> {
  data: T[];
  renderItem: (info: { item: T; index: number }) => ReactElement | null;
  keyExtractor?: (item: T, index: number) => string;
  numColumns?: number;
  ListHeaderComponent?: ReactElement | null;
  ListEmptyComponent?: ReactElement | null;
  ListFooterComponent?: ReactElement | null;
  contentContainerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  onEndReached?: () => void;
  onEndReachedThreshold?: number;
  /** FlashList v2 recycles by type; stable ids keep rows from remounting. */
  getItemType?: (item: T, index: number) => string | number | undefined;
  showsVerticalScrollIndicator?: boolean;
  testID?: string;
  /** Restore the scroll position after remounting a tab. */
  initialScrollOffset?: number;
  /** Re-apply `initialScrollOffset` when switching tabs/modes on one list. */
  scrollKey?: string;
  /** Report the scroll offset for the browse session store. */
  onScrollOffset?: (offset: number) => void;
}

/** Native list: FlashList recycles rows. Web uses the windowed FlatList variant. */
export function VirtualList<T>({
  data,
  renderItem,
  keyExtractor,
  numColumns = 1,
  ListHeaderComponent,
  ListEmptyComponent,
  ListFooterComponent,
  contentContainerStyle,
  style,
  onEndReached,
  onEndReachedThreshold,
  getItemType,
  showsVerticalScrollIndicator = false,
  testID,
  initialScrollOffset,
  scrollKey,
  onScrollOffset,
}: VirtualListProps<T>) {
  const listRef = useRef<{ scrollToOffset: (params: { offset: number; animated?: boolean }) => void } | null>(
    null,
  );
  const restored = useRef(false);
  const appliedKey = useRef<string | null>(null);

  useEffect(() => {
    if (scrollKey !== undefined) {
      if (appliedKey.current === scrollKey) return;
      const offset = Math.max(0, initialScrollOffset ?? 0);
      if (offset > 0 && data.length === 0) return;
      appliedKey.current = scrollKey;
      const frame = requestAnimationFrame(() => {
        listRef.current?.scrollToOffset({ offset, animated: false });
      });
      return () => cancelAnimationFrame(frame);
    }
    if (restored.current || !initialScrollOffset || initialScrollOffset <= 0 || data.length === 0) {
      return;
    }
    restored.current = true;
    const frame = requestAnimationFrame(() => {
      listRef.current?.scrollToOffset({ offset: initialScrollOffset, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [data.length, initialScrollOffset, scrollKey]);

  return (
    <FlashList
      ref={listRef as never}
      data={data}
      renderItem={renderItem}
      keyExtractor={keyExtractor}
      numColumns={numColumns}
      ListHeaderComponent={ListHeaderComponent ?? undefined}
      ListEmptyComponent={ListEmptyComponent ?? undefined}
      ListFooterComponent={ListFooterComponent ?? undefined}
      contentContainerStyle={contentContainerStyle}
      style={style}
      onEndReached={onEndReached}
      onEndReachedThreshold={onEndReachedThreshold}
      getItemType={getItemType}
      showsVerticalScrollIndicator={showsVerticalScrollIndicator}
      testID={testID}
      onScroll={
        onScrollOffset
          ? (event) => onScrollOffset(event.nativeEvent.contentOffset.y)
          : undefined
      }
      scrollEventThrottle={200}
    />
  );
}
