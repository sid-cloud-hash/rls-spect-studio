import { Icon } from '../ui/Icon';
import { DemoTag } from '../ui/StatusPill';

type CellTone = 'allow' | 'deny' | 'review' | 'untested' | 'privileged';

const columns = ['anon', 'user a', 'user b', 'editor', 'service'];

const rows: Array<{ table: string; operation: string; cells: CellTone[] }> = [
  { table: 'orders', operation: 'SELECT', cells: ['deny', 'allow', 'review', 'untested', 'privileged'] },
  { table: 'profiles', operation: 'UPDATE', cells: ['deny', 'allow', 'deny', 'allow', 'privileged'] },
  { table: 'invoices', operation: 'SELECT', cells: ['deny', 'deny', 'deny', 'review', 'privileged'] },
  { table: 'support_notes', operation: 'SELECT', cells: ['deny', 'deny', 'deny', 'allow', 'privileged'] },
];

function CellGlyph({ tone }: { tone: CellTone }) {
  if (tone === 'allow') return <Icon name="check" size={12} />;
  if (tone === 'deny') return <Icon name="minus" size={12} />;
  if (tone === 'review') return <Icon name="alert" size={12} />;
  if (tone === 'privileged') return <Icon name="lock" size={11} />;
  return <span className="lattice-cell__dot" />;
}

export function PolicyLattice() {
  return (
    <figure className="hero-visual">
      <div className="lattice">
        <div className="lattice__halo" aria-hidden="true" />
        <div className="lattice__frame" aria-hidden="true">
          <div className="lattice__chrome">
            <span className="lattice__lights">
              <i />
              <i />
              <i />
            </span>
            <span className="mono lattice__path">shop / access surface</span>
            <DemoTag />
          </div>

          <div className="lattice__head">
            <span className="lattice__corner">table · op</span>
            {columns.map((column) => (
              <span key={column}>{column}</span>
            ))}
          </div>

          <div className="lattice__scan" />

          {rows.map((row) => (
            <div className="lattice__row" key={row.table}>
              <span className="lattice__label">
                <b>{row.table}</b>
                <small>{row.operation}</small>
              </span>
              {row.cells.map((tone, index) => (
                <span
                  className={`lattice-cell lattice-cell--${tone}`}
                  key={`${row.table}-${columns[index]}`}
                >
                  <CellGlyph tone={tone} />
                </span>
              ))}
            </div>
          ))}

          <div className="lattice__footer">
            <span className="mono">24 checks · 5 identities</span>
            <span className="lattice__agreement">
              <i />
              evidence in view
            </span>
          </div>
        </div>

        <div className="lattice-float lattice-float--review" aria-hidden="true">
          <span className="mono lattice-float__eyebrow">REVIEW SIGNAL</span>
          <p>
            <b>orders / User B</b>
            <span>Expected deny · observed allow</span>
          </p>
          <span className="lattice-float__status">
            <Icon name="alert" size={12} /> Partial trace
          </span>
        </div>

        <div className="lattice-float lattice-float--service" aria-hidden="true">
          <span className="lattice-float__lock">
            <Icon name="lock" size={13} />
          </span>
          <p>
            <b>Service role</b>
            <span>Bypasses RLS · not scored</span>
          </p>
        </div>

        <div className="lattice-coordinate" aria-hidden="true">
          <span>demo fixture</span>
          <span>0 live queries</span>
        </div>
      </div>
      <figcaption className="lattice-caption">
        An illustrative policy lattice. Every cell is fictional demo data, never a live check.
      </figcaption>
    </figure>
  );
}
