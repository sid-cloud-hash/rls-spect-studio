// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ClientReportPanel } from './ClientReportPanel';
import { parseMigrationFiles } from '../../lib/sqlImport';
import { ToastProvider } from '../../state/ToastProvider';
import { expectDefined } from '../../test/expectDefined';

vi.mock('../../lib/download', () => ({ downloadText: vi.fn() }));
const { downloadText } = await import('../../lib/download');

const SQL = `create table public.invoices (id uuid primary key);
create table public.notes (id uuid primary key, owner_id uuid references auth.users (id));
alter table public.notes enable row level security;
create policy edit on public.notes for update to authenticated using (true);`;

afterEach(cleanup);

describe('ClientReportPanel', () => {
  it('lists findings and downloads an escaped report with the entered names', () => {
    const { inventory } = parseMigrationFiles([{ name: '001.sql', size: SQL.length, text: SQL }]);
    if (!inventory) throw new Error('expected an inventory');
    render(
      <ToastProvider>
        <ClientReportPanel inventory={inventory} projectName="Acme" />
      </ToastProvider>,
    );
    expect(screen.getByText('Row level security is never enabled on invoices')).toBeTruthy();
    expect(screen.getByText('UPDATE policy "edit" allows every row')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Prepared by'), { target: { value: '<b>Sid</b>' } });
    fireEvent.click(screen.getByRole('button', { name: /Download client report/ }));

    const call = expectDefined(vi.mocked(downloadText).mock.calls.at(0), 'download call');
    expect(call[0]).toMatch(/^rlspect-acme-rls-review-\d{4}-\d{2}-\d{2}\.html$/);
    expect(call[1]).toContain('&lt;b&gt;Sid&lt;/b&gt;');
    expect(call[1]).toContain('RLS-002');
  });
});
