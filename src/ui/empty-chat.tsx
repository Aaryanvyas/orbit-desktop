import { useState } from 'react';
import type { Persona } from '../shared';
import { greeting, horizonPosition } from './horizon';
import { Icon, iconName, type IconName } from './visuals';

const sublines = [
  "What are we working on?", "Where should we start?",
  "What's on your mind?", "Ask me anything, or drop in a file.",
];

const defaults: { icon: IconName; title: string; hint: string; prompt: string; attachment?: boolean }[] = [
  { icon: 'bulb', title: 'Explain something', hint: 'A term or how something works', prompt: 'Explain ' },
  { icon: 'edit', title: 'Help me write', hint: 'An email, a message, or a cover letter', prompt: 'Help me write ' },
  { icon: 'file', title: 'Look at a file', hint: 'Summarize or find the key points', prompt: '', attachment: true },
  { icon: 'task', title: 'Make a plan', hint: 'A trip, a study week, or a project', prompt: 'Make a plan for ' },
];

export function EmptyTask({ hasWorkspace, openFolder }: { hasWorkspace: boolean; openFolder: () => void }) {
  return <div className="welcome task-welcome">
    {hasWorkspace ? <>
      <h1>What should Orbit do in this folder?</h1>
      <p>Describe the task below. Type @ to include a file or folder.</p>
    </> : <>
      <h1>Open a folder to start a task</h1>
      <p>Give Orbit a project folder so it can help you plan the work.</p>
      <button className="primary" onClick={openFolder}><Icon name="folder" size={16}/> Open folder</button>
    </>}
  </div>;
}

export function EmptyChat({ persona, name, projectName, setPrompt, attach }: {
  persona?: Persona; name?: string; projectName?: string; setPrompt: (text: string) => void; attach?: () => void;
}) {
  const [date] = useState(() => new Date());
  const [subline] = useState(() => sublines[Math.floor(Math.random() * sublines.length)]);
  const dot = horizonPosition(date);
  const starters = persona?.starters.length ? persona.starters.map(starter => ({
    ...starter, icon: iconName(starter.icon), attachment: false,
  })) : defaults;
  return <div className="welcome empty-chat">
    <svg className="horizon" viewBox="0 0 320 70" aria-hidden="true">
      <g fill="none" stroke="currentColor">
        <path d="M4 65a156 61 0 0 1 312 0M40 65a120 47 0 0 1 240 0"/>
        <path d="M70 65a90 35 0 0 1 180 0" strokeDasharray="1 4" strokeWidth="2"/>
        <path d="M0 65h320M40 61v8m60-8v8m120-8v8m60-8v8"/>
        <path d="M128 65a32 32 0 0 1 64 0z" stroke="var(--accent)" fill="var(--accent-soft)"/>
        <path d="M137 57h46m-40-7h34m-28-7h22" stroke="var(--accent)"/>
      </g>
      <circle className="horizon-dot" cx={dot.x} cy={dot.y} r="5"
        fill={dot.moon ? 'var(--bg)' : 'var(--accent)'} stroke="var(--accent)" strokeWidth="2"/>
    </svg>
    <h1>{projectName ?? greeting(date, name)}</h1>
    <p>{projectName ? "Chats here use this project's instructions and files." : subline}</p>
    {!projectName && <div className="starters">
      {starters.map(card => <button className="starter" key={card.title}
        onClick={() => card.attachment && attach ? attach() : setPrompt(card.prompt)}>
        <Icon name={card.icon} size={16}/><strong>{card.title}</strong><span>{card.hint}</span>
      </button>)}
    </div>}
  </div>;
}
