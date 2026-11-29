import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { useApp } from '../state/AppState';

type Variant = 'title' | 'heading' | 'body' | 'small' | 'muted';

export function AppText({
  variant = 'body',
  style,
  children,
  ...rest
}: {
  variant?: Variant;
  style?: StyleProp<TextStyle>;
  children: React.ReactNode;
  numberOfLines?: number;
  accessibilityRole?: 'header' | 'text';
}) {
  const { theme } = useApp();
  const size = {
    title: theme.base * 1.6,
    heading: theme.base * 1.15,
    body: theme.base,
    small: theme.base * 0.85,
    muted: theme.base * 0.9,
  }[variant];
  const weight = variant === 'title' || variant === 'heading' ? '700' : '400';
  return (
    <Text
      {...rest}
      style={[
        {
          color: variant === 'muted' ? theme.muted : theme.text,
          fontSize: size,
          fontWeight: weight,
          fontFamily: theme.fontFamily,
        },
        style,
      ]}
    >
      {children}
    </Text>
  );
}

export function Btn({
  label,
  onPress,
  kind = 'primary',
  style,
  disabled,
}: {
  label: string;
  onPress: () => void;
  kind?: 'primary' | 'ghost' | 'danger';
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
}) {
  const { theme } = useApp();
  const bg = kind === 'primary' ? theme.accent : 'transparent';
  const color =
    kind === 'primary' ? theme.onAccent : kind === 'danger' ? theme.danger : theme.accent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={[
        {
          minHeight: 44,
          paddingHorizontal: 16,
          borderRadius: theme.radius,
          backgroundColor: bg,
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? 0.5 : 1,
          borderWidth: kind === 'ghost' ? 1 : 0,
          borderColor: theme.line,
        },
        style,
      ]}
    >
      <Text
        style={{ color, fontWeight: '600', fontSize: theme.base, fontFamily: theme.fontFamily }}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function Chip({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const { theme } = useApp();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        minHeight: 40,
        paddingHorizontal: 14,
        borderRadius: theme.radius + 8,
        justifyContent: 'center',
        backgroundColor: selected ? theme.accent : theme.surfaceAlt,
        borderWidth: 1,
        borderColor: selected ? theme.accent : theme.line,
      }}
    >
      <Text
        style={{
          color: selected ? theme.onAccent : theme.text,
          fontSize: theme.base * 0.92,
          fontFamily: theme.fontFamily,
        }}
      >
        {selected ? '✓ ' : ''}
        {label}
      </Text>
    </Pressable>
  );
}

export function Row({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }, style]}>
      {children}
    </View>
  );
}

export function Field({
  label,
  value,
  onChangeText,
  multiline,
  placeholder,
  autoFocus,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  multiline?: boolean;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  const { theme } = useApp();
  return (
    <View style={{ gap: 4 }}>
      <AppText variant="small" style={{ color: theme.muted }}>
        {label}
      </AppText>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChangeText}
        multiline={multiline}
        placeholder={placeholder}
        placeholderTextColor={theme.muted}
        autoFocus={autoFocus}
        style={{
          minHeight: multiline ? 88 : 44,
          borderWidth: 1,
          borderColor: theme.line,
          borderRadius: theme.radius,
          paddingHorizontal: 12,
          paddingVertical: 8,
          color: theme.text,
          fontSize: theme.base,
          fontFamily: theme.fontFamily,
          backgroundColor: theme.surface,
          textAlignVertical: multiline ? 'top' : 'center',
        }}
      />
    </View>
  );
}

export function Sheet({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const { theme, layout, t } = useApp();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.backdrop}
      >
        <Pressable
          accessibilityLabel={t('close')}
          style={StyleSheet.absoluteFill}
          onPress={onClose}
        />
        <View
          style={{
            backgroundColor: theme.surface,
            borderRadius: theme.radius + 6,
            padding: theme.gap + 4,
            maxHeight: '90%',
            width: '100%',
            maxWidth: layout === 'phone' ? undefined : 520,
            alignSelf: 'center',
          }}
        >
          <AppText variant="heading" accessibilityRole="header" style={{ marginBottom: 8 }}>
            {title}
          </AppText>
          <ScrollView
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ gap: 12, paddingBottom: 4 }}
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export function ConfirmDelete({
  visible,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useApp();
  return (
    <Sheet visible={visible} title={t('confirmDeleteTitle')} onClose={onCancel}>
      <AppText variant="muted">{t('confirmDeleteBody')}</AppText>
      <Row style={{ justifyContent: 'flex-end' }}>
        <Btn label={t('cancel')} kind="ghost" onPress={onCancel} />
        <Btn label={t('delete')} kind="danger" onPress={onConfirm} />
      </Row>
    </Sheet>
  );
}

export function Fab({ onPress, label }: { onPress: () => void; label: string }) {
  const { theme } = useApp();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={{
        position: 'absolute',
        right: 20,
        bottom: 20,
        width: 56,
        height: 56,
        borderRadius: theme.id === 'elegant' ? 4 : 28,
        backgroundColor: theme.accent,
        alignItems: 'center',
        justifyContent: 'center',
        elevation: 3,
      }}
    >
      <Text style={{ color: theme.onAccent, fontSize: 30, lineHeight: 34 }}>+</Text>
    </Pressable>
  );
}

export function Empty({ text }: { text: string }) {
  return (
    <AppText variant="muted" style={{ paddingVertical: 24, textAlign: 'center' }}>
      {text}
    </AppText>
  );
}

export function Divider() {
  const { theme } = useApp();
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: theme.line }} />;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 16 },
});
