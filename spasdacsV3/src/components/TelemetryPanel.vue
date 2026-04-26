<template>
  <div class="telemetry-panel" v-if="cell">
    <!-- ── Section header ────────────────────────────────────────────── -->
    <div class="tp-header">
      <span class="tp-title">Telemetry</span>

      <!-- Gateway status pill -->
      <button
        ref="gwPillEl"
        class="gw-pill"
        :class="gatewayAvailable ? 'gw-ok' : 'gw-off'"
        :title="gatewayAvailable
          ? `${suggestions.length} mnemonics loaded — click to configure`
          : 'Gateway offline — click to configure'"
        @click="toggleGwConfig"
      >
        <span class="gw-dot" :class="{ spinning: mnemonicsLoading }"></span>
        {{ mnemonicsLoading ? '…' : gatewayAvailable ? suggestions.length + ' mnemonics' : 'Offline' }}
      </button>
    </div>

    <!-- Gateway config popover (Teleport to body to escape overflow clipping) -->
    <Teleport to="body">
      <div
        v-if="showGwConfig"
        class="gw-popover-fixed"
        :style="{ top: gwPopTop, right: gwPopRight }"
      >
        <div class="gw-popover-title">Gateway URL</div>
        <div class="gw-url-row">
          <input
            class="gw-url-input"
            v-model="gwUrlDraft"
            placeholder="http://localhost:8090"
            @keyup.enter="applyGwUrl"
          />
          <button class="gw-connect-btn" @click="applyGwUrl" :disabled="mnemonicsLoading">
            {{ mnemonicsLoading ? '…' : 'Connect' }}
          </button>
        </div>
        <div v-if="lastError" class="gw-error">{{ lastError }}</div>
        <div v-else-if="gatewayAvailable" class="gw-success">
          ✓ {{ suggestions.length }} mnemonics loaded
        </div>
      </div>
    </Teleport>

    <!-- ── Existing bindings list ─────────────────────────────────────── -->
    <div v-if="!bindings.length" class="bindings-empty">
      No bindings — add one below.
    </div>

    <div
      v-for="(binding, idx) in bindings"
      :key="binding.id"
      class="binding-card"
      :class="{ 'binding-card-editing': editingIdx === idx }"
    >
      <div class="binding-header">
        <span class="binding-topic">{{ binding.topic }}</span>
        <div class="binding-actions">
          <button class="btn-edit-binding" @click="editBinding(idx)" title="Edit">✎</button>
          <button class="btn-remove" @click="removeBinding(idx)" title="Remove">✕</button>
        </div>
      </div>
      <div class="binding-meta">
        <span class="binding-target">→ {{ binding.targetProp }}</span>
      </div>
      <div v-if="binding.rules?.length" class="binding-rules">
        <div v-for="(rule, ri) in binding.rules" :key="ri" class="rule-row">
          <code class="rule-cond">{{ rule.condition }}</code>
          <span class="rule-arrow">→</span>
          <span class="rule-val" :style="{ color: rule.value.startsWith('#') ? rule.value : undefined }">
            {{ rule.value }}
          </span>
        </div>
      </div>
      <div v-if="binding.transform" class="binding-transform">
        <code>{{ binding.transform }}</code>
      </div>
      <div v-if="binding.transformScript" class="binding-transform">
        <span class="script-badge">⚡ Transform</span>
        <code class="script-snippet">{{ binding.transformScript.slice(0, 60) }}{{ binding.transformScript.length > 60 ? '…' : '' }}</code>
      </div>
      <div v-if="binding.script" class="binding-script-preview">
        <span class="script-badge">⚡ Script</span>
        <code class="script-snippet">{{ binding.script.slice(0, 90) }}{{ binding.script.length > 90 ? '…' : '' }}</code>
      </div>
    </div>

    <!-- ── Add / Edit form ────────────────────────────────────────────── -->
    <div class="add-binding">
      <button v-if="!showForm" class="btn-add" @click="openAdd">+ Add Binding</button>

      <div v-else class="add-form" :key="formKey">
        <div class="form-section-title">
          {{ editingIdx !== null ? '✎ Edit Binding' : '+ New Binding' }}
          <button class="btn-advanced-mode" @click="showScriptEditor = true" title="Open Monaco script editor">⚡ Advanced</button>
        </div>

        <!-- Subsystem filter -->
        <div class="field">
          <span class="field-label">
            Subsystem
            <span v-if="pickerLoading" class="loading-inline">⟳</span>
          </span>
          <select v-model="draft.subsystem" class="field-select" @change="onSubsystemChange">
            <option value="">— All subsystems —</option>
            <option v-for="s in subsystems" :key="s" :value="s">{{ s }}</option>
          </select>
        </div>

        <!-- Mnemonic input with datalist -->
        <label class="field">
          <span class="field-label">Mnemonic</span>
          <input
            class="field-input"
            list="tp-topics-list"
            v-model="draft.topic"
            placeholder="Select or type mnemonic…"
            @change="onMnemonicChange"
          />
          <datalist id="tp-topics-list">
            <option v-for="m in mnemSuggestions" :key="m" :value="m" />
          </datalist>
        </label>

        <!-- Range chips (discrete states) -->
        <div v-if="rangeValues.length" class="field">
          <span class="field-label">Possible states — click to add rule</span>
          <div class="range-chips">
            <button
              v-for="v in rangeValues" :key="v"
              class="btn-chip" type="button"
              @click="addRangeRule(v)"
            >{{ v }}</button>
          </div>
        </div>

        <!-- Transform preset -->
        <div class="field">
          <span class="field-label">Transform (optional, applied before rules)</span>
          <div class="transform-row">
            <select
              class="field-select transform-preset-select"
              :value="transformPreset"
              @change="setTransformPreset(($event.target as HTMLSelectElement).value as TransformPreset)"
            >
              <option value="none">None</option>
              <option value="round1">Round to 1 decimal</option>
              <option value="round2">Round to 2 decimals</option>
              <option value="custom">Custom</option>
            </select>
            <button class="btn-advanced-mode" type="button" @click="openTransformEditor" title="Open transform script editor">⚡ Advanced</button>
          </div>
          <input
            v-show="transformPreset === 'custom'"
            class="field-input field-input-mt"
            type="text"
            v-model="draft.transform"
            placeholder='Math.round(value) + " RPM"'
          />
        </div>

        <!-- Target property -->
        <label class="field">
          <span class="field-label">Target Property</span>
          <select v-model="draft.targetProp" class="field-select">
            <option v-for="p in TARGET_PROPS" :key="p.value" :value="p.value">{{ p.label }}</option>
          </select>
        </label>

        <!-- Rules rows -->
        <div class="field">
          <span class="field-label">Rules (condition → value)</span>
          <div v-for="(rule, ri) in draft.rules" :key="ri" class="new-rule-row">
            <input
              class="rule-input" type="text" :value="rule.condition"
              placeholder="value === 1"
              @input="rule.condition = ($event.target as HTMLInputElement).value"
            />
            <span>→</span>
            <input
              class="rule-input color-input" type="text" :value="rule.value"
              placeholder="#27ae60"
              @input="rule.value = ($event.target as HTMLInputElement).value"
            />
            <button class="btn-remove-rule" @click="draft.rules!.splice(ri, 1)">✕</button>
          </div>
          <button class="btn-add-rule" @click="draft.rules!.push({ condition: '', value: '' })">+ rule</button>
        </div>

        <div class="form-actions">
          <button class="btn-cancel" @click="cancelForm">Cancel</button>
          <button class="btn-apply" @click="commitBinding">
            {{ editingIdx !== null ? 'Update' : 'Apply' }}
          </button>
        </div>
      </div>
    </div>

    <!-- ── Script editor modals (Teleport to body) ────────────────────── -->
    <Teleport to="body">
      <TelemetryScriptEditor
        v-if="showScriptEditor"
        v-model="draft.script"
        :mnemonic="draft.topic"
        :range-values="rangeValues"
        mode="script"
        @save="onScriptSave"
        @cancel="showScriptEditor = false"
      />
      <TelemetryScriptEditor
        v-if="showTransformEditor"
        v-model="draft.transformScript"
        :mnemonic="draft.topic"
        :range-values="rangeValues"
        mode="transform"
        @save="onTransformSave"
        @cancel="showTransformEditor = false"
      />
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { ref, watch, computed, onMounted } from 'vue'
import type { dia } from '@joint/plus'
import type { TelemetryBinding, BindingRule } from '../types'
import { TARGET_PROPS } from '../types'
import TelemetryScriptEditor from './TelemetryScriptEditor.vue'
import {
  gatewayUrl,
  gatewayAvailable,
  mnemonicsLoading,
  subsystems,
  liveMnemonics,
  mnemonicCatalog,
  lastError,
  loadMnemonics,
  loadMnemonicsForSubsystem,
  loadMnemonicRange,
  buildSuggestions,
} from '../services/mnemonicStore'

