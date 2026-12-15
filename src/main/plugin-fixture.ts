import type { PluginInfo, PluginReview } from '../shared';

const digest = 'a'.repeat(64);
const review: PluginReview = {
  name: 'field-notes', version: '1.2.0', publisher: 'Coastal Lab',
  description: 'Skills for writing field notes and checking sample labels.',
  skills: [{ name: 'tide-log', description: 'Write a tide log entry from a time and a height.' },
    { name: 'label-check', description: 'Check sample labels against the field guide.' }],
  agents: [{ name: 'reviewer', description: 'Reads a field note and lists anything missing.' }],
  skipped: 2, digest, replaces: '1.1.0',
};

/** Sample plugins for offscreen screenshots. Nothing here is installed. */
export const pluginFixtures: { list: PluginInfo[]; review: PluginReview } = {
  review,
  list: [
    { name: 'field-notes', version: '1.1.0', publisher: 'Coastal Lab', description: review.description,
      skills: review.skills, agents: review.agents, digest, enabled: true, status: 'ready' },
    { name: 'release-notes', version: '0.4.0', description: 'A skill for writing short release notes from a list of changes.',
      skills: [{ name: 'release-notes', description: 'Write release notes in a calm tone.' }], agents: [], digest: 'b'.repeat(64), enabled: false, status: 'changed' },
  ],
};
