import { router } from 'expo-router';
import { AdminShell, ADMIN_NAV, TAB_HREFS } from '../../components/admin/AdminShell';
import { Card, Divider, Row } from '../../components/ui';
import { useApp } from '../../lib/app-state';
import { Fragment } from 'react';

/** RQ-ADM-MOBILE — tela "Mais" da barra inferior do celular: as demais seções do painel. */
export default function AdminMore() {
  const { signOut } = useApp();
  const items = ADMIN_NAV.filter((n) => !TAB_HREFS.includes(n.href));
  return (
    <AdminShell title="Mais" subtitle="Outras seções do painel">
      <Card style={{ paddingVertical: 4 }}>
        {items.map((n, i) => (
          <Fragment key={n.href}>
            {i > 0 && <Divider />}
            <Row icon={n.icon} title={n.label} onPress={() => router.push(n.href as never)} />
          </Fragment>
        ))}
      </Card>
      <Card style={{ paddingVertical: 4, marginTop: 12 }}>
        <Row icon="home" title="Voltar ao app" onPress={() => router.replace('/home')} />
        <Divider />
        <Row
          icon="logout"
          title="Sair"
          onPress={async () => {
            await signOut();
            router.replace('/admin/login');
          }}
        />
      </Card>
    </AdminShell>
  );
}
