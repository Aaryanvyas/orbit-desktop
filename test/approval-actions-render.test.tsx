import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ApprovalActions } from '../src/ui/approval-actions';

const render = (overrides: Partial<Parameters<typeof ApprovalActions>[0]> = {}) => renderToStaticMarkup(
  <ApprovalActions setFeedback={vi.fn()} confirming={false} setConfirming={vi.fn()}
    requiresConfirmation={false} decide={vi.fn()} {...overrides}/>,
);

describe('chat review controls', () => {
  it('keeps reject and approve visible without asking for feedback first', () => {
    const html = render();
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('>Add feedback</button>');
    expect(html).toContain('>Reject</button>');
    expect(html).toContain('>Approve</button>');
    expect(html.indexOf('>Reject</button>')).toBeLessThan(html.indexOf('>Add feedback</button>'));
    expect(html).not.toContain('<textarea');
  });

  it('names the rejection when feedback is entered', () => {
    const html = render({ feedback: 'Try a smaller edit.' });
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('>Reject with feedback</button>');
    expect(html).toContain('>Try a smaller edit.</textarea>');
  });

  it('keeps the second confirmation a separate decision for risky actions only', () => {
    expect(render({ confirming: true })).not.toContain('role="alertdialog"');
    const html = render({ confirming: true, requiresConfirmation: true });
    expect(html).toContain('role="alertdialog" aria-label="Confirm risky command"');
    expect(html).toContain('class="primary" disabled="">Approve</button>');
    expect(html).toContain('>Cancel</button>');
    expect(html).toContain('>Run risky command</button>');
  });
});