// ── Props ──────────────────────────────────────────────────────────────────
const props = defineProps<{
  cell: dia.Element | dia.Link | null
  graph: dia.Graph
}>()

// ── Gateway config popover ─────────────────────────────────────────────────
const gwPillEl    = ref<HTMLButtonElement | null>(null)
const showGwConfig = ref(false)
const gwUrlDraft  = ref(gatewayUrl.value)
const gwPopTop    = ref('0px')
const gwPopRight  = ref('0px')

function toggleGwConfig() {
  showGwConfig.value = !showGwConfig.value
  if (showGwConfig.value && gwPillEl.value) {
    const rect = gwPillEl.value.getBoundingClientRect()
    gwPopTop.value   = rect.bottom + 6 + 'px'
    gwPopRight.value = window.innerWidth - rect.right + 'px'
  }
}

async function applyGwUrl() {
  showGwConfig.value = false
  await loadMnemonics(true, gwUrlDraft.value)
}

const suggestions = computed(() => buildSuggestions())

// Load mnemonics on mount
onMounted(() => { loadMnemonics() })

// ── Bindings state ────────────────────────────────────────────────────────
const bindings  = ref<TelemetryBinding[]>([])
const editingIdx = ref<number | null>(null)
const showForm  = ref(false)
const formKey   = ref(0)

