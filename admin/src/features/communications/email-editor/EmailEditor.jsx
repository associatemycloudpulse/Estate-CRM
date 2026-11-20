import { useState } from 'react';
import Form from 'react-bootstrap/Form';
import { ArrowDown, ArrowUp, Copy, GripVertical, Trash } from 'react-bootstrap-icons';
import { Button, Tabs } from '@/components/ui';
import { PLACEHOLDERS, PLACEHOLDER_LABELS, insertAtCaret } from '@/features/communications/placeholders';
import { BLOCK_TYPES, designToHtml, labelOfBlock, moveBlock, newBlock, normalizeDesign } from './blocks';
import { EmailPreview } from './EmailPreview';
import './EmailEditor.css';

/** Variable picker: inserts {{name}} where the caret was last in a text box of the editor (or the field passed as `target`). */
export function VariablePicker({ onPick, label = 'Insert variable' }) {
  return (
    <Form.Select size="sm" className="crm-w-auto" aria-label={label} value="" onChange={(e) => e.target.value && onPick(`{{${e.target.value}}}`)}>
      <option value="">{label}</option>
      {PLACEHOLDERS.map((p) => (
        <option key={p} value={p}>
          {PLACEHOLDER_LABELS[p]}
        </option>
      ))}
    </Form.Select>
  );
}

const summary = (b) => {
  if (b.type === 'heading' || b.type === 'text') return String(b.text ?? '').slice(0, 48) || '(empty)';
  if (b.type === 'button') return b.label || '(no label)';
  if (b.type === 'image') return b.alt || b.src || '(no image address yet)';
  if (b.type === 'spacer') return `${b.height}px`;
  return '';
};

const ALIGN = [
  ['left', 'Left'],
  ['center', 'Centre'],
  ['right', 'Right'],
];

/**
 * Email editor with three ways of working: build with blocks (drag to reorder), write the HTML, or just look at the
 * result on desktop and mobile. `value` is `{ editor: 'blocks' | 'html' | 'text', blocks, html }`.
 */
