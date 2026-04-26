<template>
  <div class="viewer-root">
    <header class="viewer-header">
      <button class="btn-back" @click="router.push('/')">← Back</button>
      <span class="diagram-name">{{ diagramName }}</span>
      <button class="btn-edit" @click="router.push(`/editor/${route.params.id}`)">Edit</button>
    </header>
    <div class="canvas-panel" ref="paperContainer" />
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import * as joint from '@joint/plus'
import { cellNamespace } from '../shapes/scadaShapes'
import { loadDiagram } from '../services/diagramStorage'
import { TelemetryEngine } from '../telemetry/TelemetryEngine'

const route  = useRoute()
const router = useRouter()

const paperContainer = ref<HTMLElement>()
const diagramName    = ref('Viewer')

let paper: joint.dia.Paper | null = null
let scroller: joint.ui.PaperScroller | null = null
let telemetryEngine: TelemetryEngine | null = null

onMounted(async () => {
  if (!paperContainer.value) return

  const graph = new joint.dia.Graph({}, { cellNamespace })

  paper = new joint.dia.Paper({
    model: graph,
    cellViewNamespace: cellNamespace,
    gridSize: 10,
    drawGrid: false,
    interactive: false,
    background: { color: '#12151a' },
    async: true,
  })

  scroller = new joint.ui.PaperScroller({
    paper,
    borderless: true,
    cursor: 'default',
  })

  paperContainer.value.appendChild(scroller.el)
  scroller.render()

  // Create TelemetryEngine bound to this graph
  telemetryEngine = new TelemetryEngine(graph)

  const id = route.params.id as string
  try {
    const data = await loadDiagram(id)
    diagramName.value = data.name ?? 'Diagram'
    if (data.graphJson) {
      graph.fromJSON(data.graphJson as joint.dia.Graph.JSON)
      setTimeout(() => scroller?.zoomToFit({ padding: 40 }), 100)
    }
    // Connect to MQTT broker if the diagram has broker config saved
    if (data.mqttConfig?.brokerUrl) {
      telemetryEngine.connect(data.mqttConfig)
    }
  } catch {
    console.warn('Could not load diagram for viewer')
  }
})

onBeforeUnmount(() => {
  telemetryEngine?.disconnect()
  telemetryEngine = null
  paper?.remove()
  scroller?.remove()
})
</script>

<style scoped>
.viewer-root { display: flex; flex-direction: column; width: 100vw; height: 100vh; background: #12151a; }
.viewer-header {
  display: flex; align-items: center; gap: 12px; padding: 8px 16px; height: 44px;
  background: #1a1e28; border-bottom: 1px solid #2a3040; flex-shrink: 0;
}
.diagram-name { flex: 1; color: #e0e6f0; font-size: 14px; font-weight: 600; }
.btn-back, .btn-edit {
  background: #232838; border: 1px solid #3a4460; color: #b0b8d0;
  padding: 4px 12px; border-radius: 4px; cursor: pointer; font-size: 13px;
}
.btn-back:hover, .btn-edit:hover { background: #2d3550; color: #e0e6f0; }
.canvas-panel { flex: 1; overflow: hidden; }
</style>
