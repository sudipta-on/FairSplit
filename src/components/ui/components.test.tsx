import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BalanceFigure } from './Amount';
import { Avatar, hueOf, initialsOf } from './Avatar';
import { Button } from './Button';
import { PinInput } from './PinInput';
import { Segmented } from './Segmented';
import { Sheet } from './Sheet';

describe('Button', () => {
  it('blocks repeat presses and announces busy while loading', async () => {
    const onClick = vi.fn();
    render(
      <Button loading onClick={onClick}>
        Save changes
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Save changes' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('aria-busy', 'true');
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('defaults to type="button" so it never submits a form by accident', () => {
    render(<Button>Go</Button>);
    expect(screen.getByRole('button')).toHaveAttribute('type', 'button');
  });
});

function ControlledPin() {
  const [value, setValue] = useState('');
  return <PinInput label="PIN" value={value} onChange={setValue} />;
}

describe('PinInput', () => {
  it('accepts digits only and stops at the PIN length', async () => {
    render(<ControlledPin />);
    const input = screen.getByLabelText('PIN');
    await userEvent.type(input, '12a3-45678');
    expect(input).toHaveValue('123456');
  });

  it('keeps paste working', async () => {
    render(<ControlledPin />);
    const input = screen.getByLabelText('PIN');
    await userEvent.click(input);
    await userEvent.paste('98 76 54');
    expect(input).toHaveValue('987654');
  });

  it('links the error message to the input', () => {
    render(<PinInput label="PIN" value="" onChange={() => undefined} error="Incorrect code or PIN" />);
    expect(screen.getByLabelText('PIN')).toHaveAccessibleDescription('Incorrect code or PIN');
  });
});

describe('Segmented', () => {
  it('works as a radio group', async () => {
    const onChange = vi.fn();
    render(
      <Segmented
        label="Split method"
        value="equal"
        onChange={onChange}
        options={[
          { value: 'equal', label: 'Equal' },
          { value: 'ratio', label: 'Ratio' },
        ]}
      />,
    );
    expect(screen.getByRole('group', { name: 'Split method' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Equal' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: 'Ratio' }));
    expect(onChange).toHaveBeenCalledWith('ratio');
  });
});

describe('Sheet', () => {
  function Harness({ onOpenChange }: { onOpenChange: (open: boolean) => void }) {
    return (
      <Sheet open onOpenChange={onOpenChange} title="Pay Priya" description="Settles October">
        <p>Body</p>
      </Sheet>
    );
  }

  it('is a dialog named by its title and description', () => {
    render(<Harness onOpenChange={() => undefined} />);
    const dialog = screen.getByRole('dialog', { name: 'Pay Priya' });
    expect(dialog).toHaveAccessibleDescription('Settles October');
  });

  it('closes from the close button', async () => {
    const onOpenChange = vi.fn();
    render(<Harness onOpenChange={onOpenChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('closes on Escape (dialog cancel event)', () => {
    const onOpenChange = vi.fn();
    render(<Harness onOpenChange={onOpenChange} />);
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('renders nothing while closed', () => {
    render(
      <Sheet open={false} onOpenChange={() => undefined} title="Hidden">
        <p>Body</p>
      </Sheet>,
    );
    expect(screen.queryByText('Body')).not.toBeInTheDocument();
  });
});

describe('Avatar', () => {
  it.each([
    ['Priya Sharma', 'PS'],
    ['kavya', 'KA'],
    ['  Arjun  Kumar Mehta ', 'AM'],
    ['', '?'],
  ])('initials of %j are %s', (name, expected) => {
    expect(initialsOf(name)).toBe(expected);
  });

  it('gives a person the same hue every time', () => {
    expect(hueOf('Priya Sharma')).toBe(hueOf('Priya Sharma'));
  });

  it('has an accessible name', () => {
    render(<Avatar name="Priya Sharma" />);
    expect(screen.getByRole('img', { name: 'Priya Sharma' })).toBeInTheDocument();
  });
});

describe('BalanceFigure', () => {
  it.each([
    [124550n, "You'll receive ₹1,245.50"],
    [-86033n, 'You owe ₹860.33'],
    [0n, "You're settled up"],
  ])('reads %s paise as %j', (paise, label) => {
    render(<BalanceFigure paise={paise} />);
    expect(screen.getByRole('group', { name: label })).toBeInTheDocument();
  });
});
