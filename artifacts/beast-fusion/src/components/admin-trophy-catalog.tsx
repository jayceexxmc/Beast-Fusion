import { useCallback, useEffect, useState } from 'react';
import { AdminTrophyCatalogPanel, type Trophy, type TrophyMachine } from './trophies-ui';
import { discardFreshUpload, downloadCatalogArtForCrop, uploadSharedArt } from '@/lib/admin-db';
import { loadAdminTrophyCatalog, loadAdminTrophyMachines, saveAdminTrophy } from '@/lib/trophies-db';
import { AdminCustomTrophyReview } from './admin-custom-trophy-review';
import { AdminTrophyMachines } from './admin-trophy-machines';
import { AdminTrophyEvolutionRemakes } from './admin-trophy-evolution-remakes';

type Notify = (text: string, tone?: 'error' | 'success') => void;

export function AdminTrophyCatalog({ notify, onMessagePlayers }: { notify: Notify; onMessagePlayers?: () => void }) {
  const [trophies, setTrophies] = useState<Trophy[]>([]);
  const [machines, setMachines] = useState<TrophyMachine[]>([]);
  const [selectedMachineId, setSelectedMachineId] = useState('');
  const [machinesLoading, setMachinesLoading] = useState(true);
  const [machineError, setMachineError] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const reloadMachines = useCallback(async () => {
    setMachineError('');
    setMachinesLoading(true);
    try {
      const nextMachines = await loadAdminTrophyMachines();
      setMachines(nextMachines);
      setSelectedMachineId(current => nextMachines.some(machine => machine.id === current)
        ? current
        : nextMachines.find(machine => machine.active)?.id ?? nextMachines[0]?.id ?? '');
    } catch (reason) {
      setMachineError(reason instanceof Error ? reason.message : 'Could not load Trophy Machines.');
    } finally {
      setMachinesLoading(false);
    }
  }, []);
  useEffect(() => { void reloadMachines(); }, [reloadMachines]);

  const reload = useCallback(async () => {
    setError('');
    if (!selectedMachineId) {
      setTrophies([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try { setTrophies(await loadAdminTrophyCatalog(selectedMachineId)); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Could not load the trophy catalog.'); }
    finally { setLoading(false); }
  }, [selectedMachineId]);
  useEffect(() => {
    if (!machinesLoading && !machineError) void reload();
    else if (machineError) setLoading(false);
  }, [machineError, machinesLoading, reload]);
  const save = async (input: { id?: string | null; machine_id: string; name: string; image_path: string; active: boolean }) => {
    setSaving(true);
    try {
      await saveAdminTrophy(input);
      const machineName = machines.find(machine => machine.id === input.machine_id)?.name ?? 'the selected machine';
      notify(input.id ? `Trophy updated for ${machineName}.` : `Trophy added to ${machineName}.`, 'success');
      await reload();
    } catch (error) {
      throw new Error(error instanceof Error ? error.message : 'Could not save this trophy.');
    } finally { setSaving(false); }
  };
  return <div className="page-wrap">
    <div className="page-heading"><div><div className="eyebrow">Admin · trophies</div><h1>Trophy catalog</h1><p className="subhead">Add and manage prizes for each Trophy Machine. Deactivated trophies stay in player collections.</p></div></div>
       <AdminTrophyCatalogPanel trophies={trophies} machines={machines} selectedMachineId={selectedMachineId}
       machineLoading={machinesLoading} machineError={machineError} onSelectMachine={setSelectedMachineId} onRetryMachines={() => void reloadMachines()}
       loading={loading} saving={saving} catalogError={error} onRetry={() => void reload()}
        onUpload={uploadSharedArt} onDownloadForCrop={downloadCatalogArtForCrop} onDiscardUpload={discardFreshUpload}
        onSave={save} onMessagePlayers={onMessagePlayers} />
      <AdminTrophyMachines notify={notify} onUpload={uploadSharedArt} onMachinesChanged={() => void reloadMachines()} />
      <AdminTrophyEvolutionRemakes notify={notify} />
     <AdminCustomTrophyReview notify={notify} />
  </div>;
}
