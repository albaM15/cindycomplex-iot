export interface AuthSession {
  idToken: string;
  accessToken: string;
  refreshToken?: string;
  email: string;
  name?: string;
  department: string;
  sub: string;
  exp: number;
}

export interface AwsTempCredentials {
  accessKeyId: string;
  secretAccessKey: string;
  sessionToken: string;
  expiration?: Date;
}

export type GarageAction = 'open' | 'close' | 'stop';
export type GarageState = 'open' | 'closed' | 'opening' | 'closing' | 'unknown';
export type SystemState = 'CLOSED' | 'ACCESS_GRANTED' | 'DOOR_OPEN_OK' | 'ALARM' | 'UNKNOWN';

export interface NormalizedBuildingState {
  lightOn: boolean;
  lightPending: boolean;
  lights: Record<string, boolean>;
  garageState: GarageState;
  garageMoving: boolean;
  doorOpen: boolean;
  doorServoOpen: boolean;
  alarmActive: boolean;
  systemState: SystemState;
  rssi?: number;
  updatedAt?: string;
  desired: Record<string, unknown>;
  reported: Record<string, unknown>;
}

export interface TelemetrySample {
  at: number;
  rssi?: number;
}

export interface CameraStreamResponse {
  hlsUrl: string;
  expiresIn: number;
  fetchedAt: number;
}

export interface CameraSnapshot {
  id: string;
  url: string;
  key?: string;
  timestamp?: string;
}

export interface CameraStatus {
  online: boolean;
  streaming: boolean;
  fps?: number;
  resolution?: string;
  lastSeen?: string;
}

export interface UserProfile {
  name: string;
  email?: string;
  departmentId: string;
  userId?: string;
  updatedAt?: string;
}

export interface RfidCard {
  cardUid: string;
  label: string;
  departmentId?: string;
  active: boolean;
  createdAt?: string;
}

export type EventSeverity = 'info' | 'warning' | 'critical';

export interface BuildingEvent {
  id: string;
  type: string;
  title: string;
  message: string;
  timestamp: string;
  departmentId?: string;
  severity: EventSeverity;
  source: 'http' | 'mqtt';
  cardUid?: string;
  allowed?: boolean;
}

export type MqttConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export interface MqttMessageEnvelope {
  topic: string;
  payload: Record<string, unknown>;
  receivedAt: string;
}
