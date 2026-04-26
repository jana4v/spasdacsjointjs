/**
 * diagramService — JointJS+ diagram engine following KitchenSink VueTs patterns.
 *
 * Key fixes over previous version:
 * - cell:pointerup (not element:pointerdown) so port-drag can fire before selection resets
 * - link:mouseenter/mouseleave hover tools
 * - stencil element:drop → select dropped cell
 * - Halo with all 6 handles including unlink (W)
 * - Shift+blank → rubber-band, Ctrl/Meta+click → multi-select
 * - Escape to deselect
 */

import * as joint from '@joint/plus'
import { cellNamespace, ScadaLink, STENCIL_GROUPS } from '../shapes/scadaShapes'
import type { Ref } from 'vue'

const { dia, ui } = joint

// ── Types ─────────────────────────────────────────────────────────────────────

export interface DiagramService {
  graph: dia.Graph
  paper: dia.Paper
  paperScroller: ui.PaperScroller
  commandManager: dia.CommandManager
  snaplines: ui.Snaplines
  clipboard: ui.Clipboard
  selection: ui.Selection
  stencil: ui.Stencil
  destroy: () => void
}

export type SelectionInfo =
  | { type: 'element'; cell: dia.Element }
  | { type: 'link';    cell: dia.Link }
  | null

// ── Factory ───────────────────────────────────────────────────────────────────

