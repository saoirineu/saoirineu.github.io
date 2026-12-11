import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import {
  createChurch,
  deleteChurch,
  ensureItalianReferenceChurches,
  fetchChurches,
  fetchWorks,
  updateChurch
} from '../lib/works';
import { fetchUsers } from '../lib/users';
import { useAuth } from '../providers/useAuth';
import { useSiteLocale } from '../providers/useSiteLocale';
import { ChurchFormSection, ChurchesListSection, type ChurchesCopy } from './churches/ChurchesSections';
import {
  buildChurchPayload,
  buildChurchUsageMap,
  initialChurchForm,
  prefillChurchForm,
  sortChurches,
  type ChurchFormState
} from './churches/form';

export default function ChurchesPage() {
  const { user } = useAuth();
  const { locale } = useSiteLocale();
  const qc = useQueryClient();
  const churchesQuery = useQuery({ queryKey: ['churches'], queryFn: fetchChurches });
  const worksQuery = useQuery({ queryKey: ['works'], queryFn: fetchWorks });
  const usersQuery = useQuery({ queryKey: ['users'], queryFn: fetchUsers });

  const [form, setForm] = useState<ChurchFormState>(initialChurchForm);
  const [editingId, setEditingId] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    ensureItalianReferenceChurches()
      .then(() => qc.invalidateQueries({ queryKey: ['churches'] }))
      .catch(() => undefined);
  }, [qc, user]);

  const copyByLocale: Record<'pt' | 'en' | 'es' | 'it', {
    title: string;
    intro: string;
    loginToCreate: string;
    requiredName: string;
    loginToDelete: string;
    confirmDelete: string;
    sections: ChurchesCopy;
  }> = {
    pt: {
      title: 'Igrejas', intro: 'Cadastro simples de casas com localização e linhagem.', loginToCreate: 'Faça login para cadastrar', requiredName: 'Nome é obrigatório', loginToDelete: 'Faça login para excluir', confirmDelete: 'Excluir esta igreja?', sections: { newChurch: 'Nova igreja', formHint: 'Preencha o nome e, se quiser, localização, linhagem e coordenadas (para mapa).', editing: 'Editando', loginToSave: 'Faça login para salvar', name: 'Nome', lineage: 'Categoria', notIceflu: 'Não ICEFLU', approaching: 'Em aproximação', otherLineage: 'Nome da linha', city: 'Cidade', state: 'Estado', country: 'País', leader: 'Dirigente', leaderEmail: 'Email do dirigente', churchEmail: 'Email da igreja', latitude: 'Latitude', longitude: 'Longitude', notes: 'Observações', saveChanges: 'Salvar alterações', createChurch: 'Cadastrar igreja', saving: 'Salvando...', cancelEdit: 'Cancelar edição', saved: 'Salvo.', map: 'Ver no mapa', works: 'Trabalhos', local: 'Local', responsible: 'Responsável', people: 'Pessoas', current: 'Atuais', initiation: 'Fardamento', edit: 'Editar', deleting: 'Excluindo...', delete: 'Excluir', churchesRegistered: 'Igrejas cadastradas', loading: 'Carregando...', noChurches: 'Nenhuma igreja cadastrada ainda.' }
    },
    en: {
      title: 'Churches', intro: 'Simple church registry with location and lineage.', loginToCreate: 'Sign in to create', requiredName: 'Name is required', loginToDelete: 'Sign in to delete', confirmDelete: 'Delete this church?', sections: { newChurch: 'New church', formHint: 'Fill in the name and, if desired, location, lineage, and coordinates (for maps).', editing: 'Editing', loginToSave: 'Sign in to save', name: 'Name', lineage: 'Category', notIceflu: 'Not ICEFLU', approaching: 'Joining ICEFLU', otherLineage: 'Lineage name', city: 'City', state: 'State', country: 'Country', leader: 'Leader', leaderEmail: 'Leader email', churchEmail: 'Church email', latitude: 'Latitude', longitude: 'Longitude', notes: 'Notes', saveChanges: 'Save changes', createChurch: 'Create church', saving: 'Saving...', cancelEdit: 'Cancel edit', saved: 'Saved.', map: 'View on map', works: 'Works', local: 'Location', responsible: 'Responsible', people: 'People', current: 'Current', initiation: 'Fardamento', edit: 'Edit', deleting: 'Deleting...', delete: 'Delete', churchesRegistered: 'Registered churches', loading: 'Loading...', noChurches: 'No churches registered yet.' }
    },
    es: {
      title: 'Iglesias', intro: 'Registro simple de casas con ubicación y linaje.', loginToCreate: 'Inicie sesión para registrar', requiredName: 'El nombre es obligatorio', loginToDelete: 'Inicie sesión para eliminar', confirmDelete: '¿Eliminar esta iglesia?', sections: { newChurch: 'Nueva iglesia', formHint: 'Complete el nombre y, si quiere, ubicación, linaje y coordenadas (para el mapa).', editing: 'Editando', loginToSave: 'Inicie sesión para guardar', name: 'Nombre', lineage: 'Categoría', notIceflu: 'No ICEFLU', approaching: 'En acercamiento', otherLineage: 'Nombre de la línea', city: 'Ciudad', state: 'Estado', country: 'País', leader: 'Dirigente', leaderEmail: 'Email del dirigente', churchEmail: 'Email de la iglesia', latitude: 'Latitud', longitude: 'Longitud', notes: 'Observaciones', saveChanges: 'Guardar cambios', createChurch: 'Registrar iglesia', saving: 'Guardando...', cancelEdit: 'Cancelar edición', saved: 'Guardado.', map: 'Ver en el mapa', works: 'Trabajos', local: 'Local', responsible: 'Responsable', people: 'Personas', current: 'Actuales', initiation: 'Fardamento', edit: 'Editar', deleting: 'Eliminando...', delete: 'Eliminar', churchesRegistered: 'Iglesias registradas', loading: 'Cargando...', noChurches: 'Todavía no hay iglesias registradas.' }
    },
    it: {
      title: 'Chiese', intro: 'Registro semplice delle case con posizione e linea.', loginToCreate: 'Accedi per registrare', requiredName: 'Il nome è obbligatorio', loginToDelete: 'Accedi per eliminare', confirmDelete: 'Eliminare questa chiesa?', sections: { newChurch: 'Nuova chiesa', formHint: 'Compila il nome e, se vuoi, posizione, linea e coordinate (per la mappa).', editing: 'Modifica', loginToSave: 'Accedi per salvare', name: 'Nome', lineage: 'Categoria', notIceflu: 'Non ICEFLU', approaching: 'In avvicinamento', otherLineage: 'Nome della linea', city: 'Città', state: 'Stato', country: 'Paese', leader: 'Dirigente', leaderEmail: 'Email del dirigente', churchEmail: 'Email della chiesa', latitude: 'Latitudine', longitude: 'Longitudine', notes: 'Osservazioni', saveChanges: 'Salva modifiche', createChurch: 'Registra chiesa', saving: 'Salvataggio...', cancelEdit: 'Annulla modifica', saved: 'Salvato.', map: 'Vedi sulla mappa', works: 'Lavori', local: 'Luogo', responsible: 'Responsabile', people: 'Persone', current: 'Attuali', initiation: 'Fardamento', edit: 'Modifica', deleting: 'Eliminazione...', delete: 'Elimina', churchesRegistered: 'Chiese registrate', loading: 'Caricamento...', noChurches: 'Nessuna chiesa registrata.' }
    }
  };

  const copy = copyByLocale[locale];

  const setField = <K extends keyof ChurchFormState>(field: K, value: ChurchFormState[K]) => {
    setForm(current => ({ ...current, [field]: value }));
  };

  const mutation = useMutation({
    mutationFn: async () => {
      if (!user) throw new Error(copy.loginToCreate);
      if (!form.name.trim()) throw new Error(copy.requiredName);

      const payload = buildChurchPayload(form);

      if (editingId) {
        return updateChurch(editingId, payload);
      }

      return createChurch(payload);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['churches'] });
      setForm(initialChurchForm);
      setEditingId(null);
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      if (!user) throw new Error(copy.loginToDelete);
      return deleteChurch(id);
    },
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['churches'] });
      if (editingId) {
        setEditingId(null);
        setForm(initialChurchForm);
      }
    }
  });

  const sortedChurches = useMemo(() => sortChurches(churchesQuery.data ?? []), [churchesQuery.data]);
  const churchUsage = useMemo(
    () => buildChurchUsageMap(worksQuery.data ?? [], usersQuery.data ?? []),
    [worksQuery.data, usersQuery.data]
  );

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold text-slate-900">{copy.title}</h1>
        <p className="text-sm text-slate-600">{copy.intro}</p>
      </div>

      <ChurchFormSection
        copy={copy.sections}
        editingId={editingId}
        errorMessage={mutation.error?.message}
        form={form}
        isSuccess={mutation.isSuccess}
        mutation={mutation}
        onCancelEdit={() => {
          setEditingId(null);
          setForm(initialChurchForm);
        }}
        onSubmit={() => mutation.mutate()}
        setField={setField}
        userPresent={!!user}
      />

      <ChurchesListSection
        copy={copy.sections}
        deleteMutation={deleteMutation}
        churches={sortedChurches}
        isLoading={churchesQuery.isLoading}
        onDelete={id => {
          if (!window.confirm(copy.confirmDelete)) {
            return;
          }

          deleteMutation.mutate(id);
        }}
        onEdit={church => {
          setEditingId(church.id);
          setForm(prefillChurchForm(church));
        }}
        churchUsage={churchUsage}
      />
    </div>
  );
}
