import { FlashList } from '@shopify/flash-list';
import { useEffect, useRef, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Album } from '@/core/models';
import { AlbumCard } from './AlbumCard';

export interface AlbumShelfProps {
  data: Album[];
  numColumns: number;
  cardWidth: number;
  gap: number;
  contentBottom: number;
  ListHeaderComponent?: ReactElement | null;
  onEndReached?: () => void;
  ListEmptyComponent?: ReactElement | null;
  ListFooterComponent?: ReactElement | null;
  initialScrollOffset?: number;
  onScrollOffset?: (offset: number) => void;
}

/** Native grid: FlashList recycles rows and keeps a 5k library bounded. */
export function AlbumShelf({
  data,
  numColumns,
  cardWidth,
  gap,
  contentBottom,
  ListHeaderComponent,
  onEndReached,
  ListEmptyComponent,
  ListFooterComponent,
  initialScrollOffset,
  onScrollOffset,
}: AlbumShelfProps) {
  const listRef = useRef<{ scrollToOffset: (params: { offset: number; animated?: boolean }) => void } | null>(
    null,
  );
  const restored = useRef(false);

  useEffect(() => {
    if (restored.current || !initialScrollOffset || initialScrollOffset <= 0 || data.length === 0) {
      return;
    }
    restored.current = true;
    const frame = requestAnimationFrame(() => {
      listRef.current?.scrollToOffset({ offset: initialScrollOffset, animated: false });
    });
    return () => cancelAnimationFrame(frame);
  }, [data.length, initialScrollOffset]);

  return (
    <FlashList
      ref={listRef as never}
      key={`albums-${numColumns}`}
      testID="album-shelf"
      style={{ flex: 1, minHeight: 0 }}
      data={data}
      numColumns={numColumns}
      keyExtractor={(item) => item.id}
      renderItem={({ item, index }) => (
        <View
          style={{
            width: cardWidth,
            marginRight: (index + 1) % numColumns === 0 ? 0 : gap,
            marginBottom: gap + 8,
          }}
        >
          <AlbumCard album={item} width={cardWidth} />
        </View>
      )}
      contentContainerStyle={{ paddingBottom: contentBottom }}
      ListHeaderComponent={ListHeaderComponent}
      showsVerticalScrollIndicator={false}
      onEndReached={onEndReached}
      onEndReachedThreshold={0.4}
      ListEmptyComponent={ListEmptyComponent}
      ListFooterComponent={ListFooterComponent}
      onScroll={
        onScrollOffset
          ? (event) => onScrollOffset(event.nativeEvent.contentOffset.y)
          : undefined
      }
      scrollEventThrottle={200}
    />
  );
}
