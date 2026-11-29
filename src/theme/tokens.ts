import { Platform } from 'react-native';
import type { DesignId } from '../core/types';

export interface Theme {
  id: DesignId;
  bg: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  muted: string;
  accent: string;
  onAccent: string;
  line: string;
  danger: string;
  radius: number;
  fontFamily: string | undefined;
  base: number; // temel yazı boyutu
  gap: number; // temel boşluk
  eventColors: string[];
}

const serif = Platform.select({
  ios: 'Georgia',
  android: 'serif',
  default: 'Georgia, "Times New Roman", serif',
});

export const THEMES: Record<DesignId, Theme> = {
  minimal: {
    id: 'minimal',
    bg: '#FFFFFF',
    surface: '#FFFFFF',
    surfaceAlt: '#F3F7F4',
    text: '#14201A',
    muted: '#5F6F66',
    accent: '#1F8A4C',
    onAccent: '#FFFFFF',
    line: '#E3EAE5',
    danger: '#B3261E',
    radius: 14,
    fontFamily: undefined,
    base: 16,
    gap: 16,
    eventColors: ['#1F8A4C', '#2B7BB9', '#B7791F', '#8E4EC6'],
  },
  elegant: {
    id: 'elegant',
    bg: '#F4ECD8',
    surface: '#FBF6E9',
    surfaceAlt: '#EBDFC4',
    text: '#3A2A1C',
    muted: '#7A6650',
    accent: '#6E4B2E',
    onAccent: '#FBF6E9',
    line: '#D6C6A3',
    danger: '#8E2B1F',
    radius: 3,
    fontFamily: serif,
    base: 17,
    gap: 14,
    eventColors: ['#6E4B2E', '#8A6D3B', '#5B6B4A', '#8C4A4A'],
  },
  workspace: {
    id: 'workspace',
    bg: '#EAF0F8',
    surface: '#FFFFFF',
    surfaceAlt: '#F3F6FB',
    text: '#0E1A33',
    muted: '#4D5E7C',
    accent: '#2760D6',
    onAccent: '#FFFFFF',
    line: '#CFD9E8',
    danger: '#B3261E',
    radius: 6,
    fontFamily: undefined,
    base: 14,
    gap: 10,
    eventColors: ['#2760D6', '#0E7C86', '#B25E09', '#7A3FC4'],
  },
};

export const NAVY = '#0E1A33';
