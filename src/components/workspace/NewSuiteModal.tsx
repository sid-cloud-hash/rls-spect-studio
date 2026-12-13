import { useState } from 'react';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';
import { useDemo } from '../../state/DemoStore';
import { useToast } from '../../state/ToastProvider';
import type { Suite } from '../../lib/types';

const FORM_ID = 'new-suite-form';

export function NewSuiteModal({
  projectId,
  open,
  onClose,
  onCreated,
}: {
  projectId: string;
  open: boolean;
  onClose: () => void;
  onCreated?: (suite: Suite) => void;
}) {
  const { createSuite } = useDemo();
  const { pushToast } = useToast();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');

  const resetForm = () => {
    setName('');
    setDescription('');
    setError('');
  };

  const close = () => {
    resetForm();
    onClose();
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (name.trim().length < 3) {
      setError('Name the demo suite with at least 3 characters.');
      return;
    }
    const suite = createSuite({ projectId, name, description });
    close();
    pushToast(`Demo suite “${suite.name}” created. Add expected access checks next.`, 'success');
    onCreated?.(suite);
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title="New demo suite"
      description="Group checks by the boundary you are investigating, such as customer isolation or staff access."
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button type="submit" form={FORM_ID} icon="layers">
            Create suite
          </Button>
        </>
      }
    >
      <form id={FORM_ID} className="form-stack" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="suite-name">Suite name</label>
          <input
            id="suite-name"
            value={name}
            onChange={(event) => { setName(event.target.value); }}
            placeholder="e.g. Invoice visibility"
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'suite-name-error' : undefined}
            data-autofocus
          />
          {error ? (
            <p className="field-error" id="suite-name-error">
              {error}
            </p>
          ) : null}
        </div>
        <div className="field">
          <label htmlFor="suite-description">
            Intent <span className="field-optional">optional</span>
          </label>
          <textarea
            id="suite-description"
            rows={3}
            value={description}
            onChange={(event) => { setDescription(event.target.value); }}
            placeholder="Which access boundary should this demo suite make visible?"
          />
        </div>
        <p className="form-note">Demo suite only. No policy is read or executed.</p>
      </form>
    </Modal>
  );
}