// Watch cell changes → reload bindings
watch(() => props.cell, (cell) => {
  bindings.value = cell
    ? ((cell.prop('telemetryBindings') as TelemetryBinding[] | undefined) ?? [])
    : []
  cancelForm()
}, { immediate: true })

function saveToCell() {
  props.cell?.prop('telemetryBindings', [...bindings.value])
}

// ── Draft form ────────────────────────────────────────────────────────────
type TransformPreset = 'none' | 'round1' | 'round2' | 'custom'
const transformPreset = ref<TransformPreset>('none')

function makeDraft(): TelemetryBinding {
  return {
    id:         crypto.randomUUID(),
    topic:      '',
    targetProp: 'attrs/body/fill',
    rules:      [],
    transform:  '',
    script:     '',
    transformScript: '',
    subsystem:  '',
    rangeValues: [],
  }
}

const draft = ref<TelemetryBinding>(makeDraft())
const pickerLoading = ref(false)
const mnemSuggestions = ref<string[]>([])
const rangeValues = ref<string[]>([])
const showScriptEditor   = ref(false)
const showTransformEditor = ref(false)

// ── Mnemonic suggestions ──────────────────────────────────────────────────
watch(() => props.cell, () => {
  if (!draft.value.subsystem) {
    mnemSuggestions.value = suggestions.value.map(s => s.value)
  }
})

async function onSubsystemChange() {
  const sub = draft.value.subsystem
  mnemSuggestions.value = []
  rangeValues.value = []
  if (!sub) {
    mnemSuggestions.value = suggestions.value.map(s => s.value)
    return
  }
  pickerLoading.value = true
  const result = await loadMnemonicsForSubsystem(sub)
  mnemSuggestions.value = result.length
    ? result
    : mnemonicCatalog.value.filter(m => m.subsystem === sub).map(m => m.mnemonic)
  pickerLoading.value = false
}

async function onMnemonicChange() {
  const mnem = draft.value.topic
  rangeValues.value = []
  if (!mnem) return
  const sub = draft.value.subsystem
    ?? mnemonicCatalog.value.find(m => m.mnemonic === mnem)?.subsystem
    ?? ''
  if (sub) {
    rangeValues.value = await loadMnemonicRange(sub, mnem)
    draft.value.rangeValues = rangeValues.value
  }
}

