import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithProviders } from '@/test/render';
import { BLOCK_TYPES, defaultDesign, designToHtml, designToText, moveBlock, newBlock, normalizeDesign, safeUrl } from '@/features/communications/email-editor/blocks';
import { EmailEditor } from '@/features/communications/email-editor/EmailEditor';
import { EmailPreview } from '@/features/communications/email-editor/EmailPreview';

describe('block design to HTML', () => {
  it('builds a centred, inline-styled email from the blocks and keeps placeholders for the server to fill', () => {
    const html = designToHtml({
      background: '#eeeeee',
      width: 560,
      blocks: [
        { id: '1', type: 'heading', text: 'Hello {{firstName}}', align: 'center' },
        { id: '2', type: 'text', text: 'Line one\nLine two', align: 'left' },
        { id: '3', type: 'button', label: 'Book a visit', url: 'https://example.com/visit?a=1&b=2', color: '#ff0000', align: 'center' },
        { id: '4', type: 'divider' },
        { id: '5', type: 'spacer', height: 40 },
      ],
    });
    expect(html).toContain('background:#eeeeee');
    expect(html).toContain('max-width:560px');
    expect(html).toContain('Hello {{firstName}}</h2>');
    expect(html).toContain('Line one<br>Line two');
    expect(html).toContain('href="https://example.com/visit?a=1&amp;b=2"');
    expect(html).toContain('background:#ff0000');
    expect(html).toContain('height:40px');
    expect(html).not.toMatch(/<script|onclick/i);
  });

  it('escapes typed text and refuses unsafe links, image addresses and colours', () => {
    const html = designToHtml({
      blocks: [
        { id: '1', type: 'text', text: '<img src=x onerror=alert(1)> & "quotes"', align: 'left' },
        { id: '2', type: 'button', label: 'Go', url: 'javascript:alert(1)', color: 'red;background:url(x)', align: 'left' },
        { id: '3', type: 'button', label: '<b>x</b>', url: 'https://ok.test', color: 'red;background:url(x)', align: 'left' },
        { id: '4', type: 'image', src: 'data:image/png;base64,AAAA', alt: 'x' },
        { id: '5', type: 'image', src: 'https://ok.test/a.png', alt: 'a "pic"', href: 'javascript:alert(1)' },
      ],
    });
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; &amp; &quot;quotes&quot;');
    expect(html).not.toContain('javascript:');
    expect(html).not.toContain('data:image');
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(html).toContain('background:#1d4ed8'); // a bad colour falls back
    expect(html).toContain('alt="a &quot;pic&quot;"');
    expect(html).not.toContain('<a href="javascript');
  });

  it('only lets http(s), mailto and tel through for links, and http(s) for images', () => {
    expect(safeUrl('https://a.test')).toBe('https://a.test');
    expect(safeUrl('mailto:a@b.test')).toBe('mailto:a@b.test');
    expect(safeUrl('tel:+911234')).toBe('tel:+911234');
    expect(safeUrl('ftp://a.test')).toBe('');
    expect(safeUrl('mailto:a@b.test', { image: true })).toBe('');
    expect(safeUrl('https://a.test/x y')).toBe('');
  });

  it('makes a plain-text twin, repairs old or broken saved designs, and reorders', () => {
    expect(designToText({ blocks: [{ id: '1', type: 'heading', text: 'Hi' }, { id: '2', type: 'button', label: 'Open', url: 'https://x.test' }, { id: '3', type: 'divider' }] })).toBe('Hi\n\nOpen: https://x.test');
    expect(normalizeDesign(null).blocks.length).toBe(3);
    expect(normalizeDesign({ blocks: [{ type: 'nonsense' }, { type: 'text' }] }).blocks).toHaveLength(1);
    expect(normalizeDesign({ background: 'red', width: 9999, blocks: [] })).toMatchObject({ background: '#f3f4f6', width: 720 });
    const [a, b, c] = ['heading', 'text', 'button'].map(newBlock);
    expect(moveBlock([a, b, c], 0, 2).map((x) => x.type)).toEqual(['text', 'button', 'heading']);
    expect(moveBlock([a, b, c], 5, 0)).toEqual([a, b, c]);
    expect(BLOCK_TYPES.map(([t]) => t)).toEqual(['heading', 'text', 'image', 'button', 'divider', 'spacer']);
  });
});

