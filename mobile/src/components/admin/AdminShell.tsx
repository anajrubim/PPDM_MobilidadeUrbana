import { router, usePathname } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../../lib/app-state';
import { useKeyboardHeight } from '../../lib/keyboard';
import { useTheme } from '../../lib/theme';
import { Icon, type IconName } from '../Icon';
import { T } from '../ui';

/** RQ-ADM-MOBILE — larguras de corte da navegação do painel. */
export const SIDEBAR_MIN = 1024;
export const DRAWER_MIN = 600;
export type AdminNavMode = 'sidebar' | 'drawer' | 'tabs';
export const navModeFor = (width: number): AdminNavMode => (width >= SIDEBAR_MIN ? 'sidebar' : width >= DRAWER_MIN ? 'drawer' : 'tabs');

export const ADMIN_NAV: { href: string; label: string; icon: IconName }[] = [
  { href: '/admin', label: 'Visão geral', icon: 'bars' },
  { href: '/admin/lines', label: 'Linhas', icon: 'bus' },
  { href: '/admin/stops', label: 'Paradas', icon: 'pin' },
  { href: '/admin/import', label: 'Importar CSV', icon: 'upload' },
  { href: '/admin/maintenance', label: 'Manutenções', icon: 'wrench' },
  { href: '/admin/announcements', label: 'Comunicados', icon: 'megaphone' },
  { href: '/admin/reports', label: 'Relatórios', icon: 'layers' },
  { href: '/admin/moderation', label: 'Moderação', icon: 'flag' },
  { href: '/admin/fares', label: 'Tarifas', icon: 'card' },
  { href: '/admin/audit', label: 'Auditoria', icon: 'shield' },
];
/** Barra inferior no celular: 3 atalhos + "Mais". */
export const TAB_HREFS = ['/admin', '/admin/lines', '/admin/announcements'];

function isActive(path: string, href: string) {
  return href === '/admin' ? path === '/admin' || path === '/admin/index' : path === href || path.startsWith(`${href}/`);
}

/**
 * B-02 — moldura do painel: barra lateral fixa (≥ 1024 px), gaveta (600–1023 px) ou barra inferior (< 600 px) + tela "Mais".
 * Conteúdo com largura máxima, sem rolagem horizontal.
 */
export function AdminShell({
  title,
  subtitle,
  actions,
  children,
  scroll = true,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
  children: ReactNode;
  scroll?: boolean;
}) {
  const theme = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const path = usePathname();
  const mode = navModeFor(width);
  const [drawer, setDrawer] = useState(false);

  const header = (
    <View
      style={{
        paddingTop: mode === 'sidebar' ? 16 : insets.top + 10,
        paddingBottom: 12,
        paddingHorizontal: 16,
        backgroundColor: mode === 'sidebar' ? theme.colors.surface : theme.colors.heroFrom,
        borderBottomWidth: 1,
        borderBottomColor: theme.colors.border,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
      }}
    >
      {mode === 'drawer' && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Abrir menu"
          onPress={() => setDrawer(true)}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -10 }}
        >
          <Icon name="menu" size={22} color="#fff" />
        </Pressable>
      )}
      {mode === 'tabs' && router.canGoBack() && !TAB_HREFS.includes(path) && path !== '/admin/more' && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Voltar"
          onPress={() => router.back()}
          style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginLeft: -10 }}
        >
          <Icon name="back" size={22} color="#fff" />
        </Pressable>
      )}
      <View style={{ flex: 1 }}>
        <T v="h2" color={mode === 'sidebar' ? theme.colors.text : '#fff'} numberOfLines={1} style={{ fontSize: mode === 'tabs' ? 18 : 22 }}>
          {title}
        </T>
        {subtitle ? (
          <T v="small" color={mode === 'sidebar' ? theme.colors.textSoft : '#BFD3E0'} numberOfLines={1}>
            {subtitle}
          </T>
        ) : null}
      </View>
      {actions}
    </View>
  );

  const body = (
    <View
      style={{
        width: '100%',
        maxWidth: 1200,
        alignSelf: 'center',
        padding: mode === 'tabs' ? 14 : 24,
        paddingBottom: mode === 'tabs' ? 90 + insets.bottom : 40,
      }}
    >
      {children}
    </View>
  );

  return (
    <View style={{ flex: 1, flexDirection: 'row', backgroundColor: theme.colors.bg }}>
      {mode === 'sidebar' && <Sidebar path={path} />}
      <View style={{ flex: 1, minWidth: 0 }}>
        {header}
        {scroll ? (
          <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
            {body}
            <View style={{ height: keyboardHeight }} />
          </ScrollView>
        ) : (
          <View style={{ flex: 1 }}>{body}</View>
        )}
        {mode === 'tabs' && <BottomTabs path={path} />}
      </View>
      {mode === 'drawer' && (
        <Modal visible={drawer} transparent animationType="fade" onRequestClose={() => setDrawer(false)}>
          <View style={{ flex: 1, flexDirection: 'row' }}>
            <Sidebar path={path} onNavigate={() => setDrawer(false)} />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Fechar menu"
              onPress={() => setDrawer(false)}
              style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)' }}
            />
          </View>
        </Modal>
      )}
    </View>
  );
}