function addRangeRule(v: string) {
  if (!draft.value.rules) draft.value.rules = []
  const exists = draft.value.rules.some(r => r.condition === `value === "${v}"` || r.condition === `value === '${v}'`)
  if (!exists) {
    draft.value.rules.push({ condition: `value === "${v}"`, value: '' })
  }
}

// ── Transform presets ──────────────────────────────────────────────────────
function setTransformPreset(p: TransformPreset) {
  transformPreset.value = p
  if (p === 'round1') draft.value.transform = 'Math.round(value * 10) / 10'
  else if (p === 'round2') draft.value.transform = 'Math.round(value * 100) / 100'
  else if (p === 'none') draft.value.transform = ''
  // 'custom' → keep what the user typed
}

function openTransformEditor() {
  if (!draft.value.transformScript?.trim()) {
    draft.value.transformScript = ''
  }
  showTransformEditor.value = true
}

function onTransformSave() {
  showTransformEditor.value = false
  if (draft.value.transformScript?.trim()) {
    transformPreset.value = 'custom'
    draft.value.transform = ''
  }
}

// ── Advanced script editor ─────────────────────────────────────────────────
function onScriptSave() {
  showScriptEditor.value = false
}

// ── Binding CRUD ───────────────────────────────────────────────────────────
function openAdd() {
  editingIdx.value = null
  draft.value = makeDraft()
  transformPreset.value = 'none'
  rangeValues.value = []
  mnemSuggestions.value = suggestions.value.map(s => s.value)
  formKey.value++
  showForm.value = true
}

function editBinding(idx: number) {
  const b = bindings.value[idx]
  editingIdx.value = idx
  draft.value = JSON.parse(JSON.stringify(b)) as TelemetryBinding
  if (!draft.value.rules) draft.value.rules = []

  // Restore transform preset
  if (b.transformScript?.trim()) {
    transformPreset.value = 'custom'
  } else if (b.transform === 'Math.round(value * 10) / 10') {
    transformPreset.value = 'round1'
  } else if (b.transform === 'Math.round(value * 100) / 100') {
    transformPreset.value = 'round2'
  } else if (b.transform?.trim()) {
    transformPreset.value = 'custom'
  } else {
    transformPreset.value = 'none'
  }

  rangeValues.value = b.rangeValues ?? []
  mnemSuggestions.value = suggestions.value.map(s => s.value)
  formKey.value++
  showForm.value = true
}

function removeBinding(idx: number) {
  bindings.value.splice(idx, 1)
  saveToCell()
}

function commitBinding() {
  const b = { ...draft.value }
  b.id ||= crypto.randomUUID()
  // Clean up empty rules
  b.rules = (b.rules ?? []).filter(r => r.condition.trim() || r.value.trim()) as BindingRule[]
  if (b.transform?.trim() === '') b.transform = undefined as any
  if (b.script?.trim() === '') b.script = undefined as any
  if (b.transformScript?.trim() === '') b.transformScript = undefined as any

  if (editingIdx.value !== null) {
    bindings.value[editingIdx.value] = b
  } else {
    bindings.value.push(b)
  }
  saveToCell()
  cancelForm()
}

function cancelForm() {
  showForm.value = false
  editingIdx.value = null
}
</script>

<style scoped>
.telemetry-panel {
  border-top: 1px solid #2a3040;
  background: #1a2030;
  padding: 0 0 12px;
  flex-shrink: 0;
}

/* ── Header ──────────────────────────────────────────────────────── */
.tp-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px 6px;
  gap: 8px;
}

.tp-title {
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: #7090b0;
}

/* ── Gateway pill ────────────────────────────────────────────────── */
.gw-pill {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 12px;
  border: 1px solid transparent;
  font-size: 11px;
  cursor: pointer;
  transition: opacity 0.15s;
}
.gw-pill:hover { opacity: 0.8; }

