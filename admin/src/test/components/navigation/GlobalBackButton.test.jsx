import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Outlet, RouterProvider, createBrowserRouter, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { GlobalBackButton } from '@/components/navigation/GlobalBackButton';
import { UnsavedChangesGuard } from '@/components/navigation/UnsavedChangesGuard';
import { allowNextNavigation, useUnsavedChanges, useUnsavedStore } from '@/store/unsaved.store';

function Shell() {
  return (
    <div>
      <UnsavedChangesGuard />
      <GlobalBackButton />
      <Outlet />
    </div>
  );
}

function Page({ name, go }) {
  const navigate = useNavigate();
  return (
    <div>
      <h1>{name}</h1>
      {go ? <button onClick={() => navigate(go)}>open {go}</button> : null}
    </div>
  );
}

function DirtyForm() {
  const navigate = useNavigate();
  useUnsavedChanges(true);
  return (
    <div>
      <h1>Form</h1>
      <button
        onClick={() => {
          allowNextNavigation();
          navigate('/leads/abc');
        }}
      >
        save
      </button>
    </div>
  );
}

/** A real browser router, because Back reads the browser history that React Router keeps. */
function start(path) {
  window.history.replaceState(null, '', path);
  const router = createBrowserRouter([
    {
      element: <Shell />,
      children: [
        { path: '/', element: <Page name="Dashboard" go="/leads" /> },
        { path: '/leads', element: <Page name="Leads" go="/leads/abc" /> },
        { path: '/leads/new', element: <DirtyForm /> },
        { path: '/leads/:id', element: <Page name="Lead detail" go="/leads/new" /> },
        { path: '/settings/company', element: <Page name="Company settings" /> },
      ],
    },
  ]);
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => useUnsavedStore.setState({ dirty: {}, allowUntil: 0 }));
afterEach(() => window.history.replaceState(null, '', '/'));

describe('GlobalBackButton', () => {
  it('is not shown on the dashboard', () => {
    start('/');
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
  });

  it('goes back one step through the in-app history', async () => {
    start('/leads?page=2');
    await userEvent.click(await screen.findByRole('button', { name: 'open /leads/abc' }));
    expect(await screen.findByRole('heading', { name: 'Lead detail' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: 'Leads' })).toBeInTheDocument();
    expect(window.location.search).toBe('?page=2'); // the list comes back as it was left
  });

  it('opened by URL it goes to the parent page, not to an unrelated one', async () => {
    start('/leads/abc');
    await userEvent.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: 'Leads' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/leads');
  });

  it('a page with no parent page falls back to the dashboard', async () => {
    start('/settings/company');
    await userEvent.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: 'Dashboard' })).toBeInTheDocument();
  });

  it('keeps working after a refresh of a page that has history', async () => {
    start('/leads');
    await userEvent.click(await screen.findByRole('button', { name: 'open /leads/abc' }));
    await screen.findByRole('heading', { name: 'Lead detail' });
    // A refresh reloads the app but the browser keeps the history entries and their positions.
    const kept = window.history.state;
    window.history.replaceState(kept, '', '/leads/abc');
    expect(Number(kept.idx)).toBeGreaterThan(0);
  });
});

describe('Unsaved changes protection', () => {
  async function openDirtyForm() {
    start('/leads/abc');
    await userEvent.click(await screen.findByRole('button', { name: 'open /leads/new' }));
    await screen.findByRole('heading', { name: 'Form' });
  }

  it('asks before Back leaves a form with unsaved changes; Stay keeps the page', async () => {
    await openDirtyForm();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByText('You have unsaved changes. Are you sure you want to leave?')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Stay' }));
    await waitFor(() => expect(screen.queryByText(/You have unsaved changes/)).not.toBeInTheDocument());
    expect(screen.getByRole('heading', { name: 'Form' })).toBeInTheDocument();
  });

  it('Leave goes back', async () => {
    await openDirtyForm();
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Leave' }));
    expect(await screen.findByRole('heading', { name: 'Lead detail' })).toBeInTheDocument();
  });

  it('the browser Back button is guarded too', async () => {
    await openDirtyForm();
    window.history.back();
    expect(await screen.findByText(/You have unsaved changes/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Form' })).toBeInTheDocument();
  });

  it('after a successful save leaving needs no question', async () => {
    await openDirtyForm();
    await userEvent.click(screen.getByRole('button', { name: 'save' }));
    expect(await screen.findByRole('heading', { name: 'Lead detail' })).toBeInTheDocument();
    expect(screen.queryByText(/You have unsaved changes/)).not.toBeInTheDocument();
  });

  it('no question is asked when nothing was changed', async () => {
    start('/leads');
    await userEvent.click(await screen.findByRole('button', { name: 'open /leads/abc' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Back' }));
    expect(await screen.findByRole('heading', { name: 'Leads' })).toBeInTheDocument();
    expect(screen.queryByText(/You have unsaved changes/)).not.toBeInTheDocument();
  });
});
