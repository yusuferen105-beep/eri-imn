export interface Coordinate {
  lat: number;
  lng: number;
}

export interface RoutePoint extends Coordinate {
  elevation: number; // in meters
}

export interface RouteSegment {
  points: RoutePoint[];
  color: string; // Hex color based on slope
  avgSlope: number; // percentage
}

export interface RouteOption {
  id: string;
  name: string;
  type: 'flat' | 'fast' | 'balanced';
  segments: RouteSegment[];
  totalDistance: number; // meters
  estimatedTime: number; // minutes
  maxSlope: number; // percentage
  elevationGain: number; // meters
  steepSegmentCount: number; // Number of segments with slope > 8%
  steepUphillCount: number; // Segments with slope > 8%
  steepDownhillCount: number; // Segments with slope < -8%
  accessibilityScore: number; // 0-100
  description: string;
}

export enum UserMobilityType {
  MANUAL_WHEELCHAIR = 'MANUAL_WHEELCHAIR',
  POWER_WHEELCHAIR = 'POWER_WHEELCHAIR',
  CANE_WALKER = 'CANE_WALKER',
  STROLLER = 'STROLLER'
}

export interface UserProfile {
  mobilityType: UserMobilityType;
  maxSlopeTolerance: number; // percentage
  avoidCurbs: boolean;
  preferElevators: boolean;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  isThinking?: boolean;
}

export enum IssueType {
  CONSTRUCTION = 'CONSTRUCTION',
  BLOCKAGE = 'BLOCKAGE',
  BROKEN_ELEVATOR = 'BROKEN_ELEVATOR',
  STEEP_SLOPE = 'STEEP_SLOPE',
  OTHER = 'OTHER'
}

export interface IssueReport {
  id: string;
  location: Coordinate;
  type: IssueType;
  description: string;
  timestamp: number;
}

export interface RouteHistoryItem {
  id: string;
  routeName: string;
  date: string; // ISO string
  duration: number; // minutes
  distance: number; // meters
  destination: Coordinate;
  accessibilityScore: number;
}