function Sidebar({ path, onNavigate }: { path: string; onNavigate?: () => void }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { user, signOut } = useApp();
  const go = (href: string) => {
    onNavigate?.();
    router.push(href as never);
  };
  return (
    <View style={{ width: 248, backgroundColor: theme.colors.heroFrom, paddingTop: insets.top + 18, paddingBottom: 16 }}>
      <View style={{ paddingHorizontal: 20, marginBottom: 18 }}>
        <T v="h3" color="#fff">
          Mobilidade Urbana
        </T>
        <T v="caption" color="#BFD3E0">
          Painel administrativo
        </T>
      </View>
      <ScrollView>
        {ADMIN_NAV.map((n) => {
          const active = isActive(path, n.href);
          return (
            <Pressable
              key={n.href}
              accessibilityRole="link"
              accessibilityState={{ selected: active }}
              accessibilityLabel={n.label}
              onPress={() => go(n.href)}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                minHeight: 44,
                paddingHorizontal: 20,
                backgroundColor: active ? 'rgba(255,255,255,0.14)' : undefined,
                borderLeftWidth: 3,
                borderLeftColor: active ? theme.colors.amber : 'transparent',
              }}
            >
              <Icon name={n.icon} size={18} color="#fff" />
              <T v="body" color="#fff" style={{ fontFamily: active ? theme.font.bold : theme.font.medium }}>
                {n.label}
              </T>
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={{ paddingHorizontal: 20, gap: 6, marginTop: 8 }}>
        <T v="caption" color="#BFD3E0" numberOfLines={1}>
          {user?.email}
        </T>
        <Pressable
          accessibilityRole="button"
          onPress={() => go('/home')}
          style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
        >
          <Icon name="home" size={16} color="#fff" />
          <T v="small" color="#fff">
            Voltar ao app
          </T>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={async () => {
            onNavigate?.();
            await signOut();
            router.replace('/admin/login');
          }}
          style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 8 }}
        >
          <Icon name="logout" size={16} color="#fff" />
          <T v="small" color="#fff">
            Sair
          </T>
        </Pressable>
      </View>
    </View>
  );
}

function BottomTabs({ path }: { path: string }) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const tabs = [...ADMIN_NAV.filter((n) => TAB_HREFS.includes(n.href)), { href: '/admin/more', label: 'Mais', icon: 'dots' as IconName }];
  const moreActive = !TAB_HREFS.some((h) => isActive(path, h));
  return (
    <View
      accessibilityRole="tablist"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        flexDirection: 'row',
        backgroundColor: theme.colors.surface,
        borderTopWidth: 1,
        borderTopColor: theme.colors.border,
        paddingBottom: insets.bottom,
      }}
    >
      {tabs.map((t) => {
        const active = t.href === '/admin/more' ? moreActive : isActive(path, t.href);
        return (
          <Pressable
            key={t.href}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            // react-native-web 0.21 ignora accessibilityState: sem isto a aba ativa não é anunciada no navegador
            aria-selected={active}
            accessibilityLabel={t.label}
            onPress={() => router.replace(t.href as never)}
            style={{ flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 56, gap: 2 }}
          >
            <Icon name={t.icon} size={20} color={active ? theme.colors.primary : theme.colors.textFaint} />
            <T v="caption" color={active ? theme.colors.primary : theme.colors.textFaint} style={{ fontSize: 11 }}>
              {t.label}
            </T>
          </Pressable>
        );
      })}
    </View>
  );
}
