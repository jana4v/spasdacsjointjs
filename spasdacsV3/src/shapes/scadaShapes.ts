/**
 * SCADA element shape definitions for JointJS+.
 *
 * Each class extends joint.dia.Element and defines its SVG markup + default attrs.
 * Shapes use ref* attributes for responsive sizing where possible.
 * Complex paths (Valve stem, Tank level fill) are updated dynamically
 * via event listeners in diagramService.ts.
 */

import * as joint from '@joint/plus'

const { dia, shapes, util } = joint

// ── Port helpers ─────────────────────────────────────────────────────────────

const PORT_MARKUP = [{ tagName: 'circle', selector: 'portBody' }]

const PORT_ATTRS = {
  portBody: {
    r: 6,
    magnet: true,
    fill: '#29abe2',
    stroke: '#1a7aad',
    strokeWidth: 1.5,
    opacity: 0,   // hidden by default; shown on hover
  },
}

function makePorts() {
  return {
    groups: {
      top:    { position: 'top',    markup: PORT_MARKUP, attrs: PORT_ATTRS },
      right:  { position: 'right',  markup: PORT_MARKUP, attrs: PORT_ATTRS },
      bottom: { position: 'bottom', markup: PORT_MARKUP, attrs: PORT_ATTRS },
      left:   { position: 'left',   markup: PORT_MARKUP, attrs: PORT_ATTRS },
    },
    items: [
      { group: 'top',    id: 'top'    },
      { group: 'right',  id: 'right'  },
      { group: 'bottom', id: 'bottom' },
      { group: 'left',   id: 'left'   },
    ],
  }
}

// ── Shared base ───────────────────────────────────────────────────────────────

class ScadaBase extends dia.Element {
  defaults() {
    return {
      ...super.defaults,
      name: '',
      statusColor: '#ffffff',
      statusText: '',
      isInvalid: false,
      opacity: 1,
      telemetryBindings: [],
    }
  }
}

// ── Rect ─────────────────────────────────────────────────────────────────────

export class Rect extends ScadaBase {
  defaults() {
    return util.defaultsDeep({
      type: 'scada.Rect',
      size: { width: 140, height: 80 },
      attrs: {
        body: {
          refWidth: '100%', refHeight: '100%',
          rx: 4, fill: '#22223a', stroke: '#a8a8b8', strokeWidth: 2,
        },
        label: {
          refX: '50%', refY: '50%',
          textAnchor: 'middle', textVerticalAnchor: 'middle',
          fill: '#e0e0e0', fontSize: 13, text: '',
        },
      },
      ports: makePorts(),
    }, super.defaults())
  }

  markup = util.svg`
    <rect @selector="body"/>
    <text @selector="label"/>
  `
}

// ── Circle ────────────────────────────────────────────────────────────────────

export class Circle extends ScadaBase {
  defaults() {
    return util.defaultsDeep({
      type: 'scada.Circle',
      size: { width: 70, height: 70 },
      attrs: {
        body: {
          refCx: '50%', refCy: '50%', refRx: '50%', refRy: '50%',
          fill: '#22223a', stroke: '#a8a8b8', strokeWidth: 2,
        },
        label: {
          refX: '50%', refY: '50%',
          textAnchor: 'middle', textVerticalAnchor: 'middle',
          fill: '#e0e0e0', fontSize: 12, text: '',
        },
      },
      ports: makePorts(),
    }, super.defaults())
  }

  markup = util.svg`
    <ellipse @selector="body"/>
    <text @selector="label"/>
  `
}

// ── Triangle ──────────────────────────────────────────────────────────────────

export class Triangle extends ScadaBase {
  defaults() {
    return util.defaultsDeep({
      type: 'scada.Triangle',
      size: { width: 80, height: 80 },
      attrs: {
        body: {
          // refPoints normalises 0–1 to element width/height
          refPoints: '0.5,0 1,1 0,1',
          fill: '#22223a', stroke: '#a8a8b8', strokeWidth: 2,
        },
        label: {
          refX: '50%', refY: '85%',
          textAnchor: 'middle', textVerticalAnchor: 'middle',
          fill: '#e0e0e0', fontSize: 12, text: '',
        },
      },
      ports: makePorts(),
    }, super.defaults())
  }

  markup = util.svg`
    <polygon @selector="body"/>
    <text @selector="label"/>
  `
}

// ── Valve ─────────────────────────────────────────────────────────────────────
// Bow-tie (hourglass): TL→BR→BL→TR polygon with evenodd fill.
// Stem path is updated by diagramService on resize.

