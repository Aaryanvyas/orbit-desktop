/** One Drive start. Drive works in the window directly behind Orbit, if the app lists allow it. */
export interface DriveRequest {
  mode: 'dry' | 'ask' | 'drive';
  goal: string;
  vision: boolean;
}

/** Apps Drive may use. An empty `only` list means any app that is not in `never` or always refused. */
export interface DriveApps {
  only: string[];
  never: string[];
}

/** What a UI Automation control is, in plain words. Text fields and documents never share their contents. */
export const driveKinds = ['button', 'link', 'menu item', 'tab', 'list item', 'tree item', 'checkbox', 'radio button',
  'combo box', 'text field', 'document'] as const;
export type DriveKind = typeof driveKinds[number];

const editorKinds: readonly DriveKind[] = ['text field', 'document'];
/** Text fields and documents: the only controls that take typing and keys. */
export const isEditor = (control: { kind: DriveKind }) => editorKinds.includes(control.kind);