describe('EmailPreview', () => {
  it('shows the email in a script-free sandboxed frame with example values, at desktop or phone width', async () => {
    renderWithProviders(<EmailPreview html="<p>Hi {{firstName}}</p><script>alert(1)</script>" subject="Welcome {{firstName}}" footer />);
    const frame = screen.getByTitle('Email preview, desktop');
    expect(frame).toHaveAttribute('sandbox', ''); // an empty sandbox allows no scripts, forms or navigation
    expect(frame.getAttribute('srcdoc')).toContain('<p>Hi Riya</p>');
    expect(frame.getAttribute('srcdoc')).toContain('Unsubscribe');
    expect(screen.getByText('Subject: Welcome Riya')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Mobile' }));
    expect(screen.getByTitle('Email preview, mobile')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Mobile' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('says so when there is nothing to preview', () => {
    renderWithProviders(<EmailPreview html="" />);
    expect(screen.getByTitle('Email preview, desktop').getAttribute('srcdoc')).toContain('Nothing to preview yet.');
  });
});

function Harness({ initial, onValue }) {
  const [value, setValue] = useState(initial);
  return (
    <EmailEditor
      value={value}
      onChange={(next) => {
        setValue(next);
        onValue?.(next);
      }}
    />
  );
}
const start = () => {
  const blocks = defaultDesign();
  return { editor: 'blocks', blocks, html: designToHtml(blocks) };
};

describe('EmailEditor', () => {
  it('adds, edits, duplicates, reorders and deletes blocks, and the HTML follows each change', async () => {
    const seen = vi.fn();
    renderWithProviders(<Harness initial={start()} onValue={seen} />);
    const list = screen.getByRole('list', { name: 'Blocks' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(3);

    await userEvent.click(screen.getByRole('button', { name: '+ Divider' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    expect(seen.mock.lastCall[0].html).toContain('<hr');

    await userEvent.click(screen.getByRole('button', { name: 'Edit Heading block 1' }));
    const heading = screen.getByLabelText('Heading');
    await userEvent.clear(heading);
    await userEvent.type(heading, 'Big launch');
    expect(seen.mock.lastCall[0].html).toContain('Big launch</h2>');

    await userEvent.click(screen.getByRole('button', { name: 'Move block 1 down' }));
    expect(within(list).getAllByRole('listitem')[1]).toHaveTextContent('Big launch');
    expect(screen.getByRole('button', { name: 'Move block 4 down' })).toBeDisabled();

    await userEvent.click(screen.getByRole('button', { name: 'Duplicate block 2' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
    await userEvent.click(screen.getByRole('button', { name: 'Delete block 3' }));
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    expect(seen.mock.lastCall[0]).toMatchObject({ editor: 'blocks' });
  });

  it('reorders by dragging a block onto another', () => {
    const seen = vi.fn();
    renderWithProviders(<Harness initial={start()} onValue={seen} />);
    const items = within(screen.getByRole('list', { name: 'Blocks' })).getAllByRole('listitem');
    fireEvent.dragStart(items[0]);
    fireEvent.dragOver(items[2]);
    fireEvent.drop(items[2]);
    expect(seen.mock.lastCall[0].blocks.blocks.map((b) => b.type)).toEqual(['text', 'button', 'heading']);
  });

  it('inserts a variable where the caret is in the text being edited', async () => {
    const seen = vi.fn();
    renderWithProviders(<Harness initial={start()} onValue={seen} />);
    await userEvent.click(screen.getByRole('button', { name: 'Edit Text block 2' }));
    const text = screen.getByLabelText('Text');
    await userEvent.clear(text);
    await userEvent.type(text, 'Dear ,');
    text.focus();
    text.setSelectionRange(5, 5);
    fireEvent.focus(text);
    await userEvent.selectOptions(screen.getByLabelText('Insert variable'), 'firstName');
    expect(seen.mock.lastCall[0].html).toContain('Dear {{firstName}},');
  });

  it('lets the HTML be written by hand, warns when the design would replace it, and previews it', async () => {
    const seen = vi.fn();
    renderWithProviders(<Harness initial={start()} onValue={seen} />);
    await userEvent.click(screen.getByRole('tab', { name: 'HTML' }));
    const box = screen.getByLabelText('Email HTML');
    fireEvent.change(box, { target: { value: '<p>Hand written {{name}}</p>' } });
    expect(seen.mock.lastCall[0]).toMatchObject({ editor: 'html', html: '<p>Hand written {{name}}</p>' });

    await userEvent.click(screen.getByRole('tab', { name: 'Preview' }));
    expect(screen.getByTitle('Email preview, desktop').getAttribute('srcdoc')).toContain('Hand written Riya Sharma');

    await userEvent.click(screen.getByRole('tab', { name: 'Design' }));
    expect(screen.getByRole('status')).toHaveTextContent('written as HTML');
    await userEvent.click(screen.getByRole('button', { name: '+ Spacer' }));
    expect(seen.mock.lastCall[0]).toMatchObject({ editor: 'blocks' });
    expect(seen.mock.lastCall[0].html).not.toContain('Hand written');
  });
});