export class Valve extends ScadaBase {
  defaults() {
    return util.defaultsDeep({
      type: 'scada.Valve',
      size: { width: 100, height: 100 },
      attrs: {
        hitArea: {
          refWidth: '100%', refHeight: '100%', fill: 'transparent', stroke: 'none',
        },
        // Bow-tie: TL→BR→BL→TR with evenodd = hourglass
        body: {
          refPoints: '0,0 1,1 0,1 1,0',
          fill: '#ffffff', stroke: '#4a4a4a', strokeWidth: 2,
          fillRule: 'evenodd',
        },
        // T-stem: path proportional to size. diagramService updates this on resize.
        stem: {
          d: 'M 20 0 L 80 0 M 50 0 L 50 50',
          fill: 'none', stroke: '#555555', strokeWidth: 6,
          strokeLinecap: 'round',
        },
        label: {
          refX: '50%', refY: '100%', refY2: 14,
          textAnchor: 'middle', textVerticalAnchor: 'middle',
          fill: '#e0e0e0', fontSize: 12, text: '',
        },
      },
      ports: makePorts(),
    }, super.defaults())
  }

  markup = util.svg`
    <rect @selector="hitArea"/>
    <polygon @selector="body"/>
    <path @selector="stem"/>
    <text @selector="label"/>
  `
}

// ── Indicator ─────────────────────────────────────────────────────────────────
// Metallic ring + coloured inner dot + gloss.

export class Indicator extends ScadaBase {
  defaults() {
    return util.defaultsDeep({
      type: 'scada.Indicator',
      size: { width: 60, height: 60 },
      attrs: {
        ring: {
          refCx: '50%', refCy: '50%', refRx: '50%', refRy: '50%',
          fill: '#22223a', stroke: '#a8a8b8', strokeWidth: 5,
        },
        dot: {
          refCx: '50%', refCy: '50%', refRx: '34%', refRy: '34%',
          fill: '#27ae60', stroke: 'none',
        },
        gloss: {
          refCx: '36%', refCy: '30%', refRx: '10%', refRy: '8%',
          fill: 'rgba(255,255,255,0.45)', stroke: 'none',
        },
        label: {
          refX: '50%', refY: '100%', refY2: 14,
          textAnchor: 'middle', textVerticalAnchor: 'middle',
          fill: '#e0e0e0', fontSize: 11, text: '',
        },
      },
      ports: makePorts(),
    }, super.defaults())
  }

  markup = util.svg`
    <ellipse @selector="ring"/>
    <ellipse @selector="dot"/>
    <ellipse @selector="gloss"/>
    <text @selector="label"/>
  `
}

// ── Tank ──────────────────────────────────────────────────────────────────────
// Rounded pill body with level fill strip.
// Level/fill height updated dynamically in diagramService.

export class Tank extends ScadaBase {
  defaults() {
    return util.defaultsDeep({
      type: 'scada.Tank',
      size: { width: 96, height: 200 },
      level: 50,
      gaugeValue: 50,
      gaugeMin: 0,
      gaugeMax: 100,
      attrs: {
        body: {
          refWidth: '100%', refHeight: '100%',
          rx: 40, ry: 40,
          fill: '#1a2d40', stroke: '#a8a8b8', strokeWidth: 5,
        },
        // Strip background (position updated on resize by diagramService)
        stripBg: {
          x: 17, y: 48, width: 62, height: 114,
          fill: '#0a1520', stroke: '#7090a0', strokeWidth: 1.5,
        },
        // Liquid fill — height and y driven by level prop
        liquidFill: {
          x: 19, y: 110, width: 58, height: 50,  // placeholder; updated dynamically
          fill: '#2d8fdd', stroke: 'none',
        },
        nameLabel: {
          refX: '50%', refY: '10%',
          textAnchor: 'middle', textVerticalAnchor: 'middle',
          fill: '#ffffff', fontSize: 12, fontWeight: 'bold', text: '',
        },
        levelLabel: {
          refX: '50%', refY: '45%',
          textAnchor: 'middle', textVerticalAnchor: 'middle',
          fill: 'rgba(200,230,255,0.75)', fontSize: 11, text: '50%',
        },
        valueLabel: {
          refX: '50%', refY: '90%',
          textAnchor: 'middle', textVerticalAnchor: 'middle',
          fill: 'rgba(255,255,255,0.85)', fontSize: 11, text: '',
        },
      },
      ports: makePorts(),
    }, super.defaults())
  }

