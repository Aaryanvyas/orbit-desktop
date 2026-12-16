export interface DriveRequest {
  mode: 'dry' | 'ask' | 'drive';
  app: 'Calculator' | 'Notepad' | 'Paint';
  goal: string;
  vision: boolean;
}
