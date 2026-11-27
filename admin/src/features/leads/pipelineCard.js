/**
 * What a person chooses to see on the pipeline board's cards, and whether they use the board or the list. Both are
 * personal and remembered on this device only; they never change the lead or anyone else's screen.
 */
export const CARD_FIELDS = [
  { key: 'temperature', label: 'Temperature', on: true },
  { key: 'phone', label: 'Phone', on: true },
  { key: 'budget', label: 'Budget', on: true },
  { key: 'source', label: 'Source', on: true },
  { key: 'followUp', label: 'Next follow-up', on: true },
  { key: 'owner', label: 'Assigned agent', on: true },
  { key: 'code', label: 'Lead code', on: false },
  { key: 'email', label: 'Email', on: false },
  { key: 'location', label: 'Location', on: false },
  { key: 'stageSince', label: 'In stage since', on: false },
  { key: 'tags', label: 'Tags', on: false },
];

const FIELDS_KEY = 'crm.pipeline.cardFields';
const VIEW_KEY = 'crm.pipeline.view';

const read = (key) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key, value) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // storage blocked: the choice lasts until the page is closed
  }
};

const defaults = () => CARD_FIELDS.filter((f) => f.on).map((f) => f.key);

export function loadCardFields() {
  try {
    const saved = JSON.parse(read(FIELDS_KEY) ?? 'null');
    if (Array.isArray(saved)) return CARD_FIELDS.map((f) => f.key).filter((key) => saved.includes(key));
  } catch {
    // an unreadable value falls back to the standard card
  }
  return defaults();
}

export const saveCardFields = (keys) => write(FIELDS_KEY, JSON.stringify(keys));

export const loadPipelineView = () => (read(VIEW_KEY) === 'list' ? 'list' : 'board');
export const savePipelineView = (view) => write(VIEW_KEY, view);
