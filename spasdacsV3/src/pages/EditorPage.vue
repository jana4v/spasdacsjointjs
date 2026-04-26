<template>
  <div ref="appRoot" class="editor-root joint-app">
    <!-- App header: Back + optional diagram name (keep app chrome) -->
    <div class="app-header">
      <button class="btn-back" @click="goHome" type="button">← Back</button>
      <span class="diagram-title">{{ diagramName }}</span>
    </div>

    <!-- KitchenSink toolbar (File, Undo/Redo, Layout, Canvas settings, Share) -->
    <div ref="toolbarContainer" class="toolbar-container"></div>

    <div class="app-body">
      <div ref="stencilContainer" class="stencil-container"></div>
      <div ref="paperContainer" class="paper-container"></div>
      <div ref="inspectorContainer" class="inspector-container">
        <div ref="inspectorHeader" class="inspector-header hidden">
          <button ref="openGroupsBtn" class="open-groups-btn" type="button"></button>
          <button ref="closeGroupsBtn" class="close-groups-btn" type="button"></button>
          <span class="inspector-header-text">Properties</span>
        </div>
        <div ref="inspectorContent" class="inspector-content"></div>
        <TelemetryPanel
          v-if="graphRef"
          :cell="selectedCell"
          :graph="graphRef"
        />
      </div>
      <div ref="navigatorContainer" class="navigator-container"></div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, shallowRef, markRaw, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import type { dia } from '@joint/plus'
import KitchenSinkService from '../kitchensink/services/kitchensink-service'
import { StencilService } from '../kitchensink/services/stencil-service'
import { ToolbarService } from '../kitchensink/services/toolbar-service'
import { InspectorService } from '../kitchensink/services/inspector-service'
import { HaloService } from '../kitchensink/services/halo-service'
import { KeyboardService } from '../kitchensink/services/keyboard-service'
import { NavigatorService } from '../kitchensink/services/navigator-service'
import { sampleGraphs } from '../kitchensink/config/sample-graphs'
import { loadDiagram } from '../services/diagramStorage'
import { TelemetryEngine } from '../telemetry/TelemetryEngine'
import TelemetryPanel from '../components/TelemetryPanel.vue'

const route = useRoute()
const router = useRouter()

const diagramName = ref('Untitled Diagram')

// Refs for KitchenSink containers
const appRoot = ref<HTMLElement | null>(null)
const toolbarContainer = ref<HTMLElement | null>(null)
const stencilContainer = ref<HTMLElement | null>(null)
const paperContainer = ref<HTMLElement | null>(null)
const inspectorContainer = ref<HTMLElement | null>(null)
const inspectorHeader = ref<HTMLDivElement | null>(null)
const inspectorContent = ref<HTMLElement | null>(null)
const openGroupsBtn = ref<HTMLButtonElement | null>(null)
const closeGroupsBtn = ref<HTMLButtonElement | null>(null)
const navigatorContainer = ref<HTMLElement | null>(null)

let rappid: KitchenSinkService | null = null
let telemetryEngine: TelemetryEngine | null = null
const diagramId = route.params.id as string | undefined

const selectedCell = shallowRef<dia.Element | dia.Link | null>(null)
const graphRef     = shallowRef<dia.Graph | null>(null)

onMounted(() => {
  const root = appRoot.value
  const paperEl = paperContainer.value
  const stencilEl = stencilContainer.value
  const toolbarEl = toolbarContainer.value
  const navEl = navigatorContainer.value
  const inspContainer = inspectorContainer.value
  const inspHeader = inspectorHeader.value
  const inspContent = inspectorContent.value
  const openBtn = openGroupsBtn.value
  const closeBtn = closeGroupsBtn.value

  if (
    !root ||
    !paperEl ||
    !stencilEl ||
    !toolbarEl ||
    !navEl ||
    !inspContainer ||
    !inspHeader ||
    !inspContent ||
    !openBtn ||
    !closeBtn
  ) {
    console.warn('EditorPage: missing container refs')
    return
  }

  const stencilService = new StencilService(stencilEl)
  const toolbarService = new ToolbarService(toolbarEl)
  const inspectorService = new InspectorService({
    openGroupsButton: openBtn,
    closeGroupsButton: closeBtn,
    container: inspContainer,
    header: inspHeader,
    content: inspContent,
  })
  const haloService = new HaloService()
  const keyboardService = new KeyboardService()
  const navigatorService = new NavigatorService(navEl)

  rappid = new KitchenSinkService(root, paperEl, {
    stencilService,
    toolbarService,
    inspectorService,
    haloService,
    keyboardService,
    navigatorService,
  })

  rappid.startRappid()

  graphRef.value = markRaw(rappid.graph)

  // Track selected cell for TelemetryPanel
  rappid.paper.on('element:pointerdown', (cellView: dia.CellView) => {
    selectedCell.value = markRaw(cellView.model as dia.Element)
  })
  rappid.paper.on('link:pointerdown', (cellView: dia.CellView) => {
    selectedCell.value = markRaw(cellView.model as dia.Link)
  })
  rappid.paper.on('blank:pointerdown', () => {
    selectedCell.value = null
  })

  // Create TelemetryEngine
  telemetryEngine = new TelemetryEngine(rappid.graph)

  // Load sample graph by default, or load from backend if diagramId is set
  if (diagramId && diagramId !== 'new') {
    loadDiagram(diagramId)
      .then((data) => {
        diagramName.value = data.name || 'Untitled'
        if (data.graphJson && rappid) {
          rappid.graph.fromJSON(data.graphJson as object, { ignoreUndoRedo: true })
          rappid.paperScroller.zoomToFit({ useModelGeometry: true, padding: 40 })
        }
      })
      .catch(() => {
        // Fallback to sample graph if load fails
        rappid?.graph.fromJSON(JSON.parse(sampleGraphs.emergencyProcedure), { ignoreUndoRedo: true })
      })
  } else {
    rappid.graph.fromJSON(JSON.parse(sampleGraphs.emergencyProcedure), { ignoreUndoRedo: true })
  }
})

onBeforeUnmount(() => {
  telemetryEngine?.disconnect()
  telemetryEngine = null
  selectedCell.value = null
  graphRef.value = null
  rappid = null
})

function goHome() {
  router.push('/')
}
</script>

<style scoped>
.editor-root {
  display: flex;
  flex-direction: column;
  width: 100vw;
  height: 100vh;
  overflow: hidden;
}

.app-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 16px;
  background: #1a1e28;
  border-bottom: 1px solid #2a3040;
  flex-shrink: 0;
}

.btn-back {
  background: transparent;
  border: none;
  color: #7090b0;
  padding: 4px 8px;
  cursor: pointer;
  font-size: 14px;
}
.btn-back:hover {
  color: #e0e6f0;
}

.diagram-title {
  color: #a0b0c8;
  font-size: 14px;
}

.app-body {
  display: flex;
  flex: 1;
  overflow: hidden;
  position: relative;
}

.toolbar-container {
  flex-shrink: 0;
}

.stencil-container {
  flex-shrink: 0;
}

.paper-container {
  flex: 1;
  overflow: hidden;
}

.inspector-container {
  flex-shrink: 0;
  overflow-y: auto;
}

.navigator-container {
  position: absolute;
  bottom: 16px;
  left: 16px;
  z-index: 10;
}

.inspector-header.hidden {
  display: none;
}
</style>

<style lang="scss">
@import '@joint/plus/joint-plus.css';
@import '../kitchensink/css/styles.scss';
</style>
