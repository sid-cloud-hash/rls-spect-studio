import { Link } from 'react-router-dom';
import { Icon } from '../ui/Icon';
import { EmptyState } from '../ui/EmptyState';

export function MissingRecord({
  kind,
  backTo,
  backLabel,
}: {
  kind: string;
  backTo: string;
  backLabel: string;
}) {
  return (
    <div className="page">
      <div className="panel missing-record">
        <EmptyState
          icon="search"
          titleAs="h1"
          title={`That demo ${kind} isn’t here`}
          description="The link may point at local demo data that was reset in this browser. Nothing was deleted from a database — this workspace only stores fictional fixtures."
          action={
            <Link className="btn btn--secondary btn--md" to={backTo}>
              <Icon name="arrow-left" size={15} />
              {backLabel}
            </Link>
          }
        />
      </div>
    </div>
  );
}
