/** Mnemonic metadata from the gateway catalog */
export interface MnemonicInfo {
  mnemonic: string;
  subsystem?: string;
  type?: string;
  unit?: string;
}

/** One rule in a telemetry binding: condition → visual value */
export interface BindingRule {
  condition: string; // e.g. "value === 1"  or  "value > 80"
  value: string;     // e.g. "#27ae60"
}

/** Maps one MQTT topic to one JointJS+ element attribute */
export interface TelemetryBinding {
  id: string;
  topic: string;
  /** JointJS+ attr path: "body/fill" | "label/text" | custom prop name */
  targetProp: string;
  rules?: BindingRule[];
  transform?: string;
  transformScript?: string;
  script?: string;
  subsystem?: string;
  rangeValues?: string[];
}

/** SCADA node data — stored on JointJS+ cell as attributes */
export interface ScadaNodeData {
  id: string;
  type: string;           // e.g. "scada.Valve"
  position: { x: number; y: number };
  size: { width: number; height: number };
  angle?: number;
  // Visual state
  name: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  statusColor: string;
  statusText: string;
  level?: number;
  opacity: number;
  // Telemetry
  telemetryBindings: TelemetryBinding[];
  // Element-specific
  gaugeValue?: number;
  gaugeMin?: number;
  gaugeMax?: number;
  wheelSpeed?: number;
  wheelDirection?: number;
  wheelAngle?: number;
  position_state?: number;   // switch position (renamed from 'position' to avoid conflict)
  isInvalid?: boolean;
  status?: string;
  alarm?: boolean;
  temperature?: number;
  fontSize?: number;
  imageSource?: string;
  geo?: string;
  hoverMnemonics?: string[];
}

/** MQTT broker connection settings */
export interface MqttConfig {
  brokerUrl: string;
  prefix: string;
  username?: string;
  password?: string;
}

/** Diagram metadata stored in backend */
export interface DiagramMeta {
  id: string;
  name: string;
  createdAt: string;
  updatedAt: string;
}

/** Full serialised diagram (meta + JointJS+ graph JSON) */
export interface DiagramData extends DiagramMeta {
  graphJson: object;
  canvasBackground?: string;
  mqttConfig?: MqttConfig;
}

// ── Simulated MQTT topics ─────────────────────────────────────────────────
export const SIMULATED_TOPICS = [
  'factory/pump1/status',
  'factory/tank1/level',
  'factory/motor1/rpm',
  'factory/valve1/state',
  'factory/indicator1/value',
  'factory/twta1/status',
  'factory/twta1/alarm',
  'factory/twta1/temperature',
  'factory/line1/flow',
  'factory/wheel1/speed',
  'factory/wheel1/direction',
  'factory/wheel1/status',
] as const;

/** All binding target options — JointJS+ cell.prop() paths for standard.* shapes */
export const TARGET_PROPS: { value: string; label: string }[] = [
  { value: 'attrs/body/fill',   label: 'Fill Color' },
  { value: 'attrs/body/stroke', label: 'Stroke Color' },
  { value: 'attrs/label/text',  label: 'Label Text' },
  { value: 'attrs/label/fill',  label: 'Label Color' },
  { value: 'opacity',           label: 'Opacity (0–1)' },
];