export function createDiagramService(
  paperContainer: HTMLElement,
  stencilContainer: HTMLElement,
  onSelectionChange: Ref<SelectionInfo>,
): DiagramService {

  // 1. Graph + CommandManager ─────────────────────────────────────────────────
  const graph = new dia.Graph({}, { cellNamespace })

  const commandManager = new dia.CommandManager({ graph })

  // 2. Paper ──────────────────────────────────────────────────────────────────
  const paper = new dia.Paper({
    model: graph,
    cellViewNamespace: cellNamespace,
    gridSize: 10,
    drawGrid: { name: 'dot', args: { color: '#334', thickness: 1.5, scaleFactor: 10 } },
    defaultLink: () => new ScadaLink(),
    defaultConnectionPoint: { name: 'boundary', args: { sticky: true } },
    defaultRouter: { name: 'orthogonal' },
    defaultConnector: { name: 'rounded' },
    // linkMove:false lets elements be dragged without moving connected links unintentionally
    // Port magnets still initiate new links from pointerdown on the magnet
    interactive: { linkMove: false },
    async: true,
    sorting: dia.Paper.sorting.APPROX,
    background: { color: '#12151a' },
    highlighting: {
      default: {
        name: 'stroke',
        options: { padding: 3, attrs: { stroke: '#29abe2', strokeWidth: 2 } },
      },
      magnetAvailability: {
        name: 'stroke',
        options: { padding: 6, attrs: { stroke: '#57d3f2', strokeWidth: 2, strokeDasharray: '4,2' } },
      },
    },
  })

  // 3. PaperScroller ──────────────────────────────────────────────────────────
  const paperScroller = new ui.PaperScroller({
    paper,
    autoResizePaper: true,
    scrollWhileDragging: true,
    borderless: true,
    cursor: 'grab',
  })
  paperContainer.appendChild(paperScroller.el)
  paperScroller.render()
  paperScroller.center()

  // 4. Snaplines ──────────────────────────────────────────────────────────────
  const snaplines = new ui.Snaplines({ paper, distance: 10 })
  snaplines.startListening()

  // 5. Clipboard ──────────────────────────────────────────────────────────────
  const clipboard = new ui.Clipboard()

  // 6. Keyboard ───────────────────────────────────────────────────────────────
  const keyboard = new ui.Keyboard()

  // 7. Selection ──────────────────────────────────────────────────────────────
  const selection = new ui.Selection({
    paper: paperScroller,
    useModelGeometry: true,
    boxContent: false,
    // Also translate links whose both endpoints are selected
    translateConnectedLinks: ui.Selection.ConnectedLinksTranslation.SUBGRAPH,
  })

  // 8. Stencil ────────────────────────────────────────────────────────────────
  const stencil = new ui.Stencil({
    paper: paperScroller,
    snaplines,
    width: 220,
    groups: Object.fromEntries(
      Object.entries(STENCIL_GROUPS).map(([key, g]) => [key, { label: g.label, index: g.index }])
    ),
    dropAnimation: true,
    groupsToggleButtons: true,
    layout: { columns: 2, rowGap: 14, columnGap: 10, rowHeight: 'auto', marginX: 10, marginY: 10 },
    paperOptions: () => ({
      model: new dia.Graph({}, { cellNamespace }),
      cellViewNamespace: cellNamespace,
      background: { color: '#1a1e28' },
    }),
    dragStartClone: (cell: dia.Cell) => cell.clone(),
  })

  stencilContainer.appendChild(stencil.el)
  stencil.render()

  for (const [key, group] of Object.entries(STENCIL_GROUPS)) {
    stencil.load(group.cells, key)
  }

  // ── Paper events ──────────────────────────────────────────────────────────

  /**
   * Blank click: shift → rubber-band select, else → pan + deselect.
   */
  paper.on('blank:pointerdown', (evt: dia.Event) => {
    if (keyboard.isActive('shift', evt as MouseEvent)) {
      selection.startSelecting(evt)
    } else {
      selection.collection.reset([])
      onSelectionChange.value = null
      clearTools()
      paperScroller.startPanning(evt)
    }
  })

  paper.on('blank:contextmenu', (evt: dia.Event) => {
    (evt as Event).preventDefault?.()
    selection.collection.reset([])
    onSelectionChange.value = null
    clearTools()
  })

  /**
   * Cell click → select.
   * Using pointerup (not pointerdown) so that port-drag can fire its pointerdown
   * first and initiate link drawing before we reset the selection.
   */
  paper.on('cell:pointerup', (cellView: dia.CellView, evt: dia.Event) => {
    const cell = cellView.model
    if (keyboard.isActive('ctrl meta', evt as MouseEvent)) {
      // Ctrl/Cmd+click: toggle in selection
      if (selection.collection.includes(cell)) {
        selection.collection.remove(cell)
      } else {
        selection.collection.add(cell)
      }
    } else if (!selection.collection.includes(cell)) {
      selection.collection.reset([cell])
    }
  })

  // Show ports on hover so user can see where to connect
  paper.on('element:mouseenter', (ev: dia.ElementView) => {
    setPorts(ev.model as dia.Element, 1)
  })
  paper.on('element:mouseleave', (ev: dia.ElementView) => {
    if (!selection.collection.has(ev.model)) {
      setPorts(ev.model as dia.Element, 0)
    }
  })

  /**
   * Link hover: show lightweight tools (vertex handles + arrowheads).
   * Only adds tools if not already showing full select-tools.
   */
  paper.on('link:mouseenter', (linkView: dia.LinkView) => {
    if (linkView.hasTools('link-hover')) return
    if (linkView.hasTools('link-select')) return
    linkView.addTools(new dia.ToolsView({
      name: 'link-hover',
      tools: [
        new joint.linkTools.Vertices({ vertexAdding: false }),
        new joint.linkTools.SourceArrowhead(),
        new joint.linkTools.TargetArrowhead(),
      ],
    }))
  })

  paper.on('link:mouseleave', (linkView: dia.LinkView) => {
    // Only remove if it's hover tools (not the full select tools)
    if (linkView.hasTools('link-hover')) {
      linkView.removeTools()
    }
  })

  /**
   * Right-click context menu on cells.
   */
  paper.on('element:contextmenu link:contextmenu', (cellView: dia.CellView, evt: dia.Event) => {
    (evt as Event).preventDefault?.()
    const cell = cellView.model
    // Use ContextToolbar if available, otherwise fall back to native confirm
    if ((ui as any).ContextToolbar) {
      const ctb = new (ui as any).ContextToolbar({
        target: (evt as MouseEvent).target,
        anchor: { x: (evt as MouseEvent).clientX, y: (evt as MouseEvent).clientY },
        items: [
          { action: 'delete',   content: 'Delete'   },
          { action: 'tofront',  content: 'To Front' },
          { action: 'toback',   content: 'To Back'  },
        ],
      })
      ctb.on('action:delete',  () => { cell.remove();  ctb.remove() })
      ctb.on('action:tofront', () => { cell.toFront(); ctb.remove() })
      ctb.on('action:toback',  () => { cell.toBack();  ctb.remove() })
      ctb.render()
    }
  })

  // ── Selection collection change → update tools + inspector ─────────────────

  selection.collection.on('reset add remove', () => {
    const cells = selection.collection.toArray() as dia.Cell[]
    clearTools()

    if (cells.length === 0) {
      onSelectionChange.value = null

    } else if (cells.length === 1) {
      const cell = cells[0]
      if (cell.isElement()) {
        const ev = paper.findViewByModel(cell) as dia.ElementView
        if (ev) {
          attachElementTools(ev)
          setPorts(cell as dia.Element, 1)
        }
        onSelectionChange.value = { type: 'element', cell: cell as dia.Element }
      } else {
        const lv = paper.findViewByModel(cell) as dia.LinkView
        if (lv) attachLinkTools(lv)
        onSelectionChange.value = { type: 'link', cell: cell as dia.Link }
      }

    } else {
      // Multi-select: show selection boxes, clear inspector
      onSelectionChange.value = null
      cells.forEach(c => {
        if (c.isElement()) selection.createSelectionBox(c as dia.Element)
      })
    }
  })

  // ── Stencil: select newly dropped element ──────────────────────────────────

  stencil.on('element:drop', (ev: dia.ElementView) => {
    selection.collection.reset([ev.model])
  })

  // ── Keyboard shortcuts ────────────────────────────────────────────────────

  keyboard.on({
    'ctrl+c': () => {
      clipboard.copyElements(selection.collection as dia.CellsCollection, graph)
    },
    'ctrl+v': () => {
      const pasted = clipboard.pasteCells(graph)
      selection.collection.reset(pasted.filter((c: dia.Cell) => c.isElement()))
    },
    'ctrl+x': () => {
      clipboard.cutElements(selection.collection as dia.CellsCollection, graph)
    },
    'delete backspace': (evt: KeyboardEvent) => {
      evt.preventDefault()
      graph.removeCells(selection.collection.toArray() as dia.Cell[])
    },
    'ctrl+z': () => { commandManager.undo();  selection.cancelSelection() },
    'ctrl+y ctrl+shift+z': () => { commandManager.redo(); selection.cancelSelection() },
    'ctrl+a': () => selection.collection.reset(graph.getElements()),
    'escape': () => {
      clearTools()
      selection.collection.reset([])
      onSelectionChange.value = null
    },
    'ctrl+plus': (e: KeyboardEvent) => { e.preventDefault(); paperScroller.zoom(0.2,  { max: 5 }) },
    'ctrl+minus': (e: KeyboardEvent) => { e.preventDefault(); paperScroller.zoom(-0.2, { min: 0.2 }) },
  })

  // ── Internal helpers ──────────────────────────────────────────────────────

  function clearTools() {
    ui.Halo.clear(paper)
    ui.FreeTransform.clear(paper)
    paper.removeTools()
  }

  // ── Destroy ───────────────────────────────────────────────────────────────

  function destroy() {
    keyboard.stopListening()
    snaplines.stopListening()
    paper.remove()
    paperScroller.remove()
    stencil.remove()
  }

  return { graph, paper, paperScroller, commandManager, snaplines, clipboard, selection, stencil, destroy }
}

