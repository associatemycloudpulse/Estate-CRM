import { useRef, useState } from 'react';
import Card from 'react-bootstrap/Card';
import Form from 'react-bootstrap/Form';
import Table from 'react-bootstrap/Table';
import { Link } from 'react-router-dom';
import { Button, FormField, PageHeader } from '@/components/ui';
import { ROUTES } from '@/constants/routePaths';
import { useImportLeads } from '@/features/leads/hooks/useLeads';
import { downloadFile } from '@/lib/api/download';


const BOM = String.fromCharCode(0xfeff);
const STATUS_LABEL = { valid: 'Ready', imported: 'Imported', duplicate: 'Duplicate', invalid: 'Rejected' };

const csvCell = (v) => {
  const text = String(v ?? '');
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text; // never let a spreadsheet run a cell as a formula
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** Saves the rejected and duplicate rows, with the reason in its own column, so nothing is lost silently. */
function downloadRowsWithProblems(rows) {
  const bad = rows.filter((r) => r.status === 'invalid' || r.status === 'duplicate');
  const lines = [['Row', 'Name', 'Phone', 'Email', 'Status', 'Reason'], ...bad.map((r) => [r.row, r.name, r.phone, r.email, STATUS_LABEL[r.status], r.reason])];
  const blob = new Blob([`${BOM}${lines.map((l) => l.map(csvCell).join(',')).join('\r\n')}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'import-rows-with-problems.csv';
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Summary({ report }) {
  const items = [
    ['Rows in file', report.total],
    [report.dryRun ? 'Ready to import' : 'Imported', report.dryRun ? report.valid : report.created],
    ['Duplicates', report.duplicates],
    ['Rows with problems', report.invalid],
  ];
  return (
    <dl className="crm-grid crm-flush">
      {items.map(([label, value]) => (
        <div key={label} className="crm-col-6 crm-col-md-3">
          <dt className="crm-small crm-muted crm-normal">{label}</dt>
          <dd className="crm-stat-value crm-flush">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Two steps: check the file (nothing is saved), then import the valid rows. */
export function LeadImportPage() {
  const input = useRef(null);
  const importLeads = useImportLeads();
  const [file, setFile] = useState(null);
  const [duplicates, setDuplicates] = useState('skip');
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');

  function reset(nextFile = null) {
    setFile(nextFile);
    setReport(null);
    setError('');
  }

  function handleFile(event) {
    const chosen = event.target.files?.[0] ?? null;
    if (chosen && !/\.csv$/i.test(chosen.name)) {
      reset(null);
      setError('Please choose a .csv file.');
      event.target.value = '';
      return;
    }
    reset(chosen);
  }

  async function run(dryRun) {
    setError('');
    try {
      const res = await importLeads.mutateAsync({ file, dryRun, duplicates });
      setReport(res.data);
    } catch (err) {
      setReport(null);
      setError(err.message);
    }
  }

  async function handleTemplate() {
    try {
      await downloadFile('/leads/import/template', 'lead-import-template.csv');
    } catch (err) {
      setError(err.message);
    }
  }

  const checked = report?.dryRun;
  const done = report && !report.dryRun;

  return (
    <div className="crm-stack crm-stack--lg">
      <PageHeader
        title="Import leads"
        subtitle="Upload a CSV. We check every row first, and nothing is saved until you confirm."
        actions={
          <Button as={Link} to={ROUTES.leads}>
            Back to leads
          </Button>
        }
      />

      <Card body className="crm-stack">
        <div className="crm-cluster crm-cluster--between">
          <p className="crm-flush crm-muted">
            Required columns: <strong>name</strong> and <strong>phone</strong>. Optional: email, source, priority, city, budgetMin,
            budgetMax, tags (separate with ;) and more.
          </p>
          <Button size="sm" onClick={handleTemplate}>
            Download template
          </Button>
        </div>

        <FormField label="CSV file" help="Up to 1,000 leads per file." className="crm-form-field--flush">
          <Form.Control ref={input} type="file" accept=".csv,text/csv" onChange={handleFile} />
        </FormField>
        <FormField label="If a phone number already exists" className="crm-form-field--flush">
          <Form.Select
            value={duplicates}
            onChange={(e) => {
              setDuplicates(e.target.value);
              setReport(null);
            }}
          >
            <option value="skip">Skip the row (recommended)</option>
            <option value="create">Create it anyway and flag as a possible duplicate</option>
          </Form.Select>
        </FormField>

        {error ? (
          <div className="alert alert-danger crm-flush" role="alert">
            {error}
          </div>
        ) : null}

        <div className="crm-cluster">
          <Button variant="primary" onClick={() => run(true)} disabled={!file || done} loading={importLeads.isPending && !report}>
            Check file
          </Button>
          <Button
            variant="primary"
            onClick={() => run(false)}
            disabled={!checked || report.valid === 0}
            loading={importLeads.isPending && Boolean(report)}
          >
            {checked ? `Import ${report.valid} lead${report.valid === 1 ? '' : 's'}` : 'Import'}
          </Button>
        </div>
      </Card>

      {report ? (
        <Card body className="crm-stack" aria-live="polite">
          <h2 className="crm-card-title">{done ? 'Import finished' : 'Check results'}</h2>
          <Summary report={report} />
          {done && report.created > 0 ? (
            <div className="alert alert-success crm-flush" role="status">
              {report.created} lead{report.created === 1 ? '' : 's'} added. <Link to={ROUTES.leads}>View leads</Link>
            </div>
          ) : null}
          {checked && report.valid === 0 ? (
            <div className="alert alert-warning crm-flush" role="status">
              Nothing can be imported yet. Fix the problems below and check the file again.
            </div>
          ) : null}

          {report.rows?.length ? (
            <div>
              <div className="crm-cluster crm-cluster--between">
                <h3 className="crm-card-title">Every row in the file</h3>
                {report.rows.some((r) => r.status === 'invalid' || r.status === 'duplicate') ? (
                  <Button size="sm" onClick={() => downloadRowsWithProblems(report.rows)}>
                    Download rows with problems (CSV)
                  </Button>
                ) : null}
              </div>
              <div className="table-responsive">
                <Table size="sm" className="crm-flush">
                  <thead>
                    <tr>
                      <th scope="col">Row</th>
                      <th scope="col">Name</th>
                      <th scope="col">Phone</th>
                      <th scope="col">Status</th>
                      <th scope="col">Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((r) => (
                      <tr key={r.row}>
                        <td>{r.row}</td>
                        <td>{r.name}</td>
                        <td>{r.phone}</td>
                        <td>{STATUS_LABEL[r.status] ?? r.status}</td>
                        <td>{r.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}