  markup = util.svg`
    <rect @selector="body"/>
    <rect @selector="stripBg"/>
    <rect @selector="liquidFill"/>
    <text @selector="nameLabel"/>
    <text @selector="levelLabel"/>
    <text @selector="valueLabel"/>
  `
}

// ── Gauge ─────────────────────────────────────────────────────────────────────

export class Gauge extends ScadaBase {
  defaults() {
    return util.defaultsDeep({
      type: 'scada.Gauge',
      size: { width: 100, height: 100 },
      gaugeValue: 50,
      gaugeMin: 0,
      gaugeMax: 100,
      attrs: {
        ring: {
          refCx: '50%', refCy: '50%', refRx: '50%', refRy: '50%',
          fill: '#22223a', stroke: '#a8a8b8', strokeWidth: 5,
        },
        // Arc paths are updated dynamically in diagramService
        arcBg: {
          d: 'M 15 80 A 42 42 0 1 1 85 80',
          fill: 'none', stroke: '#404060', strokeWidth: 7,
          strokeLinecap: 'round',
        },
        arcFill: {
          d: 'M 15 80 A 42 42 0 0 1 50 8',
          fill: 'none', stroke: '#2d8fdd', strokeWidth: 7,
          strokeLinecap: 'round',
        },
        needle: {
          d: 'M 50 50 L 50 18',
          fill: 'none', stroke: '#ff6b35', strokeWidth: 2.5,
          strokeLinecap: 'round',
        },
        centerDot: {
          refCx: '50%', refCy: '50%', refRx: '5%', refRy: '5%',
          fill: '#ff6b35', stroke: '#22223a', strokeWidth: 1.5,
        },
        valueLabel: {
          refX: '50%', refY: '70%',
          textAnchor: 'middle', textVerticalAnchor: 'middle',
          fill: '#e0e0e0', fontSize: 12, fontWeight: 'bold', text: '50',
        },
        nameLabel: {
          refX: '50%', refY: '85%',
          textAnchor: 'middle', textVerticalAnchor: 'middle',
          fill: '#a0a0b0', fontSize: 10, text: '',
        },
      },
      ports: makePorts(),
    }, super.defaults())
  }

  markup = util.svg`
    <ellipse @selector="ring"/>
    <path @selector="arcBg"/>
    <path @selector="arcFill"/>
    <path @selector="needle"/>
    <ellipse @selector="centerDot"/>
    <text @selector="valueLabel"/>
    <text @selector="nameLabel"/>
  `
}

// ── ScadaLink ─────────────────────────────────────────────────────────────────

export class ScadaLink extends shapes.standard.Link {
  defaults() {
    return util.defaultsDeep({
      type: 'scada.Link',
      router: { name: 'orthogonal' },
      connector: { name: 'rounded' },
      attrs: {
        line: {
          stroke: '#7090a0', strokeWidth: 2,
          targetMarker: { type: 'path', d: 'M 6 -3 0 0 6 3 Z', fill: '#7090a0' },
        },
        wrapper: { strokeWidth: 10, cursor: 'pointer' },
      },
      labels: [],
    }, shapes.standard.Link.prototype.defaults)
  }
}

// ── Shape namespace (for cellNamespace registration) ─────────────────────────

export const scadaNamespace = {
  Rect,
  Circle,
  Triangle,
  Valve,
  Indicator,
  Tank,
  Gauge,
  Link: ScadaLink,
}

// Merged cell namespace — pass to Graph + Paper
export const cellNamespace = {
  ...joint.shapes,
  scada: scadaNamespace,
}

// ── Stencil shape groups ──────────────────────────────────────────────────────

export const STENCIL_GROUPS = {
  basic: {
    label: 'Basic Shapes',
    index: 1,
    cells: [
      new Rect({ attrs: { label: { text: 'Rect' } } }),
      new Circle({ attrs: { label: { text: 'Circle' } } }),
      new Triangle({ attrs: { label: { text: 'Triangle' } } }),
    ],
  },
  scada: {
    label: 'SCADA Elements',
    index: 2,
    cells: [
      new Valve({ size: { width: 70, height: 70 }, attrs: { label: { text: 'Valve' }, body: { fill: '#ffffff' } } }),
      new Indicator({ size: { width: 54, height: 54 }, attrs: { label: { text: 'Indicator' }, dot: { fill: '#27ae60' } } }),
      new Tank({ size: { width: 70, height: 160 }, attrs: { nameLabel: { text: 'Tank' } } }),
      new Gauge({ size: { width: 80, height: 80 }, attrs: { nameLabel: { text: 'Gauge' }, valueLabel: { text: '50' } } }),
    ],
  },
}
