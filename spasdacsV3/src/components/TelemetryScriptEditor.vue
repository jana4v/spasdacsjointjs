<template>
  <div class="script-overlay" @mousedown.self="emit('cancel')">
    <div class="script-modal">
      <!-- Header -->
      <div class="script-header">
        <span class="script-header-title">
          {{ mode === 'transform' ? 'Advanced Transform Editor' : 'Advanced Binding Script' }}
        </span>
        <span v-if="mnemonic" class="script-header-mnem">{{ mnemonic }}</span>
        <button class="script-close-btn" @click="emit('cancel')" title="Close">✕</button>
      </div>

      <!-- Monaco editor container -->
      <div ref="editorEl" class="script-editor-area"></div>

      <!-- Footer -->
      <div class="script-footer">
        <span class="script-hint" v-if="mode === 'transform'">
          <code>value</code> = current mnemonic &nbsp;·&nbsp;
          Type <code>TM.</code> for other mnemonics &nbsp;·&nbsp;
          <code>return</code> the transformed value
        </span>
        <span class="script-hint" v-else>
          Type <code>TM.</code> to browse mnemonics &nbsp;·&nbsp;
          Return <code>{ "attrs/body/fill": color, … }</code>
        </span>
        <div class="script-footer-actions">
          <button class="btn-cancel" @click="emit('cancel')">Cancel</button>
          <button class="btn-save" @click="handleSave">
            {{ mode === 'transform' ? '✔ Save Transform' : '✔ Save Script' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import * as monaco from 'monaco-editor'
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker'
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker'
import {
  mnemonicCatalog,
  liveMnemonics,
  subsystems,
  loadMnemonicsForSubsystem,
  loadMnemonicRange,
} from '../services/mnemonicStore'

// ── Props & Emits ──────────────────────────────────────────────────────────
const props = withDefaults(
  defineProps<{
    modelValue: string
    mnemonic?: string
    rangeValues?: string[]
    mode?: 'script' | 'transform'
  }>(),
  { mode: 'script' }
)

const emit = defineEmits<{
  'update:modelValue': [value: string]
  save: []
  cancel: []
}>()

// ── Module-level context for completion provider ───────────────────────────
let _rangeValues: string[] = []
const _subMnemCache       = new Map<string, string[]>()
const _mnemonicRangeCache = new Map<string, string[]>()
const _mnemSubsystemMap   = new Map<string, string>()

// ── Completion metadata ────────────────────────────────────────────────────
/** JointJS+ attr paths and plain model props that this engine supports */
const PROP_META: Record<string, { type: string; desc: string; example: string }> = {
  'attrs/body/fill':    { type: 'CSS color string',  desc: 'Shape fill color',          example: '"#27ae60"' },
  'attrs/body/stroke':  { type: 'CSS color string',  desc: 'Shape stroke/border color', example: '"#e74c3c"' },
  'attrs/label/text':   { type: 'string',            desc: 'Label text content',        example: '"ON"'      },
  'attrs/label/fill':   { type: 'CSS color string',  desc: 'Label text color',          example: '"#ffffff"' },
  opacity:              { type: 'number (0–1)',       desc: 'Element opacity',           example: '0.5'       },
  flowActive:           { type: 'boolean',            desc: 'Enable flow animation',     example: 'true'      },
  flowDirection:        { type: '1 | -1',             desc: 'Flow direction (1=fwd)',    example: '1'         },
}

const SCADA_COLORS = [
  { hex: '#27ae60', label: 'Green (OK / Active)' },
  { hex: '#e74c3c', label: 'Red (Fault / Off)' },
  { hex: '#ff9800', label: 'Orange (Warning)' },
  { hex: '#3498db', label: 'Blue (Nominal)' },
  { hex: '#f39c12', label: 'Amber (Caution)' },
  { hex: '#9b59b6', label: 'Purple' },
  { hex: '#ecf0f1', label: 'Light Grey (Idle)' },
  { hex: '#2c3e50', label: 'Dark (Off/disabled)' },
  { hex: '#00e5ff', label: 'Cyan (Normal stroke)' },
  { hex: '#ff1744', label: 'Bright Red (Alarm)' },
]

const COLOR_PROP_SUFFIXES = ['fill', 'stroke', 'color', 'background']

// ── Window-level singletons (survive Vite HMR re-evaluation) ──────────────
const _win = window as unknown as Record<string, unknown>
const _WORKERS_KEY  = '__scadaV3MonacoWorkersReady__'
const _PROVIDER_KEY = '__scadaV3BindingCompletionProvider__'

function ensureWorkers() {
  if (_win[_WORKERS_KEY]) return
  _win[_WORKERS_KEY] = true
  const g = window as unknown as { MonacoEnvironment?: { getWorker: (_: string, label: string) => Worker } }
  if (!g.MonacoEnvironment) {
    g.MonacoEnvironment = {
      getWorker(_: string, label: string) {
        if (label === 'typescript' || label === 'javascript') return new tsWorker()
        return new editorWorker()
      },
    }
  }
}

function ensureCompletionProvider() {
  if (_win[_PROVIDER_KEY]) return

  _win[_PROVIDER_KEY] = monaco.languages.registerCompletionItemProvider('javascript', {
    triggerCharacters: ['{', ':', ' ', '.', '\n', ',', '=', '>', '<', '"', "'"],
    async provideCompletionItems(model, position) {
      const uri = model.uri.toString()
      if (!uri.includes('scadav3-binding') && !uri.includes('scadav3-transform')) return { suggestions: [] }

      const line       = model.getLineContent(position.lineNumber)
      const textBefore = line.slice(0, position.column - 1)
      const word       = model.getWordUntilPosition(position)
      const range: monaco.IRange = {
        startLineNumber: position.lineNumber,
        endLineNumber:   position.lineNumber,
        startColumn:     word.startColumn,
        endColumn:       word.endColumn,
      }

      const suggestions: monaco.languages.CompletionItem[] = []

      // ── Pattern 1: value === … → range value suggestions ──────────────
      if (/value\s*(===?|!==?|>=|<=|>|<)\s*["']?\w*$/.test(textBefore)) {
        for (const rv of _rangeValues) {
          suggestions.push({
            label: `"${rv}"`,
            kind: monaco.languages.CompletionItemKind.EnumMember,
            detail: 'Possible mnemonic state',
            insertText: `"${rv}"`,
            range,
          })
        }
        if (suggestions.length) return { suggestions }
      }

      // ── Pattern 2: color prop → SCADA palette ─────────────────────────
      const colorPropMatch = textBefore.match(/["']?(attrs\/body\/fill|attrs\/body\/stroke|attrs\/label\/fill|fill|stroke|color)\s*["']?\s*:\s*["']?$/)
      if (colorPropMatch) {
        for (const c of SCADA_COLORS) {
          suggestions.push({
            label: `"${c.hex}"`,
            kind: monaco.languages.CompletionItemKind.Color,
            detail: c.label,
            documentation: c.hex,
            insertText: `"${c.hex}"`,
            range,
          })
        }
        return { suggestions }
      }

      // ── Pattern 3: TM.SUB.MNEM == … → range values from API ──────────
      const dotValueMatch    = textBefore.match(/\bTM\.(\w+)\.([\w+\-.]+)\s*(===?|!==?|>=|<=|>|<)\s*$/)
      const bracketValueMatch = textBefore.match(/\bTM\s*\[\s*["']([^"']+)["']\s*\]\s*(===?|!==?|>=|<=|>|<)\s*$/)
      if (dotValueMatch || bracketValueMatch) {
        let sub: string | undefined
        let mnem: string
        if (dotValueMatch) {
          sub  = dotValueMatch[1]
          mnem = dotValueMatch[2]
        } else {
          mnem = bracketValueMatch![1]
          sub  = _mnemSubsystemMap.get(mnem)
               ?? mnemonicCatalog.value.find(m => m.mnemonic === mnem)?.subsystem
        }
        const cacheKey = `${sub ?? ''}:${mnem}`
        let rangeVals = _mnemonicRangeCache.get(cacheKey)
        if (!rangeVals) {
          rangeVals = sub ? await loadMnemonicRange(sub, mnem) : []
          _mnemonicRangeCache.set(cacheKey, rangeVals)
        }
        for (const rv of rangeVals) {
          suggestions.push({
            label: `"${rv}"`,
            kind: monaco.languages.CompletionItemKind.EnumMember,
            detail: `${mnem} state`,
            insertText: `"${rv}"`,
            range,
          })
        }
        for (const rv of _rangeValues) {
          if (!rangeVals.includes(rv)) {
            suggestions.push({
              label: `"${rv}"`,
              kind: monaco.languages.CompletionItemKind.EnumMember,
              detail: 'Mnemonic state',
              insertText: `"${rv}"`,
              range,
            })
          }
        }
        if (suggestions.length) return { suggestions }
      }

      // ── Pattern 4: TM.SUB. → mnemonics list ───────────────────────────
      const mnemonicMatch = textBefore.match(/\bTM\.(\w+)\.([\w+\-.]*)$/)
      if (mnemonicMatch) {
        const sub = mnemonicMatch[1]
        let mnems = _subMnemCache.get(sub)
        if (!mnems) {
          const fromApi = await loadMnemonicsForSubsystem(sub)
          if (fromApi.length > 0) {
            mnems = fromApi
            _subMnemCache.set(sub, mnems)
          } else {
            const subUpper = sub.toUpperCase()
            mnems = mnemonicCatalog.value.length
              ? mnemonicCatalog.value.filter(m => m.subsystem?.toUpperCase() === subUpper).map(m => m.mnemonic)
              : liveMnemonics.value
          }
        }
        const fullMatchLen = mnemonicMatch[0].length
        const replaceRange: monaco.IRange = {
          startLineNumber: position.lineNumber,
          endLineNumber:   position.lineNumber,
          startColumn:     Math.max(1, position.column - fullMatchLen),
          endColumn:       position.column,
        }
        for (const name of (mnems ?? [])) {
          _mnemSubsystemMap.set(name, sub)
          suggestions.push({
            label: name,
            kind: monaco.languages.CompletionItemKind.Variable,
            detail: `${sub} · TM mnemonic`,
            filterText: `TM.${sub}.${name}`,
            insertText: `TM["${name}"]`,
            range: replaceRange,
          })
        }
        return { suggestions }
      }

      // ── Pattern 4b: TM. → subsystem list ─────────────────────────────
      if (/\bTM\.\w*$/.test(textBefore)) {
        for (const sub of subsystems.value) {
          suggestions.push({
            label: sub,
            kind: monaco.languages.CompletionItemKind.Module,
            detail: `Subsystem ${sub}`,
            insertText: sub,
            range,
          })
        }
        return { suggestions }
      }

      // ── Pattern 4c: TM["..."] bracket notation ────────────────────────
      if (/\bTM\s*\[\s*["'][\w.-]*$/.test(textBefore)) {
        const catalog = mnemonicCatalog.value.length
          ? mnemonicCatalog.value
          : liveMnemonics.value.map(m => ({ mnemonic: m, subsystem: undefined as string | undefined, type: undefined as string | undefined }))
        const seen = new Set<string>()
        for (const m of catalog) {
          if (seen.has(m.mnemonic)) continue
          seen.add(m.mnemonic)
          suggestions.push({
            label: m.mnemonic,
            kind: monaco.languages.CompletionItemKind.Variable,
            detail: [m.subsystem, m.type].filter(Boolean).join(' · ') || 'TM mnemonic',
            insertText: m.mnemonic,
            range,
          })
        }
        if (suggestions.length) return { suggestions }
      }

      // ── Pattern 5: return object key completions ─────────────────────
      const contextBlock = model.getValueInRange({
        startLineNumber: Math.max(1, position.lineNumber - 15),
        startColumn: 1,
        endLineNumber: position.lineNumber,
        endColumn: position.column,
      })
      const inReturnObj = /return\s*\{[^}]*$/.test(contextBlock)
      if (inReturnObj || /[{,]\s*["']?[\w/]*$/.test(textBefore)) {
        for (const [key, meta] of Object.entries(PROP_META)) {
          const isColor = COLOR_PROP_SUFFIXES.some(s => key.toLowerCase().endsWith(s))
          suggestions.push({
            label: key,
            kind: isColor ? monaco.languages.CompletionItemKind.Color : monaco.languages.CompletionItemKind.Field,
            detail: `${meta.type} — ${meta.desc}`,
            documentation: {
              value: `**${key}**\n\nType: \`${meta.type}\`\n\n${meta.desc}\n\nExample: \`${meta.example}\``,
              isTrusted: true,
            },
            insertText: `"${key}": `,
            range,
          })
        }
        // Add common snippets
        suggestions.push(
          {
            label: 'on-off-color',
            kind: monaco.languages.CompletionItemKind.Snippet,
            detail: 'ON/OFF fill color from mnemonic',
            insertText: '"attrs/body/fill": TM["${1:MNEM}"] === "ON" ? "#27ae60" : "#e74c3c"',
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range,
          },
          {
            label: 'label-from-tm',
            kind: monaco.languages.CompletionItemKind.Snippet,
            detail: 'Set label text from mnemonic value',
            insertText: '"attrs/label/text": String(TM["${1:MNEM}"] ?? "—")',
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range,
          },
          {
            label: 'three-state-color',
            kind: monaco.languages.CompletionItemKind.Snippet,
            detail: 'Three-state fill color',
            insertText: [
              '"attrs/body/fill": (() => {',
              '  const v = TM["${1:MNEM}"];',
              '  if (v === "${2:ON}")  return "#27ae60";',
              '  if (v === "${3:WARN}") return "#ff9800";',
              '  return "#e74c3c";',
              '})()',
            ].join('\n'),
            insertTextRules: monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet,
            range,
          }
        )
      }

      return { suggestions }
    },
  })
}

// ── Component state ───────────────────────────────────────────────────────
const editorEl = ref<HTMLElement | null>(null)
let editorInstance: monaco.editor.IStandaloneCodeEditor | null = null

function buildDefaultScript(): string {
  if (props.mode === 'transform') return 'return value;'
  return [
    '// TM = full telemetry snapshot',
    '// Type  TM.  to browse subsystems → mnemonics',
    '// Return an object with JointJS+ properties to update.',
    '',
    'return {',
    '  "attrs/body/fill": TM["MNEM"] === "ON" ? "#27ae60" : "#e74c3c",',
    '  "attrs/label/text": String(TM["MNEM"] ?? "—"),',
    '};',
  ].join('\n')
}

onMounted(() => {
  if (!editorEl.value) return

  _rangeValues = props.rangeValues ?? []

  ensureWorkers()
  ensureCompletionProvider()

  const uriPath = props.mode === 'transform' ? 'scadav3-transform/script.js' : 'scadav3-binding/script.js'
  const uri = monaco.Uri.parse(`inmemory://${uriPath}`)
  let model = monaco.editor.getModel(uri)
  const content = props.modelValue?.trim() || buildDefaultScript()
  if (model) {
    model.setValue(content)
  } else {
    model = monaco.editor.createModel(content, 'javascript', uri)
  }

  editorInstance = monaco.editor.create(editorEl.value, {
    model,
    theme: 'vs-dark',
    automaticLayout: true,
    minimap: { enabled: false },
    fontSize: 13,
    lineNumbers: 'on',
    scrollBeyondLastLine: false,
    wordWrap: 'on',
    folding: false,
    renderLineHighlight: 'line',
    suggest: { showWords: false },
    quickSuggestions: { other: true, comments: false, strings: true },
    parameterHints: { enabled: false },
  })

  editorInstance.onDidChangeModelContent(() => {
    emit('update:modelValue', editorInstance!.getValue())
  })

  editorInstance.focus()
})

onUnmounted(() => {
  _rangeValues = []
  _subMnemCache.clear()
  _mnemonicRangeCache.clear()
  _mnemSubsystemMap.clear()
  if (editorInstance) {
    editorInstance.dispose()
    editorInstance = null
  }
  monaco.editor.getModel(monaco.Uri.parse('inmemory://scadav3-binding/script.js'))?.dispose()
  monaco.editor.getModel(monaco.Uri.parse('inmemory://scadav3-transform/script.js'))?.dispose()
})

function handleSave() {
  emit('save')
}
</script>

<style scoped>
.script-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.65);
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
}

.script-modal {
  background: #1e1e2e;
  border: 1px solid #313244;
  border-radius: 8px;
  width: min(780px, 94vw);
  max-height: 90vh;
  display: flex;
  flex-direction: column;
  box-shadow: 0 24px 64px rgba(0, 0, 0, 0.6);
  overflow: hidden;
}

.script-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  background: #181825;
  border-bottom: 1px solid #313244;
  flex-shrink: 0;
}

.script-header-title {
  font-size: 13px;
  font-weight: 600;
  color: #cdd6f4;
}

.script-header-mnem {
  font-size: 12px;
  font-family: 'Consolas', 'Courier New', monospace;
  color: #89dceb;
  background: #1e1e2e;
  border: 1px solid #313244;
  padding: 1px 8px;
  border-radius: 4px;
}

.script-close-btn {
  margin-left: auto;
  background: none;
  border: none;
  color: #6c7086;
  cursor: pointer;
  font-size: 16px;
  line-height: 1;
  padding: 2px 6px;
  border-radius: 4px;
  transition: color 0.15s, background 0.15s;
}
.script-close-btn:hover { color: #cdd6f4; background: #313244; }

.script-editor-area {
  flex: 1;
  min-height: 380px;
  max-height: 60vh;
}

.script-footer {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 14px;
  background: #181825;
  border-top: 1px solid #313244;
  flex-shrink: 0;
}

.script-hint {
  font-size: 11px;
  color: #6c7086;
  flex: 1;
}
.script-hint code {
  font-family: 'Consolas', 'Courier New', monospace;
  color: #89dceb;
  background: #1e1e2e;
  padding: 0 4px;
  border-radius: 3px;
}

.script-footer-actions { display: flex; gap: 8px; }

.btn-cancel {
  padding: 5px 14px;
  background: transparent;
  border: 1px solid #45475a;
  color: #bac2de;
  border-radius: 5px;
  cursor: pointer;
  font-size: 12px;
  transition: background 0.15s, border-color 0.15s;
}
.btn-cancel:hover { background: #313244; border-color: #6c7086; }

.btn-save {
  padding: 5px 14px;
  background: #313244;
  border: 1px solid #89b4fa;
  color: #89b4fa;
  border-radius: 5px;
  cursor: pointer;
  font-size: 12px;
  font-weight: 600;
  transition: background 0.15s, color 0.15s;
}
.btn-save:hover { background: #89b4fa; color: #1e1e2e; }
</style>
