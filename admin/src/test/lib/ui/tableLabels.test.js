import { describe, expect, it } from 'vitest';
import { labelTables } from '@/lib/ui/tableLabels';

const html = (rows) => `<table><thead><tr><th>Name</th><th>Stage</th><th></th></tr></thead><tbody>${rows}</tbody></table>`;

describe('labelTables', () => {
  it('copies each column name onto the cells below it; unnamed columns get an empty label', () => {
    const root = document.createElement('div');
    root.innerHTML = html('<tr><td>Anita</td><td>New</td><td><button>Edit</button></td></tr><tr><td>Bharat</td><td>Lost</td><td></td></tr>');
    labelTables(root);
    const cells = [...root.querySelectorAll('td')].map((td) => td.getAttribute('data-label'));
    expect(cells).toEqual(['Name', 'Stage', '', 'Name', 'Stage', '']);
  });

  it('gives action cells (only buttons) no label, but keeps it for cells with links or text', () => {
    const root = document.createElement('div');
    root.innerHTML = '<table><thead><tr><th>Name</th><th>Open</th><th>Details</th></tr></thead><tbody><tr><td>A</td><td><a href="/x">link</a></td><td><button>Details</button></td></tr></tbody></table>';
    labelTables(root);
    expect([...root.querySelectorAll('td')].map((td) => td.getAttribute('data-label'))).toEqual(['Name', 'Open', '']);
  });

  it('leaves expanded colspan cells unlabeled, and keeps later columns on the right header', () => {
    const root = document.createElement('div');
    root.innerHTML = html('<tr><td colspan="2">Merged</td><td>x</td></tr>');
    labelTables(root);
    expect([...root.querySelectorAll('td')].map((td) => td.getAttribute('data-label'))).toEqual(['', '']);
  });

  it('can skip labeling when a cell opts out with data-label-skip', () => {
    const root = document.createElement('div');
    root.innerHTML = html('<tr><td data-label-skip>a</td><td>b</td><td>c</td></tr>');
    labelTables(root);
    expect([...root.querySelectorAll('td')].map((td) => td.getAttribute('data-label'))).toEqual(['', 'Stage', '']);
  });

  it('updates labels when the headers change, and ignores tables without a header row', () => {
    const root = document.createElement('div');
    root.innerHTML = html('<tr><td>a</td><td>b</td><td>c</td></tr>') + '<table><tbody><tr><td>no header</td></tr></tbody></table>';
    labelTables(root);
    root.querySelector('th').textContent = 'Lead';
    labelTables(root);
    expect(root.querySelector('td').getAttribute('data-label')).toBe('Lead');
    expect(root.querySelectorAll('table')[1].querySelector('td').hasAttribute('data-label')).toBe(false);
  });
});
