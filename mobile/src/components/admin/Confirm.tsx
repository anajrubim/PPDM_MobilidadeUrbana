import type { ReactNode } from 'react';
import { Modal, Pressable, View } from 'react-native';
import { useTheme } from '../../lib/theme';
import { Button, T } from '../ui';

/** Confirmação das ações destrutivas do painel (funciona igual no celular e no navegador). */
export function Confirm({
  visible,
  title,
  message,
  confirmLabel = 'Confirmar',
  destructive,
  busy,
  onConfirm,
  onCancel,
  children,
}: {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const theme = useTheme();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Cancelar"
        onPress={onCancel}
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'center', padding: 20 }}
      >
        <Pressable
          accessibilityRole="alert"
          onPress={() => undefined}
          style={{
            backgroundColor: theme.colors.surface,
            borderRadius: 16,
            padding: 20,
            gap: 10,
            width: '100%',
            maxWidth: 460,
            alignSelf: 'center',
          }}
        >
          <T v="h2">{title}</T>
          {message ? <T v="body">{message}</T> : null}
          {children}
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 8, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
            <Button title="Cancelar" variant="ghost" onPress={onCancel} />
            <Button title={confirmLabel} variant={destructive ? 'danger' : 'primary'} onPress={onConfirm} loading={busy} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