// ── Shared helpers ─────────────────────────────────────────────────────────────

function setPorts(element: dia.Element, opacity: number) {
  element.getPorts().forEach(port => {
    element.portProp(port.id!, 'attrs/portBody/opacity', opacity)
  })
}

function attachElementTools(elementView: dia.ElementView) {
  const { ui } = joint

  new ui.FreeTransform({
    cellView: elementView,
    allowRotation: true,
    preserveAspectRatio: false,
    allowOrthogonalResize: true,
    useBordersToResize: true,
  }).render()

  new ui.Halo({
    cellView: elementView,
    boxContent: false,
    handles: [
      { ...ui.Halo.getDefaultHandle('remove') as object, position: ui.Halo.HandlePosition.NW },
      { ...ui.Halo.getDefaultHandle('unlink') as object, position: ui.Halo.HandlePosition.W  },
      { ...ui.Halo.getDefaultHandle('rotate') as object, position: ui.Halo.HandlePosition.SW },
      { ...ui.Halo.getDefaultHandle('fork')   as object, position: ui.Halo.HandlePosition.NE },
      { ...ui.Halo.getDefaultHandle('link')   as object, position: ui.Halo.HandlePosition.E  },
      { ...ui.Halo.getDefaultHandle('clone')  as object, position: ui.Halo.HandlePosition.SE },
    ],
    useModelGeometry: true,
  }).render()
}

function attachLinkTools(linkView: dia.LinkView) {
  linkView.addTools(new joint.dia.ToolsView({
    name: 'link-select',
    tools: [
      new joint.linkTools.Vertices(),
      new joint.linkTools.SourceAnchor(),
      new joint.linkTools.TargetAnchor(),
      new joint.linkTools.SourceArrowhead(),
      new joint.linkTools.TargetArrowhead(),
      new joint.linkTools.Remove({ offset: -20, distance: 40 }),
    ],
  }))
}

// ── Serialisation ─────────────────────────────────────────────────────────────

export function toGraphJSON(graph: dia.Graph): object {
  return graph.toJSON()
}

export function fromGraphJSON(graph: dia.Graph, json: object) {
  graph.fromJSON(json, { revalidate: true })
}
