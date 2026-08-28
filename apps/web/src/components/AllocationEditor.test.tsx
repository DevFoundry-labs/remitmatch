import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AllocationEditor } from './AllocationEditor.js';

const line = { invoiceId: 'i1', reference: 'INV-1', amountInput: '100.00', outstandingMinor: '10000' };

describe('AllocationEditor', () => {
  it('has an accessible label per amount input', () => {
    render(<AllocationEditor currency="USD" paymentMinor="10000" initialLines={[line]} onSave={() => {}} />);
    expect(screen.getByLabelText(/allocate to invoice INV-1/i)).toBeInTheDocument();
  });

  it('shows a live residual and enables save when balanced', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(<AllocationEditor currency="USD" paymentMinor="10000" initialLines={[line]} onSave={onSave} />);
    // Fully applied initially.
    expect(screen.getByText(/fully applied/i)).toBeInTheDocument();
    const save = screen.getByRole('button', { name: /save allocation/i });
    expect(save).toBeEnabled();
    await user.click(save);
    expect(onSave).toHaveBeenCalledWith([{ invoiceId: 'i1', amount: '100.00' }]);
  });

  it('prevents saving an over-outstanding allocation and announces the error', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(<AllocationEditor currency="USD" paymentMinor="20000" initialLines={[line]} onSave={onSave} />);
    const input = screen.getByLabelText(/allocate to invoice INV-1/i);
    await user.clear(input);
    await user.type(input, '150.00'); // exceeds 100.00 outstanding
    expect(await screen.findByRole('alert')).toHaveTextContent(/outstanding/i);
    expect(screen.getByRole('button', { name: /save allocation/i })).toBeDisabled();
    expect(input).toHaveAttribute('aria-invalid', 'true');
  });

  it('supports adding an available invoice line', async () => {
    const user = userEvent.setup();
    render(
      <AllocationEditor
        currency="USD"
        paymentMinor="30000"
        initialLines={[line]}
        availableInvoices={[{ id: 'i2', reference: 'INV-2', outstandingMinor: '20000' }]}
        onSave={() => {}}
      />,
    );
    await user.selectOptions(screen.getByLabelText(/add invoice/i), 'i2');
    await user.click(screen.getByRole('button', { name: /^add$/i }));
    expect(screen.getByLabelText(/allocate to invoice INV-2/i)).toBeInTheDocument();
  });
});
