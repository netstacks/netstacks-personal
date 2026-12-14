import { useCallback, useEffect, useState } from 'react'
import AITabInput from '../AITabInput'
import SettingsSection from '../settings/SettingsSection'
import SettingsItem from '../settings/SettingsItem'
import SettingRow from '../settings/SettingRow'
import Switch from '../Switch'
import ApiResourcePicker from '../ApiResourcePicker'
import DialogFooter from '../DialogFooter'
import { listApiResources } from '../../api/quickActions'
import type { ApiResource } from '../../types/quickAction'
import {
  createNsoSource, deleteNsoSource, listNsoSources, testNsoSource, updateNsoSource, type NsoSource,
} from '../../api/nso'
import { useSettings } from '../../hooks/useSettings'
import { useSubmitting } from '../../hooks/useSubmitting'
import { useApiClientChanged } from '../api/apiClientEvents'
import { getErrorMessage } from '../../api/errors'
import { confirmDialog } from '../ConfirmDialog'
import { showToast } from '../Toast'
import { notifyNsoSourcesChanged, openNso } from './nsoEvents'

/** Settings → Integrations: the Cisco NSO on/off switch and its servers. */
export default function NsoSettingsSection() {
  const { settings, updateSetting } = useSettings()
  const enabled = settings['integrations.nsoEnabled'] === true
  const [sources, setSources] = useState<NsoSource[]>([])
  const [resources, setResources] = useState<ApiResource[]>([])
  const [editingId, setEditingId] = useState<string | 'new' | null>(null)
  const [form, setForm] = useState({ name: '', api_resource_id: '' })
  const submit = useSubmitting()

  const fetchSources = useCallback(async () => {
    try {
      setSources(await listNsoSources())
      notifyNsoSourcesChanged()
    } catch (err) {
      console.error('Failed to fetch NSO sources:', err)
    }
  }, [])
  const fetchResources = useCallback(() => {
    listApiResources().then(setResources).catch(() => {})
  }, [])

  useEffect(() => {
    if (!enabled) return
    void fetchSources()
    fetchResources()
  }, [enabled, fetchSources, fetchResources])
  useApiClientChanged(fetchResources)

  const resourceName = (id: string) => resources.find(r => r.id === id)?.name ?? 'Unknown resource'

  const save = async () => {
    if (!form.name.trim() || !form.api_resource_id) {
      showToast('Name and API resource are required', 'warning')
      return
    }
    const isNew = editingId === 'new'
    await submit.run(async () => {
      try {
        if (isNew) await createNsoSource(form.name.trim(), form.api_resource_id)
        else if (editingId) await updateNsoSource(editingId, { name: form.name.trim(), api_resource_id: form.api_resource_id })
        await fetchSources()
        setEditingId(null)
        showToast(`NSO server ${isNew ? 'added' : 'updated'}`, 'success')
      } catch (err) {
        showToast(getErrorMessage(err, 'Save failed'), 'error')
      }
    })
  }

  const test = async (s: NsoSource) => {
    showToast(`Testing ${s.name}…`, 'info')
    const result = await testNsoSource(s.id)
    showToast(
      `${s.name}: ${result.message}${result.success && result.version ? ` (NSO ${result.version})` : ''}`,
      result.success ? 'success' : 'error',
    )
  }

  const remove = async (s: NsoSource) => {
    const ok = await confirmDialog({
      title: 'Delete NSO server?',
      body: <>Remove <strong>{s.name}</strong> from NetStacks? Nothing changes on the NSO server, and sessions imported from it stay.</>,
      confirmLabel: 'Delete',
      destructive: true,
    })
    if (!ok) return
    await submit.run(async () => {
      try {
        await deleteNsoSource(s.id)
        await fetchSources()
        showToast('NSO server deleted', 'success')
      } catch (err) {
        showToast(getErrorMessage(err, 'Delete failed'), 'error')
      }
    })
  }

  return (
    <SettingsSection
      title="Cisco NSO"
      description={<>
        Work with your own Cisco NSO server from NetStacks: import its devices as sessions, run NSO
        actions such as check-sync, and create service instances from forms built from NSO&rsquo;s YANG
        models, with a dry-run before every commit. Needs an API Resource with Basic auth.
      </>}
      help={{
        topic: 'Cisco NSO',
        prompt: `Help me connect Cisco NSO to NetStacks. NSO is ${enabled ? 'turned on' : 'turned off'} and I have ${sources.length} NSO server(s)${sources.length ? ` (${sources.map(s => s.name).join(', ')})` : ''}. `
          + 'Read the "nso" topic with read_netstacks_doc, then walk me through it: turn on Cisco NSO in Settings → Integrations, check my API Resources (list_api_resources) or open a pre-filled one (propose_api_resource: base URL = my NSO web server such as https://nso.example.com:8888, auth = basic with my NSO username and password, test path /restconf/data/tailf-ncs-monitoring:ncs-state/version), then add an NSO server that points at it, and explain the Devices and Services views.',
      }}
      actions={enabled && editingId === null && (
        <button className="ns-btn ns-btn--small" onClick={() => { setForm({ name: '', api_resource_id: '' }); setEditingId('new') }}>+ Add NSO server</button>
      )}
    >
      <div className="settings-group">
        <SettingRow
          label="Enable Cisco NSO"
          description="Off hides the NSO window, its menu entries and the AI assistant's NSO tools. Saved servers are kept."
        >
          <Switch checked={enabled} onChange={v => updateSetting('integrations.nsoEnabled', v)} label="Enable Cisco NSO" />
        </SettingRow>
      </div>
      {enabled && (
        <>
          {editingId !== null && (
            <div className="settings-form">
              <div className="form-group">
                <label htmlFor="nso-source-name">Name</label>
                <AITabInput
                  id="nso-source-name"
                  placeholder="e.g. Lab NSO"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  disabled={submit.submitting}
                  aiField="NSO server name"
                  aiPlaceholder="Short name for this NSO server (environment or region)"
                  onAIValue={(v) => setForm({ ...form, name: v })}
                />
              </div>
              <ApiResourcePicker
                value={form.api_resource_id}
                onChange={(id) => setForm({ ...form, api_resource_id: id })}
                label="NSO API Resource"
                required
              />
              <p className="form-hint">
                Base URL is NSO&rsquo;s web server (for example https://nso.example.com:8888), with Basic auth using
                your own NSO username and password. NSO applies your NACM permissions to everything NetStacks does.
              </p>
              <DialogFooter
                primary={{ label: submit.submitting ? 'Saving…' : editingId === 'new' ? 'Add' : 'Save', onClick: save, disabled: submit.submitting }}
                onCancel={() => setEditingId(null)}
                cancelDisabled={submit.submitting}
                inline
              />
            </div>
          )}
          {sources.length === 0 ? (
            editingId === null && <p className="form-hint">No NSO server yet. Add one, then open it to see its devices and services.</p>
          ) : (
            <div className="settings-group">
              {sources.map((s) => (
                <SettingsItem
                  key={s.id}
                  title={s.name}
                  meta={<span>Resource: {resourceName(s.api_resource_id)}</span>}
                  actions={
                    <>
                      <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => openNso({ sourceId: s.id })}>Open</button>
                      <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => void test(s)}>Test</button>
                      <button className="ns-btn ns-btn--small ns-btn--ghost" onClick={() => { setForm({ name: s.name, api_resource_id: s.api_resource_id }); setEditingId(s.id) }} disabled={submit.submitting}>Edit</button>
                      <button className="ns-btn ns-btn--small ns-btn--ghost ns-btn--danger" onClick={() => void remove(s)} disabled={submit.submitting}>Delete</button>
                    </>
                  }
                />
              ))}
            </div>
          )}
        </>
      )}
    </SettingsSection>
  )
}
