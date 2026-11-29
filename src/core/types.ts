export type DesignId = 'minimal' | 'elegant' | 'workspace';
export type Lang = 'de' | 'en' | 'tr';
export type ProfileKind = 'work' | 'personal';
export type ProfileScope = 'all' | ProfileKind;
export type NoteMode = 'write' | 'pen' | 'read';
export type PageTemplate = 'blank' | 'lined' | 'grid';
export type LayoutClass = 'phone' | 'tablet' | 'desktop';

export interface CalEvent {
  id: string;
  profile: ProfileKind;
  title: string;
  day: string; // YYYY-MM-DD (yerel tarih, saat dilimi bağımsız)
  allDay: boolean;
  startMin: number | null; // gece yarısından itibaren dakika
  endMin: number | null;
  description: string;
  location: string;
  reminderMin: number | null;
  category: string;
  color: string;
  pageId: string | null; // CAL-16: etkinlik ↔ not bağlantısı
}

export interface Task {
  id: string;
  profile: ProfileKind;
  title: string;
  description: string;
  dueDay: string | null;
  priority: 0 | 1 | 2; // 0 normal, 1 orta, 2 önemli
  doneAt: number | null;
}

export interface Notebook {
  id: string;
  profile: ProfileKind;
  name: string;
  sort: number;
}
export interface Section {
  id: string;
  notebookId: string;
  name: string;
  sort: number;
}
export interface Page {
  id: string;
  sectionId: string;
  title: string;
  template: PageTemplate;
  body: string;
  updatedAt: number;
  openedAt: number | null;
}

export interface Stroke {
  id: string;
  color: string;
  width: number;
  points: [number, number][];
}

export interface TrashItem {
  kind: 'event' | 'task' | 'notebook' | 'section' | 'page';
  id: string;
  label: string;
  deletedAt: number;
}
