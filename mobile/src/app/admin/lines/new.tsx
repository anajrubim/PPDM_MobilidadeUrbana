import { router } from 'expo-router';
import { AdminShell } from '../../../components/admin/AdminShell';
import { emptyLine, LineForm } from '../../../components/admin/LineForm';
import { api } from '../../../lib/api';
import { queryClient } from '../../../lib/query';

/** US33 — nova linha. Ao salvar, quem usa a região é avisado (RF75). */
export default function NewLine() {
  return (
    <AdminShell title="Nova linha" subtitle="Dados, horários e trajeto">
      <LineForm
        initial={emptyLine()}
        initialStops={[]}
        submitLabel="Criar linha"
        onSubmit={async (body) => {
          const r = await api.post<{ id: number }>('/admin/lines', body);
          await queryClient.invalidateQueries({ queryKey: ['admin'] });
          await queryClient.invalidateQueries({ queryKey: ['lines'] });
          router.replace(`/admin/lines/${r.id}`);
        }}
      />
    </AdminShell>
  );
}