.gw-ok  { background: #163320; border-color: #2d6a3a; color: #4caf7d; }
.gw-off { background: #2a1818; border-color: #5a2a2a; color: #e57373; }

.gw-dot {
  width: 6px; height: 6px;
  border-radius: 50%;
  background: currentColor;
  flex-shrink: 0;
}
.gw-dot.spinning { animation: spin 1s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }

/* ── Gateway popover ─────────────────────────────────────────────── */
.gw-popover-fixed {
  position: fixed;
  z-index: 9000;
  background: #1a2030;
  border: 1px solid #3a4a6a;
  border-radius: 8px;
  padding: 12px;
  min-width: 260px;
  box-shadow: 0 8px 32px rgba(0,0,0,0.5);
}

.gw-popover-title {
  font-size: 11px;
  font-weight: 600;
  color: #7090b0;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  margin-bottom: 8px;
}

.gw-url-row { display: flex; gap: 6px; }

.gw-url-input {
  flex: 1;
  background: #161c2c;
  border: 1px solid #3a4a6a;
  color: #c8d8f0;
  border-radius: 4px;
  padding: 4px 8px;
  font-size: 12px;
}

.gw-connect-btn {
  background: #223350;
  border: 1px solid #4a90d9;
  color: #4a90d9;
  border-radius: 4px;
  padding: 4px 10px;
  font-size: 12px;
  cursor: pointer;
}
.gw-connect-btn:hover:not(:disabled) { background: #4a90d9; color: #fff; }
.gw-connect-btn:disabled { opacity: 0.5; }

.gw-error   { font-size: 11px; color: #e57373; margin-top: 6px; }
.gw-success { font-size: 11px; color: #4caf7d; margin-top: 6px; }

/* ── Bindings empty ──────────────────────────────────────────────── */
.bindings-empty {
  font-size: 12px;
  color: #5a7090;
  padding: 6px 12px 4px;
  font-style: italic;
}

/* ── Binding card ────────────────────────────────────────────────── */
.binding-card {
  margin: 4px 10px;
  background: #1e2840;
  border: 1px solid #2a3a5a;
  border-radius: 6px;
  padding: 7px 10px;
  font-size: 12px;
  transition: border-color 0.15s;
}
.binding-card:hover { border-color: #3a5080; }
.binding-card-editing { border-color: #4a90d9 !important; }

.binding-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.binding-topic {
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 12px;
  color: #89dceb;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.binding-actions {
  display: flex;
  gap: 4px;
  flex-shrink: 0;
}

.btn-edit-binding, .btn-remove {
  background: transparent;
  border: none;
  color: #5a7090;
  cursor: pointer;
  padding: 1px 5px;
  border-radius: 3px;
  font-size: 13px;
  line-height: 1.3;
  transition: color 0.15s, background 0.15s;
}
.btn-edit-binding:hover { color: #4a90d9; background: #223044; }
.btn-remove:hover       { color: #e57373; background: #2a1818; }

.binding-meta { margin-top: 3px; }

.binding-target {
  font-size: 11px;
  color: #7090b0;
  font-family: 'Consolas', 'Courier New', monospace;
}

.binding-rules {
  margin-top: 4px;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.rule-row {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
}

.rule-cond {
  color: #a0c0e0;
  font-family: 'Consolas', 'Courier New', monospace;
  background: #0d1520;
  padding: 1px 5px;
  border-radius: 3px;
}

.rule-arrow { color: #5a7090; }

.rule-val {
  font-family: 'Consolas', 'Courier New', monospace;
  color: #c8d8f0;
}

.binding-transform {
  margin-top: 4px;
  font-size: 11px;
  color: #a0b0c8;
}
.binding-transform code {
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 11px;
  background: #0d1520;
  padding: 1px 5px;
  border-radius: 3px;
}

.script-badge {
  font-size: 10px;
  color: #f9c74f;
  background: #1f1d00;
  border: 1px solid #6a5200;
  border-radius: 3px;
  padding: 1px 5px;
  margin-right: 4px;
}

.binding-script-preview {
  margin-top: 4px;
  font-size: 11px;
  display: flex;
  align-items: center;
  gap: 4px;
}

.script-snippet {
  font-family: 'Consolas', 'Courier New', monospace;
  font-size: 11px;
  color: #7090b0;
}

/* ── Add binding section ─────────────────────────────────────────── */
.add-binding {
  margin: 8px 10px 0;
}

.btn-add {
  width: 100%;
  padding: 6px 0;
  background: #1e2840;
  border: 1px dashed #3a5080;
  color: #4a90d9;
  border-radius: 5px;
  cursor: pointer;
  font-size: 12px;
  transition: background 0.15s, border-color 0.15s;
}
.btn-add:hover { background: #223350; border-color: #4a90d9; }

/* ── Add / Edit form ─────────────────────────────────────────────── */
.add-form {
  background: #151e30;
  border: 1px solid #2a3a5a;
  border-radius: 6px;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.form-section-title {
  font-size: 12px;
  font-weight: 600;
  color: #7090b0;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.btn-advanced-mode {
  font-size: 11px;
  padding: 3px 8px;
  background: #1f1d00;
  border: 1px solid #6a5200;
  color: #f9c74f;
  border-radius: 4px;
  cursor: pointer;
  transition: background 0.15s;
}
.btn-advanced-mode:hover { background: #2a2600; }

.field {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.field-label {
  font-size: 11px;
  color: #7090b0;
  font-weight: 500;
  display: flex;
  align-items: center;
  gap: 4px;
}

.loading-inline {
  animation: spin 1s linear infinite;
  display: inline-block;
}

.field-input, .field-select {
  background: #161c2c;
  border: 1px solid #3a4a6a;
  color: #c8d8f0;
  border-radius: 4px;
  padding: 5px 8px;
  font-size: 12px;
  width: 100%;
  box-sizing: border-box;
}
.field-input:focus, .field-select:focus {
  outline: none;
  border-color: #4a90d9;
}

.field-input-mt { margin-top: 4px; }

/* ── Range chips ─────────────────────────────────────────────────── */
.range-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-top: 2px;
}

.btn-chip {
  padding: 2px 9px;
  background: #223044;
  border: 1px solid #3a5070;
  color: #89dceb;
  border-radius: 10px;
  font-size: 11px;
  cursor: pointer;
  font-family: 'Consolas', 'Courier New', monospace;
  transition: background 0.15s;
}
.btn-chip:hover { background: #2a4060; border-color: #4a90d9; }

/* ── Transform row ───────────────────────────────────────────────── */
.transform-row {
  display: flex;
  gap: 6px;
  align-items: center;
}
.transform-preset-select { flex: 1; }

/* ── Rules rows ──────────────────────────────────────────────────── */
.new-rule-row {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-bottom: 4px;
  font-size: 12px;
  color: #7090b0;
}

.rule-input {
  flex: 1;
  background: #161c2c;
  border: 1px solid #3a4a6a;
  color: #c8d8f0;
  border-radius: 4px;
  padding: 4px 7px;
  font-size: 11px;
  font-family: 'Consolas', 'Courier New', monospace;
  min-width: 0;
}
.rule-input:focus { outline: none; border-color: #4a90d9; }

.color-input { max-width: 90px; }

.btn-remove-rule {
  background: transparent;
  border: none;
  color: #5a7090;
  cursor: pointer;
  padding: 2px 5px;
  border-radius: 3px;
  font-size: 13px;
  flex-shrink: 0;
}
.btn-remove-rule:hover { color: #e57373; }

.btn-add-rule {
  font-size: 11px;
  padding: 3px 8px;
  background: transparent;
  border: 1px solid #3a4a6a;
  color: #7090b0;
  border-radius: 4px;
  cursor: pointer;
}
.btn-add-rule:hover { border-color: #4a90d9; color: #4a90d9; }

/* ── Form actions ────────────────────────────────────────────────── */
.form-actions {
  display: flex;
  gap: 6px;
  justify-content: flex-end;
  margin-top: 2px;
}

.btn-cancel {
  padding: 5px 12px;
  background: transparent;
  border: 1px solid #3a4a6a;
  color: #7090b0;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
}
.btn-cancel:hover { border-color: #5a7090; color: #a0b0c8; }

.btn-apply {
  padding: 5px 12px;
  background: #223350;
  border: 1px solid #4a90d9;
  color: #4a90d9;
  border-radius: 4px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
}
.btn-apply:hover { background: #4a90d9; color: #fff; }
</style>
