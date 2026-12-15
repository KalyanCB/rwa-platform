import React from 'react';
import { Platform, View } from 'react-native';

// Lightweight HTML5 drag-and-drop for the web build. On native these degrade to plain
// Views (dragging is a no-op there; the popup "Move to" is the universal path).

export function DragItem({ id, children, disabled }: { id: string; children: React.ReactNode; disabled?: boolean }) {
  if (Platform.OS !== 'web' || disabled) return <View>{children}</View>;
  return React.createElement(
    'div',
    {
      draggable: true,
      onDragStart: (e: any) => {
        e.dataTransfer.setData('text/plain', id);
        e.dataTransfer.effectAllowed = 'move';
      },
      style: { cursor: 'grab' },
    },
    children,
  );
}

export function DropZone({
  onDropId,
  children,
  style,
}: {
  onDropId: (id: string) => void;
  children: React.ReactNode;
  style?: Record<string, unknown>;
}) {
  const [over, setOver] = React.useState(false);
  if (Platform.OS !== 'web') return <View>{children}</View>;
  return React.createElement(
    'div',
    {
      onDragOver: (e: any) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (!over) setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: any) => {
        e.preventDefault();
        setOver(false);
        const id = e.dataTransfer.getData('text/plain');
        if (id) onDropId(id);
      },
      style: { ...(style ?? {}), outline: over ? '2px dashed #3d8fd1' : 'none', borderRadius: 10, transition: 'outline 0.1s' },
    },
    children,
  );
}