export function EmailEditor({ value, onChange, showFooterInPreview = false, subject }) {
  const design = normalizeDesign(value.blocks);
  const [tab, setTab] = useState(value.editor === 'html' ? 'html' : 'design');
  const [selectedId, setSelectedId] = useState(null);
  const [dragId, setDragId] = useState(null);
  const [caret, setCaret] = useState(null); // { element, set } of the text box that last had focus

  const selected = design.blocks.find((b) => b.id === selectedId) ?? null;
  const asBlocks = (next) => onChange({ editor: 'blocks', blocks: next, html: designToHtml(next) });
  const setBlocks = (blocks) => asBlocks({ ...design, blocks });
  const patch = (id, change) => setBlocks(design.blocks.map((b) => (b.id === id ? { ...b, ...change } : b)));
  const remember = (set) => (e) => {
    setCaret({ element: e.target, set });
  };

  function add(type) {
    const block = newBlock(type);
    setBlocks([...design.blocks, block]);
    setSelectedId(block.id);
  }
  function duplicate(block) {
    const copy = { ...block, id: newBlock('spacer').id };
    const at = design.blocks.findIndex((b) => b.id === block.id);
    setBlocks([...design.blocks.slice(0, at + 1), copy, ...design.blocks.slice(at + 1)]);
    setSelectedId(copy.id);
  }
  function remove(id) {
    setBlocks(design.blocks.filter((b) => b.id !== id));
    if (selectedId === id) setSelectedId(null);
  }
  function drop(targetId) {
    const from = design.blocks.findIndex((b) => b.id === dragId);
    const to = design.blocks.findIndex((b) => b.id === targetId);
    setDragId(null);
    if (from !== -1 && to !== -1) setBlocks(moveBlock(design.blocks, from, to));
  }

  /** Inserts a variable into whichever text box was last used, keeping the caret after it. */
  function insertVariable(token) {
    const target = caret;
    if (!target?.element?.isConnected) return;
    const { value: next, caret: position } = insertAtCaret(target.element, target.element.value, token);
    target.set(next);
    requestAnimationFrame(() => {
      target.element.focus();
      target.element.setSelectionRange?.(position, position);
    });
  }

  const field = (block, key, label, props = {}) => (
    <Form.Group className="crm-form-field--flush" controlId={`blk-${block.id}-${key}`} key={key}>
      <Form.Label className="crm-small crm-strong">{label}</Form.Label>
      <Form.Control value={block[key] ?? ''} onFocus={remember((v) => patch(block.id, { [key]: v }))} onChange={(e) => patch(block.id, { [key]: e.target.value })} {...props} />
    </Form.Group>
  );
  const alignField = (block) => (
    <Form.Group className="crm-form-field--flush" controlId={`blk-${block.id}-align`} key="align">
      <Form.Label className="crm-small crm-strong">Alignment</Form.Label>
      <Form.Select value={block.align} onChange={(e) => patch(block.id, { align: e.target.value })}>
        {ALIGN.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </Form.Select>
    </Form.Group>
  );

  const INSPECTOR = {
    heading: (b) => [field(b, 'text', 'Heading', { as: 'textarea', rows: 2 }), alignField(b)],
    text: (b) => [field(b, 'text', 'Text', { as: 'textarea', rows: 5 }), alignField(b)],
    image: (b) => [
      field(b, 'src', 'Image address (https://…)', { placeholder: 'https://example.com/photo.jpg' }),
      field(b, 'alt', 'Description (shown if the image is blocked)'),
      field(b, 'href', 'Link when clicked (optional)', { placeholder: 'https://' }),
    ],
    button: (b) => [field(b, 'label', 'Label'), field(b, 'url', 'Link (https://, mailto: or tel:)'), field(b, 'color', 'Colour', { type: 'color' }), alignField(b)],
    divider: () => [<p key="d" className="crm-muted crm-flush">A thin line between sections.</p>],
    spacer: (b) => [field(b, 'height', 'Height (px)', { type: 'number', min: 4, max: 120, onChange: (e) => patch(b.id, { height: Number(e.target.value) }) })],
  };

  const html = value.html ?? '';

  return (
    <div className="crm-email-editor">
      <div className="crm-cluster crm-cluster--between">
        <Tabs
          ariaLabel="Email editor"
          activeKey={tab}
          onChange={setTab}
          items={[
            { key: 'design', label: 'Design' },
            { key: 'html', label: 'HTML' },
            { key: 'preview', label: 'Preview' },
          ]}
        />
        {tab === 'design' ? <VariablePicker onPick={insertVariable} /> : null}
      </div>

      {tab === 'design' ? (
        <div className="crm-stack crm-stack--sm">
          {value.editor === 'html' ? (
            <div className="alert alert-warning crm-alert-tight crm-flush" role="status">
              This email was written as HTML. Changing the design replaces that HTML with the design below.
            </div>
          ) : null}
          <div className="crm-email-editor__add" role="group" aria-label="Add a block">
            {BLOCK_TYPES.map(([type, label]) => (
              <Button key={type} size="sm" onClick={() => add(type)}>
                + {label}
              </Button>
            ))}
          </div>
          <div className="crm-email-editor__split">
            <ul className="crm-email-editor__blocks" aria-label="Blocks">
              {design.blocks.length === 0 ? <li className="crm-muted crm-small">No blocks yet. Add one above.</li> : null}
              {design.blocks.map((b, index) => (
                <li
                  key={b.id}
                  draggable
                  className={`crm-email-editor__block ${b.id === selectedId ? 'is-selected' : ''} ${b.id === dragId ? 'is-dragging' : ''}`}
                  onDragStart={() => setDragId(b.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => drop(b.id)}
                  onDragEnd={() => setDragId(null)}
                >
                  <GripVertical aria-hidden className="crm-email-editor__grip" />
                  <button type="button" className="crm-email-editor__pick" onClick={() => setSelectedId(b.id)} aria-label={`Edit ${labelOfBlock(b.type)} block ${index + 1}`}>
                    <span className="crm-strong">{labelOfBlock(b.type)}</span>
                    <span className="crm-small crm-muted crm-truncate">{summary(b)}</span>
                  </button>
                  <span className="crm-email-editor__tools">
                    <button type="button" aria-label={`Move block ${index + 1} up`} disabled={index === 0} onClick={() => setBlocks(moveBlock(design.blocks, index, index - 1))}>
                      <ArrowUp aria-hidden />
                    </button>
                    <button type="button" aria-label={`Move block ${index + 1} down`} disabled={index === design.blocks.length - 1} onClick={() => setBlocks(moveBlock(design.blocks, index, index + 1))}>
                      <ArrowDown aria-hidden />
                    </button>
                    <button type="button" aria-label={`Duplicate block ${index + 1}`} onClick={() => duplicate(b)}>
                      <Copy aria-hidden />
                    </button>
                    <button type="button" aria-label={`Delete block ${index + 1}`} onClick={() => remove(b.id)}>
                      <Trash aria-hidden />
                    </button>
                  </span>
                </li>
              ))}
            </ul>
            <div className="crm-email-editor__inspector" aria-label="Block settings">
              {selected ? (
                <div className="crm-stack crm-stack--sm">
                  <div className="crm-strong">{labelOfBlock(selected.type)} settings</div>
                  {INSPECTOR[selected.type](selected)}
                </div>
              ) : (
                <p className="crm-muted crm-flush">Select a block to change its text, link or style. Drag blocks by their handle to reorder them.</p>
              )}
              <Form.Group className="crm-form-field--flush crm-email-editor__page" controlId="email-bg">
                <Form.Label className="crm-small crm-strong">Page background</Form.Label>
                <Form.Control type="color" value={design.background} onChange={(e) => asBlocks({ ...design, background: e.target.value })} />
              </Form.Group>
            </div>
          </div>
        </div>
      ) : null}

      {tab === 'html' ? (
        <div className="crm-stack crm-stack--sm">
          <div className="crm-cluster crm-cluster--between">
            <span className="crm-small crm-muted">Scripts, forms and event handlers are removed when the email is saved. Use {'{{firstName}}'} for placeholders.</span>
            <VariablePicker onPick={insertVariable} />
          </div>
          <Form.Control
            as="textarea"
            rows={14}
            className="crm-email-editor__html"
            aria-label="Email HTML"
            spellCheck={false}
            value={html}
            onFocus={remember((v) => onChange({ editor: 'html', blocks: value.blocks, html: v }))}
            onChange={(e) => onChange({ editor: 'html', blocks: value.blocks, html: e.target.value })}
          />
        </div>
      ) : null}

      {tab === 'preview' ? <EmailPreview html={html} subject={subject} footer={showFooterInPreview} /> : null}
    </div>
  );
}
